// What only Usage Pilot Pro shows. Everything here is worked out on this computer
// from numbers the plugin already has: no model is asked and nothing is sent.

import type { CacheMiss, History, Live, TurnTag } from '../types'
import { fixedEdition, PLUGIN_ID } from './edition'
import { clock, dayKey, dur, tok, usd } from './fmt'

// ------------------------------------------------------------ cold starts

/**
 * The likely reason for a cold start, from what was seen around it. A cache
 * keyed on the model, the effort's thinking budget and the whole prefix breaks
 * when any of them changes; otherwise it ran out while nobody wrote.
 */
export function missCause(seen: {
  idleMs: number
  ttlMs: number
  modelBefore: string
  model: string
  effortBefore?: string
  effort?: string
  wasCompacted: boolean
  wasResumed: boolean
}): string {
  if (seen.wasCompacted) return 'compaction'
  if (seen.modelBefore && seen.model && seen.modelBefore !== seen.model) return 'model'
  if (seen.idleMs > seen.ttlMs) return seen.wasResumed ? 'resumed' : 'expired'
  if (seen.effortBefore && seen.effort && seen.effortBefore !== seen.effort) return 'effort'

  return 'unknown'
}

export function causeText(miss: CacheMiss, ttlLabel: string): string {
  switch (miss.cause) {
    case 'compaction':
      return 'the chat was compacted, so the context is a new one'
    case 'model':
      return 'the model changed, and each model has its own cache'
    case 'expired':
      return `nothing was sent for ${dur(miss.idleMs)}, longer than the ${ttlLabel} lifetime`
    case 'resumed':
      return `the chat was picked up again after ${dur(miss.idleMs)}, longer than the ${ttlLabel} lifetime`
    case 'effort':
      return 'the effort changed, which changes what the cache holds'
    default:
      return 'the start of the context changed (the system prompt, the tools or an edited earlier message)'
  }
}

// ------------------------------------------------------------ pace

export type Pace = {
  monthUsd: number
  perDay: number
  /** Where the month ends at the pace of its days so far. */
  projected: number
  daysLeft: number
  /** The average of the last seven whole days. */
  recentPerDay: number
  /** The day of the month the monthly budget is reached at this pace, where it is before the month ends. */
  budgetDay?: number
  /** Under half a day into the month: too early to project from. */
  isEarly?: true
}

/** This month's spend, and where it ends at the pace so far. */
export function spendPace(hist: History, now: number, monthlyBudget: number): Pace {
  const d = new Date(now)
  const daysInMonth = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
  const elapsed = d.getDate() - 1 + (d.getHours() * 60 + d.getMinutes()) / 1_440
  // The first hours of a month say little: a tenth of a day is the least it is divided by.
  const perDay = hist.month.usd / Math.max(0.1, elapsed)
  const projected = elapsed < 0.5 ? hist.month.usd : perDay * daysInMonth
  const week = hist.days.slice(1, 8)
  const recentPerDay = week.reduce((s, x) => s + x.usd, 0) / Math.max(1, week.length)
  // Under half a day nothing is projected, so no day is named for the budget either.
  const reach = elapsed >= 0.5 && monthlyBudget > 0 && perDay > 0 ? monthlyBudget / perDay : undefined

  return {
    monthUsd: hist.month.usd,
    perDay,
    projected,
    daysLeft: daysInMonth - d.getDate(),
    recentPerDay,
    ...(elapsed < 0.5 ? { isEarly: true as const } : {}),
    ...(reach !== undefined && reach < daysInMonth && hist.month.usd < monthlyBudget ? { budgetDay: Math.ceil(reach) } : {}),
  }
}

