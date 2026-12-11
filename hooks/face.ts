// The interface's choices: what the bar shows and in which order, its keys
// and colours, where each setting's value comes from, the first-run setup,
// search, and how fresh each figure is. Text rules and small lookups only.

import { dur, usd } from './fmt'

// ------------------------------------------------------------ the bar

export const BAND_ITEMS = ['ctx', 'limits', 'cache', 'session', 'today', 'month', 'devices', 'model', 'budget'] as const
export type BandItem = (typeof BAND_ITEMS)[number]

const STANDARD: readonly BandItem[] = ['ctx', 'limits', 'cache', 'session', 'today', 'devices']
const COMPACT: readonly BandItem[] = ['ctx', 'limits', 'cache']
const ADVANCED: readonly BandItem[] = ['ctx', 'limits', 'cache', 'session', 'today', 'month', 'budget', 'devices', 'model']

export type Palette = 'default' | 'calm' | 'mono'

export type BandConfig = {
  mode: 'compact' | 'standard' | 'advanced'
  items: readonly BandItem[]
  palette: Palette
  keys: Partial<Record<'preflight' | 'handoff' | 'stats', string>>
  errors: string[]
}

/** One key per button: a digit, a lowercase letter or a punctuation mark, as the app takes them. */
export function parseHotkeys(text: string): { keys: BandConfig['keys']; errors: string[] } {
  const keys: BandConfig['keys'] = {}
  const errors: string[] = []
  const used = new Map<string, string>()
  for (const part of text.split(/[,;\s]+/).filter(Boolean)) {
    const [name = '', key = ''] = part.split('=')
    const button = name.toLowerCase()
    if (button !== 'preflight' && button !== 'handoff' && button !== 'stats') errors.push(`"${name}" is no button: preflight, handoff and stats are`)
    else if (!/^[0-9a-z!-/:-@[-`{-~]$/.test(key)) errors.push(`"${key}" is no key for ${button}: use one digit, lowercase letter or punctuation mark`)
    else if (used.has(key)) errors.push(`"${key}" is set for both ${used.get(key) ?? ''} and ${button}: ${button} is left without a key`)
    else {
      keys[button] = key
      used.set(key, button)
    }
  }

  return { keys, errors }
}

export function bandConfig(mode: string, items: string, palette: string, hotkeys: string): BandConfig {
  const m = mode === 'compact' || mode === 'advanced' ? mode : 'standard'
  const errors: string[] = []
  const words = items.toLowerCase().split(/[,;\s]+/).filter(Boolean)
  const chosen: BandItem[] = []
  for (const w of words) {
    if (!(BAND_ITEMS as readonly string[]).includes(w)) errors.push(`"${w}" is nothing the bar can show: ${BAND_ITEMS.join(', ')} are`)
    else if (!chosen.includes(w as BandItem)) chosen.push(w as BandItem)
  }
  const keys = parseHotkeys(hotkeys)

  return {
    mode: m,
    // The person's own list wins over the mode's; the mode then only says how much room each item takes.
    items: chosen.length > 0 ? chosen : m === 'compact' ? COMPACT : m === 'advanced' ? ADVANCED : STANDARD,
    palette: palette === 'calm' || palette === 'mono' ? palette : 'default',
    keys: keys.keys,
    errors: [...errors, ...keys.errors],
  }
}

export const DEFAULT_BAND: BandConfig = { mode: 'standard', items: STANDARD, palette: 'default', keys: {}, errors: [] }

/**
 * The colour of a percentage, by palette. `mono` uses none: the figure is
 * marked with a sign, so nothing is told by colour alone.
 */
export function levelOf(percent: number, palette: Palette): { color?: 'error' | 'warning' | 'success'; mark: string } {
  const level = percent >= 90 ? 'error' : percent >= 70 ? 'warning' : 'success'
  if (palette === 'mono') return { mark: level === 'error' ? '!!' : level === 'warning' ? '!' : '' }
  if (palette === 'calm') return { color: level === 'success' ? undefined : level, mark: '' }

  return { color: level, mark: '' }
}

// ------------------------------------------------------------ where a setting's value comes from

export type Declared = { key: string; title: string; description: string; fallback: unknown; isSecret: boolean }

/** The settings as the plugin declares them, read from its own manifest text. */
export function declared(manifest: string): Declared[] {
  try {
    const config = (JSON.parse(manifest) as { userConfig?: Record<string, { title?: string; description?: string; default?: unknown; sensitive?: boolean }> }).userConfig ?? {}

    return Object.entries(config).map(([key, x]) => ({ key, title: String(x.title ?? key), description: String(x.description ?? ''), fallback: x.default, isSecret: x.sensitive === true }))
  } catch {
    return []
  }
}

const shown = (d: Declared, value: unknown): string => (d.isSecret ? (value ? 'set' : 'not set') : value === '' || value === undefined ? 'empty' : String(value))

/** The settings that differ from their default, or those that match a word; a secret shows only as set or not. */
export function settingsLines(all: readonly Declared[], values: Record<string, unknown>, word: string): string[] {
  const q = word.trim().toLowerCase()
  const isChanged = (d: Declared) => values[d.key] !== undefined && values[d.key] !== d.fallback && !(d.fallback === undefined && values[d.key] === '')
  if (q) {
    const hits = all.filter(d => d.key.toLowerCase().includes(q) || d.title.toLowerCase().includes(q) || d.description.toLowerCase().includes(q))
    if (hits.length === 0) return [`No setting matches "${word.trim()}". /usage-pro settings lists the ones you changed.`]

    return [
      ...hits.slice(0, 12).map(d => `**${d.title}** (${d.key}): ${shown(d, values[d.key] ?? d.fallback)}${isChanged(d) ? ' · changed by you' : ' · default'} · ${d.description}`),
      ...(hits.length > 12 ? [`…and ${hits.length - 12} more: search for a longer word.`] : []),
    ]
  }
  const changed = all.filter(isChanged)
  if (changed.length === 0) return [`All ${all.length} settings are at their defaults. /usage-pro settings <word> searches them.`]

  return [
    `${changed.length} of ${all.length} settings differ from their default:`,
    ...changed.map(d => `${d.title} (${d.key}): ${shown(d, values[d.key])}${d.isSecret ? '' : ` · default ${shown(d, d.fallback)}`}`),
    '/usage-pro settings <word> searches all of them by name and description; they are changed in the plugin settings of the app.',
  ]
}

export type Sourced = { name: string; value: string; source: string }

/** The preferences that more than one place can set, each with the place that won. */
export function sourceLines(rows: readonly Sourced[]): string[] {
  return [
    ...rows.map(r => `${r.name}: ${r.value} · from ${r.source}`),
    'Order, last wins: the default, the plugin setting, a switch in a pane or a command (kept until the setting itself changes), this chat (/usage-pro chat), and for routing the project profile.',
  ]
}

/** What a reset to the defaults would change, leaving secrets and this device's own settings alone. */
export function resetPlan(all: readonly Declared[], values: Record<string, unknown>, keep: readonly string[]): { changes: [string, unknown][]; lines: string[] } {
  const changes: [string, unknown][] = []
  for (const d of all) {
    if (d.isSecret || keep.includes(d.key) || d.fallback === undefined) continue
    if (values[d.key] !== undefined && values[d.key] !== d.fallback) changes.push([d.key, d.fallback])
  }
  if (changes.length === 0) return { changes, lines: ['Every setting a reset touches is at its default already.'] }

  return {
    changes,
    lines: [
      `A reset would set ${changes.length} setting${changes.length === 1 ? '' : 's'} back:`,
      ...changes.map(([key, value]) => `${key}: ${String(values[key])} → ${String(value)}`),
      `Left as they are: the secrets, and what belongs to this device (${keep.join(', ')}).`,
      'The settings as they are now are saved to a profile file first, so /usage-profile import <that file> apply brings them back.',
    ],
  }
}

// ------------------------------------------------------------ first run

export type SetupChoice = { edition?: string; budget?: number; errors: string[] }

export function parseSetup(text: string): SetupChoice {
  const out: SetupChoice = { errors: [] }
  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    const [key = '', value = ''] = word.split('=')
    if (key === 'edition' && (value === 'light' || value === 'pro')) out.edition = value
    else if (key === 'budget' && Number.isFinite(Number(value.replace(/^\$/, ''))) && Number(value.replace(/^\$/, '')) >= 0) out.budget = Number(value.replace(/^\$/, ''))
    else out.errors.push(`"${word}" is not understood: use edition=light|pro and budget=<usd a month>`)
  }

  return out
}

export function setupLines(step: string, edition: string, monthlyBudget: number, isFixed = false): string[] {
  if (step === 'advanced') {
    return [
      '**Advanced setup**: everything below is off or at a safe default until you change it in the plugin settings.',
      'Keep-warm: pings that keep the cache alive while you are away. Off. Costs a cache read per ping; "smart" pings only while that is cheaper than a cold start.',
      'Preflight and auto effort: a check of your prompt by a helper model. On request only.',
      'Routing (Pro): picks model and effort by rules. Off; "shadow" shows what it would pick without changing anything.',
      'Budgets: per day, month, chat and project. None set; they warn and never block.',
      'Device sync: off. A synced folder or a private gist; set "Sync passphrase" on every device to encrypt what leaves.',
      'Notices: all categories on; mute any, set quiet hours, or turn on desktop notifications.',
      'Language, the bar\'s items, colours and keys: /usage-pro settings bar finds them.',
      '/usage-setup quick does the two choices most people make; /usage-setup skip closes this for good. /usage-setup opens it again any time.',
    ]
  }

  return [
    `**Setup** (${edition === 'pro' ? 'Usage Pilot Pro' : 'Usage Pilot Lite'} is running${monthlyBudget > 0 ? `, monthly budget ${usd(monthlyBudget)}` : ', no budget set'})`,
    'Nothing here is needed: the bar and the stats work as they are, and nothing calls a model by itself.',
    isFixed
      ? 'Quick: /usage-setup quick budget=50 sets a monthly budget in API prices (a warning, never a block).'
      : 'Quick: /usage-setup quick edition=pro budget=50 picks the edition and a monthly budget in API prices (a warning, never a block). Leave either out to keep it.',
    'Advanced: /usage-setup advanced walks through keep-warm, routing, budgets, sync and notices, each with what it costs and its default.',
    'Skip: /usage-setup skip. You can come back with /usage-setup at any time.',
  ]
}

// ------------------------------------------------------------ search

export type Findable = { kind: string; name: string; text: string; go: string }

/** Everything that can be found by a word: commands, reports, figures, settings, projects. Names and descriptions only. */
export function searchLines(word: string, all: readonly Findable[]): string[] {
  const q = word.trim().toLowerCase()
  if (q.length < 2) return ['Give a word of two letters or more: /usage-pro search <word>.']
  const scored = all
    .map(f => ({ f, score: f.name.toLowerCase() === q ? 3 : f.name.toLowerCase().includes(q) ? 2 : f.text.toLowerCase().includes(q) ? 1 : 0 }))
    .filter(x => x.score > 0)
    .sort((a, b) => b.score - a.score)
  if (scored.length === 0) return [`Nothing is named or described with "${word.trim()}".`]

  return [
    ...scored.slice(0, 14).map(({ f }) => `${f.kind} · **${f.name}**: ${f.text.length > 110 ? `${f.text.slice(0, 110)}…` : f.text} · ${f.go}`),
    ...(scored.length > 14 ? [`…and ${scored.length - 14} more.`] : []),
    'Searched: commands, reports, figures, settings, and the names of your projects. No chat text is searched: none is kept.',
  ]
}

// ------------------------------------------------------------ status and freshness

export type StatusFacts = {
  isTurnRunning: boolean
  cache: string
  keepWarm: string
  scan: string
  sync: string
  isStopped: boolean
  edition: string
  routing: string
  heldNotices: number
}

export function statusLines(f: StatusFacts): string[] {
  return [
    `${f.edition} · ${f.isTurnRunning ? 'a turn is running' : 'idle'}${f.isStopped ? ' · the emergency stop is on: nothing here calls a model or the network by itself' : ''}`,
    `Cache: ${f.cache}`,
    `Keep-warm: ${f.keepWarm}`,
    `Reading transcripts: ${f.scan}`,
    `Device sync: ${f.sync}`,
    `Routing: ${f.routing}`,
    `Notices held back in this chat: ${f.heldNotices}${f.heldNotices > 0 ? ' (/usage-notices lists them)' : ''}`,
  ]
}

export type Source = { name: string; at: number; kind: 'measured' | 'reported' | 'inferred' | 'estimated'; note?: string; staleAfterMs: number }

/** Each source of the figures shown, with its age and whether it is still good. */
export function freshnessLines(sources: readonly Source[], now: number): string[] {
  const lines = sources.map(s => {
    if (!s.at) return `${s.name}: missing · ${s.note ?? 'nothing has been read yet'}`
    const age = Math.max(0, now - s.at)
    const state = age > s.staleAfterMs ? 'stale' : 'current'

    return `${s.name}: ${state}, ${dur(age)} old · ${s.kind}${s.note ? ` · ${s.note}` : ''}`
  })
  lines.push('measured: counted from token figures · reported: the app said so · inferred: worked out from other facts · estimated: a forecast. A stale figure is shown as it was, never as now.')

  return lines
}

export type Highlights = { limitPercent: number; coldStarts: number; contextTokens: number; contextWindow: number; budgetShare: number; devices: number; requests: number }

/** The reports worth showing now, picked from what stands out: at most four, the most pressing first. */
export function adaptiveTopics(h: Highlights): { topic: string; why: string }[] {
  const out: { topic: string; why: string }[] = []
  if (h.limitPercent >= 70) out.push({ topic: 'resets', why: `a limit is at ${Math.round(h.limitPercent)}%` })
  if (h.budgetShare >= 0.8) out.push({ topic: 'pace', why: `${Math.round(h.budgetShare * 100)}% of the monthly budget is used` })
  if (h.coldStarts >= 2) out.push({ topic: 'cache', why: `${h.coldStarts} cold starts in this chat` })
  if (h.contextTokens >= 150_000 || (h.contextWindow > 0 && h.contextTokens / h.contextWindow >= 0.6)) out.push({ topic: 'context', why: 'the context is large' })
  if (h.devices > 1 && out.length < 4) out.push({ topic: 'sync', why: `${h.devices} devices are synced` })
  if (h.requests >= 5 && out.length < 4) out.push({ topic: 'score', why: 'enough requests for an efficiency score' })
  if (out.length === 0) out.push({ topic: 'pace', why: 'nothing stands out: the plain pace' })

  return out.slice(0, 4)
}