export function paceLines(hist: History, now: number, monthlyBudget: number, isEverywhere: boolean): string[] {
  const p = spendPace(hist, now, monthlyBudget)
  const scope = isEverywhere ? ' across your devices' : ''
  const lines = [
    p.isEarly ? `This month so far${scope}: ${usd(p.monthUsd)}. The month has just begun: too early to say where it ends.` : `This month so far${scope}: ${usd(p.monthUsd)}, ${usd(p.perDay)} a day. At that pace the month ends near ${usd(p.projected)} (${p.daysLeft} day${p.daysLeft === 1 ? '' : 's'} left).`,
  ]
  if (p.recentPerDay > 0) lines.push(`The last 7 days averaged ${usd(p.recentPerDay)} a day.`)
  if (monthlyBudget > 0) {
    lines.push(
      p.monthUsd >= monthlyBudget
        ? `The monthly budget of ${usd(monthlyBudget)} is used up.`
        : p.budgetDay !== undefined
          ? `At this pace the monthly budget of ${usd(monthlyBudget)} is reached around day ${p.budgetDay} of the month.`
          : p.isEarly
            ? `The monthly budget is ${usd(monthlyBudget)}.`
            : `At this pace the month stays under the budget of ${usd(monthlyBudget)}.`,
    )
  }
  lines.push('These are estimates at API list prices, from the days so far: a forecast, not a bill.')

  return lines
}

// ------------------------------------------------------------ what a turn costs here

export type TurnStats = { count: number; median: number; p90: number; steps: number }

const at = (sorted: readonly number[], q: number): number => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] ?? 0

/** What the last turns of this chat cost: the usual one, and the dear ones. */
export function turnStats(turns: readonly TurnTag[]): TurnStats | undefined {
  const recent = turns.slice(-40)
  if (recent.length < 3) return undefined
  const costs = recent.map(x => x.usd).sort((a, b) => a - b)
  const steps = recent.map(x => x.steps).sort((a, b) => a - b)

  return { count: recent.length, median: at(costs, 0.5), p90: at(costs, 0.9), steps: at(steps, 0.5) }
}

export function turnLines(turns: readonly TurnTag[], recacheUsd: number, isCold: boolean): string[] {
  const s = turnStats(turns)
  if (!s) return ['What a turn costs here: needs three finished turns in this chat first.']
  const next = s.median + (isCold ? recacheUsd : 0)

  return [
    `A turn in this chat usually costs ${usd(s.median)} (${s.steps} request${s.steps === 1 ? '' : 's'}); nine in ten stay under ${usd(s.p90)}. From the last ${s.count} turns.`,
    `The next one: about ${usd(next)}` + (isCold && recacheUsd > 0.005 ? `, ${usd(recacheUsd)} of it for re-writing the cold cache.` : '.') + ' A local estimate: no model was asked.',
  ]
}

// ------------------------------------------------------------ overhead

export function overheadLines(live: Live): string[] {
  const o = live.overhead
  const total = o.helperUsd + o.handoffUsd + live.warm.usd
  if (total <= 0 && o.helperCalls + o.handoffs + live.warm.pings === 0) {
    return ['This plugin made no model call of its own in this chat.']
  }
  const own = live.ownUsd > 0 ? ` (${Math.round((total / live.ownUsd) * 100)}% of this chat's ${usd(live.ownUsd)})` : ''

  return [
    `This plugin's own calls in this chat: ${usd(total)}${own}.`,
    `Keep-warm ${live.warm.pings} ping${live.warm.pings === 1 ? '' : 's'}, ${usd(live.warm.usd)} · preflight and auto effort ${o.helperCalls} call${o.helperCalls === 1 ? '' : 's'}, ${usd(o.helperUsd)} · handoffs ${o.handoffs}, ${usd(o.handoffUsd)}.`,
    'Each is counted once, where it is made, and is part of the session total above.',
  ]
}

export function missLines(live: Live): string[] {
  const log = live.missLog ?? []
  if (log.length === 0) return ['No cold start in this chat.']

  return log
    .slice(-6)
    .reverse()
    .map(m => `${clock(m.at)}: re-wrote ${tok(m.tokens)} tokens (+${usd(m.extraUsd)}), likely because ${causeText(m, live.ttlLabel)}.`)
}

// ------------------------------------------------------------ diagnostics

/**
 * Takes out of a text what should not leave this computer in a report:
 * credentials, the person's name in a path, mail addresses.
 */
export function redact(text: string, home = ''): string {
  let out = text
  if (home.length > 3) {
    const plain = home.replace(/\\/g, '/')
    out = out.split(home).join('~').split(plain).join('~')
  }

  return out
    .replace(/\b(?:gh[pousr]_|github_pat_)[A-Za-z0-9_]{8,}/g, '[token]')
    .replace(/\bsk-ant-[A-Za-z0-9_-]{8,}/g, '[key]')
    .replace(/\b(?:Bearer|token)\s+[A-Za-z0-9._-]{16,}/gi, '[credential]')
    .replace(/([A-Za-z]:[\\/]+Users[\\/]+|\/(?:Users|home)\/)[^\\/\s"']+/g, '$1[user]')
    // Bounded and anchored: an unbroken run of letters without an @ is passed over once, not from every place in it.
    .replace(/(?<![\w.+-])[\w.+-]{1,64}@[\w-]{1,255}\.[\w.-]+/g, '[mail]')
}

export type DiagnosticFacts = {
  version: string
  edition: string
  surface: string
  os: string
  kind: string
  settings: Record<string, string | number | boolean>
  /** The store's keys and how many characters each holds. */
  store: readonly (readonly [string, number])[]
  scan: { files: number; archives: number; rows: number; partly: number; source: string; scannedAt: number }
  imported?: { req: number; at: number; folders: number }
  sync: { target: string; status: string; error?: string; devices: number }
  live: Live
  isStopped: boolean
  now: number
}

/** The report a person reads before saving it: technical facts only, already redacted. */
export function diagnosticsReport(f: DiagnosticFacts, home: string): string {
  const l = f.live
  const limits = l.rateLimits.map(w => `${w.kind} ${w.isAwaiting ? 'awaiting a fresh reading' : `${w.percentUsed}%`}`).join(', ') || 'none'
  // A handoff is kept under its folder's path: the report names how many, not where.
  const handoffs = f.store.filter(([key]) => key.startsWith('handoff:'))
  const keys = f.store
    .filter(([key]) => !key.startsWith('handoff:'))
    .map(([key, size]) => `${key} ${size}`)
    .concat(handoffs.length ? [`handoff (${handoffs.length}) ${handoffs.reduce((s, [, size]) => s + size, 0)}`] : [])
  const settings = Object.entries(f.settings).map(([key, value]) => `${key}=${value}`)
  const lines = [
    '# Usage diagnostics',
    '',
    `Made ${dayKey(f.now)} ${clock(f.now)}. Technical facts only: no prompts, no project names, no paths, no credentials.`,
    '',
    `- Plugin ${f.version}, edition ${f.edition}${f.isStopped ? ', emergency stop on' : ''}`,
    `- Host: ${f.surface} on ${f.os} (${f.kind})`,
    `- Settings: ${settings.join(', ') || 'defaults'}`,
    `- Store (characters): ${keys.join(', ') || 'empty'}; ${f.store.reduce((s, [, size]) => s + size, 0)} of 4194304 in all`,
    `- History: ${f.scan.source}, ${f.scan.files} transcripts, ${f.scan.archives} archives, ${f.scan.rows} rows, ${f.scan.partly} partly archived, scanned ${f.scan.scannedAt ? clock(f.scan.scannedAt) : 'not yet'}`,
    f.imported ? `- Import: ${f.imported.req} requests in ${f.imported.folders} folders, made ${dayKey(f.imported.at)}` : '- Import: none',
    `- Sync: ${f.sync.target}, ${f.sync.status}, ${f.sync.devices} device${f.sync.devices === 1 ? '' : 's'}${f.sync.error ? `, error: ${f.sync.error}` : ''}`,
    `- This chat: model ${l.model || 'unknown'}, effort ${l.effort ?? 'default'}, ${l.steps} requests, context ${l.contextTokens ?? 0} of ${l.contextWindow}`,
    `- Cache: lifetime ${l.ttlLabel} (${l.ttlSource}), clock ${l.lastRefreshAt ? `${dur(Math.max(0, f.now - l.lastRefreshAt))} ago, ${l.refreshSource ?? 'observed'}` : 'not started'}, ${l.misses?.count ?? 0} cold starts`,
    `- Limits: ${limits}`,
    `- Own calls: ${l.warm.pings} pings, ${l.overhead.helperCalls} helper calls, ${l.overhead.handoffs} handoffs`,
  ]

  return redact(lines.join('\n'), home)
}

// ------------------------------------------------------------ settings profiles

/** The settings a profile carries. A token, a folder and the device's name are this computer's own and stay out. */
export const PROFILE_FIELDS: Record<string, 'boolean' | 'number' | readonly string[]> = {
  safeMode: 'boolean',
  resourceProfile: ['auto', 'minimal', 'efficient', 'full'],
  bandMode: ['compact', 'standard', 'advanced'],
  palette: ['default', 'calm', 'mono'],
  language: ['auto', 'en', 'de'],
  syncMode: ['adaptive', 'periodic', 'manual'],
  syncMinutes: 'number',
  deviceExpiryDays: 'number',
  tracking: ['basic', 'technical'],
  requestRetention: 'number',
  periodicReport: ['off', 'weekly', 'monthly'],
  contextBudgetTokens: 'number',
  contextProfile: ['careful', 'balanced', 'aggressive'],
  edition: ['light', 'pro'],
  cacheTtl: ['auto', '5m', '1h'],
  keepWarm: 'boolean',
  keepWarmMinutes: 'number',
  keepWarmMode: ['smart', 'always'],
  keepWarmStopPercent: 'number',
  keepWarmDailyUsd: 'number',
  reservePercent: 'number',
  autopilot: ['off', 'shadow', 'advise', 'apply'],
  routeLearning: 'boolean',
  runawayRequests: 'number',
  desktopNotices: 'boolean',
  coolingAlert: 'boolean',
  preflight: ['prefix', 'always', 'auto', 'off'],
  confirmCalls: 'boolean',
  expensiveTurnUsd: 'number',
  dailyBudgetUsd: 'number',
  monthlyBudgetUsd: 'number',
  budgetRollover: 'boolean',
  sessionBudgetUsd: 'number',
  subscriptionUsd: 'number',
  billingDay: 'number',
  currencyRate: 'number',
  handoffAtPercent: 'number',
  showBand: 'boolean',
}

export type Profile = { kind: 'usage-pro-profile'; v: 1; at: number; settings: Record<string, string | number | boolean> }

/** Keeps of `values` what a profile may carry, each held to its kind. */
export function profileSettings(values: Record<string, unknown>): Profile['settings'] {
  const out: Profile['settings'] = {}
  for (const [field, kind] of Object.entries(PROFILE_FIELDS)) {
    // A published plugin is one edition for good and has no such setting: it neither shares nor takes one.
    if (field === 'edition' && fixedEdition(PLUGIN_ID)) continue
    const value = values[field]
    if (kind === 'boolean' && typeof value === 'boolean') out[field] = value
    else if (kind === 'number' && typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1_000_000) out[field] = value
    else if (Array.isArray(kind) && typeof value === 'string' && kind.includes(value)) out[field] = value
  }

  return out
}

/** Reads a profile file. It comes from outside: only known settings of the right kind are kept. */
export function readProfile(text: string): Profile | undefined {
  let doc: unknown
  try {
    doc = JSON.parse(text)
  } catch {
    return undefined
  }
  const p = doc as Partial<Profile> | null
  if (typeof p !== 'object' || p === null || p.kind !== 'usage-pro-profile' || p.v !== 1 || typeof p.settings !== 'object' || p.settings === null) {
    return undefined
  }

  return { kind: 'usage-pro-profile', v: 1, at: Number(p.at) || 0, settings: profileSettings(p.settings as Record<string, unknown>) }
}

/** What applying `profile` would change, a line each; and which of them start model calls. */
export function profileDiff(profile: Profile, current: Record<string, unknown>): { changes: string[]; calls: string[] } {
  const changes: string[] = []
  const calls: string[] = []
  for (const [field, value] of Object.entries(profile.settings)) {
    if (current[field] === value) continue
    changes.push(`${field}: ${String(current[field] ?? 'unset')} → ${String(value)}`)
    if ((field === 'keepWarm' && value === true) || (field === 'preflight' && (value === 'always' || value === 'auto')) || (field === 'confirmCalls' && value === false)) {
      calls.push(field)
    }
  }

  return { changes, calls }
}
