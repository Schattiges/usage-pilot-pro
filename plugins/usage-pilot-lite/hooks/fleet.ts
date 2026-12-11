// Devices, accounts and what is kept: the health of each device's sync, what
// is shared beyond usage, accounts told apart, backups, and the store's size.
// Arithmetic and text rules over what this computer holds and what the other
// devices published; nothing here reads a file or the network itself.

import type { DeviceDoc, DeviceRow, HistoryRow } from '../types'
import { dayKey, dur, tok, usd } from './fmt'
import { budgetKey } from './money'
import { profileSettings } from './pro'
import type { SyncReport } from './sync'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

// ------------------------------------------------------------ what is shared

/** The parts a device may share. Usage is the sync itself; each other part is turned on by name. */
export const CATEGORIES = ['usage', 'projects', 'settings', 'learning'] as const

export function syncCategories(text: string): { on: Set<string>; unknown: string[] } {
  const words = text.toLowerCase().split(/[\s,;]+/).filter(Boolean)

  return { on: new Set(['usage', ...words.filter(w => (CATEGORIES as readonly string[]).includes(w))]), unknown: words.filter(w => !(CATEGORIES as readonly string[]).includes(w)) }
}

/**
 * Projects a person mapped to one label: `label=name, other name; label2=name`.
 * A name is a project folder's name on any of their devices.
 */
export function projectMap(text: string): { map: Map<string, string>; errors: string[] } {
  const map = new Map<string, string>()
  const errors: string[] = []
  for (const part of text.split(/[;\n]+/).map(s => s.trim()).filter(Boolean)) {
    const at = part.indexOf('=')
    const label = part.slice(0, Math.max(0, at)).trim()
    const names = part.slice(at + 1).split(',').map(s => s.trim()).filter(Boolean)
    if (at < 1 || !label || names.length === 0 || label.length > 40) {
      errors.push(`"${part.slice(0, 40)}" is not label=name, name`)
      continue
    }
    for (const name of names) map.set(name.toLowerCase(), label)
    // A label stands for itself too: the device where the folder is named so needs no entry of its own.
    if (!map.has(label.toLowerCase())) map.set(label.toLowerCase(), label)
  }

  return { map, errors }
}

/** Project rows with the mapped ones folded under their label. */
export function mapRows(rows: readonly HistoryRow[], map: ReadonlyMap<string, string>): HistoryRow[] {
  if (map.size === 0) return [...rows]
  const out = new Map<string, HistoryRow>()
  for (const r of rows) {
    const label = map.get(budgetKey(r.label, map) ?? '') ?? r.label
    const held = out.get(label)
    if (!held) {
      out.set(label, { ...r, key: label, label })
      continue
    }
    for (const k of ['req', 'input', 'output', 'cacheRead', 'write5m', 'write1h', 'usd', 'saved'] as const) held[k] += r[k]
    held.last = Math.max(held.last ?? 0, r.last ?? 0) || undefined
  }

  return [...out.values()]
}

/** What goes into this device's file for the mapped projects: only those the person named, under the label they gave. */
export function mappedProjects(month: readonly HistoryRow[], map: ReadonlyMap<string, string>): Record<string, { usd: number; req: number }> {
  const out: Record<string, { usd: number; req: number }> = {}
  for (const r of month) {
    const label = map.get(budgetKey(r.label, map) ?? '')
    if (!label) continue
    const held = out[label] ?? { usd: 0, req: 0 }
    out[label] = { usd: Math.round((held.usd + r.usd) * 1e4) / 1e4, req: held.req + r.req }
  }

  return out
}

export function sharedProjectLines(docs: readonly DeviceDoc[], mine: Record<string, { usd: number; req: number }>, myId: string): string[] {
  const all = new Map<string, { usd: number; req: number; devices: number }>()
  const add = (projects: Record<string, { usd: number; req: number }> | undefined) => {
    for (const [label, x] of Object.entries(projects ?? {})) {
      const held = all.get(label) ?? { usd: 0, req: 0, devices: 0 }
      all.set(label, { usd: held.usd + x.usd, req: held.req + x.req, devices: held.devices + 1 })
    }
  }
  add(mine)
  for (const d of docs) if (d.id !== myId && !d.gone) add(d.extra?.projects)
  if (all.size === 0) return []

  return [
    'Mapped projects this month, over every device that shares them:',
    ...[...all].sort((a, b) => b[1].usd - a[1].usd).map(([label, x]) => `${label}: ${usd(x.usd)} · ${x.req} requests · ${x.devices} device${x.devices === 1 ? '' : 's'}`),
  ]
}

/**
 * Break lengths for the keep-warm decision: this device's own, with up to
 * thirty learned elsewhere before them. Each is taken as often as it occurred
 * (two breaks of five minutes are two), and the result is a view: this
 * device's own list is never changed by what another device learned.
 */
export function mergeGaps(own: readonly number[], docs: readonly DeviceDoc[], myId: string): number[] {
  const others: number[] = []
  for (const d of docs) {
    if (d.id === myId || d.gone) continue
    others.push(...(d.extra?.learning?.gaps ?? []).slice(-30))
  }

  return [...others.slice(-30), ...own.slice(-60)].slice(-60)
}

/** The settings the newest other device shares, with what would change here. Nothing is applied by reading them. */
export function settingsOffer(docs: readonly DeviceDoc[], myId: string, current: Record<string, unknown>): { from: string; at: number; changes: [string, string | number | boolean][] } | undefined {
  const others = docs.filter(d => d.id !== myId && !d.gone && d.extra?.settings).sort((a, b) => (b.extra?.settings?.at ?? 0) - (a.extra?.settings?.at ?? 0))
  const newest = others[0]
  if (!newest?.extra?.settings) return undefined
  // Another device's file is read as untrusted: only settings a profile may carry, each of its kind. Never a token, a passphrase or a folder.
  const changes = Object.entries(profileSettings(newest.extra.settings.values)).filter(([key, value]) => Object.hasOwn(current, key) && current[key] !== value)

  return { from: newest.name, at: newest.extra.settings.at, changes }
}

/**
 * Preflight estimates learned elsewhere (each with what its turn then cost), added to this device's own:
 * one entry per moment, in order of time, the newest sixty kept. Numbers only; no prompt is in them.
 * `from` is when this device last dropped its own: nothing older is taken from the others.
 */
export function mergeCal<T extends { at: number; predicted: number; actual: number; steps: number }>(own: readonly T[], docs: readonly DeviceDoc[], myId: string, from = 0): { at: number; predicted: number; actual: number; steps: number }[] {
  const out = new Map<number, { at: number; predicted: number; actual: number; steps: number }>(own.map(c => [c.at, { at: c.at, predicted: c.predicted, actual: c.actual, steps: c.steps }]))
  for (const d of docs) {
    if (d.id === myId || d.gone) continue
    for (const [at = 0, predicted = 0, actual = 0, steps = 0] of d.extra?.learning?.cal ?? []) {
      // What was dropped here with "learning reset" does not come back from another device's copy: only later entries do.
      if (at > from && !out.has(at)) out.set(at, { at, predicted, actual, steps })
    }
  }

  return [...out.values()].sort((a, b) => a.at - b.at).slice(-60)
}

// ------------------------------------------------------------ when to sync

/**
 * How long to wait before the next sync. `manual` never syncs by itself;
 * `periodic` keeps the interval set; `adaptive` publishes soon after usage
 * changed and looks rarely when nothing did. Each failure in a row doubles
 * the wait, up to two hours.
 */
export function syncWait(mode: string, minutes: number, changed: boolean, failures: number, isShared: boolean): number {
  if (mode === 'manual') return Infinity
  const base = mode === 'periodic' ? Math.max(1, minutes) * MINUTE : changed ? (isShared ? 0 : 5 * MINUTE) : 15 * MINUTE
  if (failures <= 0) return base

  return Math.min(2 * HOUR, Math.max(base, MINUTE) * 2 ** Math.min(failures, 8))
}

// ------------------------------------------------------------ health

export type Health = { state: 'fresh' | 'recent' | 'stale' | 'silent'; notes: string[] }

const major = (version: string): number => Number(version.split('.')[0]) || 0

export function health(seen: number, app: string, now: number, myApp: string, isSealed: boolean, wantsSealed: boolean, err?: string): Health {
  const age = now - seen
  const state: Health['state'] = age <= HOUR ? 'fresh' : age <= DAY ? 'recent' : age <= 14 * DAY ? 'stale' : 'silent'
  const notes: string[] = []
  if (app && myApp && major(app) !== major(myApp)) notes.push(`runs version ${app}, this device ${myApp}`)
  if (wantsSealed && !isSealed) notes.push('its file is not encrypted yet: set the passphrase there')
  if (!wantsSealed && isSealed) notes.push('encrypted')
  if (err) notes.push(`its last sync failed: ${err}`)

  return { state, notes }
}

export type SyncFacts = {
  now: number
  target: string
  where: string
  mode: string
  syncedAt: number
  error: string
  failures: number
  nextInMs: number
  myId: string
  myApp: string
  hasPassphrase: boolean
  isStrong: boolean
  categories: readonly string[]
  docs: readonly DeviceDoc[]
  report: SyncReport
  unread: readonly string[]
}

export function syncLines(f: SyncFacts): string[] {
  if (f.target === 'off') return ['Sync is off: this device publishes nothing and reads nothing. /devices link <folder> or the settings turn it on.']
  const lines = [
    `Syncing through ${f.where}, ${f.mode}${Number.isFinite(f.nextInMs) ? `: next in about ${dur(Math.max(0, f.nextInMs))}` : ': only when you run /devices sync'}.`,
    f.syncedAt ? `Last successful sync ${dur(f.now - f.syncedAt)} ago.` : 'No sync has finished in this chat yet.',
  ]
  if (f.error) lines.push(`Last error: ${f.error}${f.failures > 1 ? ` (${f.failures} in a row; the wait doubles each time, up to two hours)` : ''}.`)
  lines.push(
    f.hasPassphrase
      ? `Encryption: on. This device's file is encrypted before it leaves; only devices with the same passphrase can read it.${f.isStrong ? '' : ' The passphrase is short: the encryption here is only as strong as the passphrase, so use a long one (/usage-pro sync passphrase suggests one).'}`
      : 'Encryption: off. The files hold token counts, costs, model ids and device names in clear text. Set "Sync passphrase" on every device to encrypt them (/usage-pro sync passphrase suggests one).',
  )
  lines.push(`Shared from this device: ${f.categories.join(', ')}.`)
  for (const d of f.docs.filter(x => !x.gone)) {
    const isMe = d.id === f.myId
    const h = health(d.at, d.app, f.now, f.myApp, f.report.sealed.includes(d.id), f.hasPassphrase, isMe ? undefined : d.extra?.err)
    lines.push(`${d.name}${isMe ? ' (this device)' : ''}: ${h.state}, published ${dur(Math.max(0, f.now - d.at))} ago${h.notes.length > 0 ? ` · ${h.notes.join(' · ')}` : ''}`)
  }
  if (f.report.locked.length > 0) lines.push(`${f.report.locked.length} device file${f.report.locked.length === 1 ? ' is' : 's are'} encrypted with a passphrase this device does not have: ${f.hasPassphrase ? 'the passphrases differ' : 'set the same passphrase here'}. Their usage is not counted here.`)
  if (f.report.newer.length > 0) lines.push(`${f.report.newer.length} device file${f.report.newer.length === 1 ? ' was' : 's were'} written by a newer version of the plugin and left alone: update the plugin here to read ${f.report.newer.length === 1 ? 'it' : 'them'}.`)
  if (f.unread.length > 0) lines.push(`${f.unread.length} file${f.unread.length === 1 ? '' : 's'} in the sync place could not be read (damaged or too large) and ${f.unread.length === 1 ? 'was' : 'were'} left alone.`)
  if (f.report.retries > 0) lines.push(`${f.report.retries} write${f.report.retries === 1 ? '' : 's'} in this chat met another session's write and ${f.report.retries === 1 ? 'was' : 'were'} done again on top of it.`)
  lines.push('fresh: within the hour · recent: within a day · stale: within two weeks · silent: longer. A stale device is not live: its figures are from its last sync.')

  return lines
}

// ------------------------------------------------------------ groups and old devices

export function deviceGroups(text: string): Record<string, string[]> {
  const out: Record<string, string[]> = {}
  for (const part of text.split(/[;\n]+/).map(s => s.trim()).filter(Boolean)) {
    const at = part.indexOf('=')
    const group = part.slice(0, Math.max(0, at)).trim().toLowerCase()
    const names = part.slice(at + 1).split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
    if (at >= 1 && group && names.length > 0) out[group] = names
  }

  return out
}

const sumRows = (rows: readonly DeviceRow[]) => ({ today: rows.reduce((s, r) => s + r.today.usd, 0), week: rows.reduce((s, r) => s + r.week.usd, 0), month: rows.reduce((s, r) => s + r.month.usd, 0) })

export function groupLines(rows: readonly DeviceRow[], groups: Record<string, string[]>, now: number, expiryDays: number): string[] {
  if (rows.length === 0) return ['No device is known yet.']
  const isOld = (r: DeviceRow) => expiryDays > 0 && !r.isThis && now - r.seen > expiryDays * DAY
  const live = rows.filter(r => !isOld(r))
  const old = rows.filter(isOld)
  const lines: string[] = []
  const named = new Set<string>()
  for (const [group, names] of Object.entries(groups)) {
    const members = live.filter(r => names.includes(r.name.toLowerCase()))
    for (const m of members) named.add(m.id)
    const s = sumRows(members)
    lines.push(`${group} (${members.length} device${members.length === 1 ? '' : 's'}${members.length > 0 ? `: ${members.map(m => m.name).join(', ')}` : ''}): today ${usd(s.today)} · 7 days ${usd(s.week)} · 30 days ${usd(s.month)}`)
  }
  const rest = live.filter(r => !named.has(r.id))
  if (Object.keys(groups).length === 0) lines.push('No device group is set. The setting "Device groups" takes them as group=name, name; group2=name.')
  if (rest.length > 0 && Object.keys(groups).length > 0) {
    const s = sumRows(rest)
    lines.push(`in no group (${rest.map(r => r.name).join(', ')}): today ${usd(s.today)} · 7 days ${usd(s.week)} · 30 days ${usd(s.month)}`)
  }
  if (old.length > 0) {
    const s = sumRows(old)
    lines.push(`${old.length} device${old.length === 1 ? '' : 's'} not seen for over ${expiryDays} days (${old.map(r => r.name).join(', ')}): ${usd(s.month)} in the last 30 days. Their totals stay counted; /devices forget <name> removes one for good.`)
  }

  return lines
}

// ------------------------------------------------------------ accounts

export type Account = { label?: string; first: number; last: number; usd: number; req: number; plan?: number; days: Record<string, { usd: number; req: number }> }
export type Accounts = Record<string, Account>

export function asAccounts(held: unknown): Accounts {
  const out: Accounts = {}
  if (typeof held !== 'object' || held === null) return out
  for (const [key, x] of Object.entries(held as Record<string, Partial<Account> | null>)) {
    if (!/^[a-z0-9]{4,16}$/.test(key) || typeof x !== 'object' || x === null) continue
    const days: Account['days'] = {}
    for (const [day, d] of Object.entries(x.days ?? {})) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(day) && d && Number.isFinite(d.usd) && Number.isFinite(d.req)) days[day] = { usd: d.usd, req: d.req }
    }
    out[key] = {
      ...(typeof x.label === 'string' && x.label ? { label: x.label.slice(0, 40) } : {}),
      first: Number(x.first) || 0,
      last: Number(x.last) || 0,
      usd: Number(x.usd) || 0,
      req: Number(x.req) || 0,
      ...(typeof x.plan === 'number' && x.plan > 0 ? { plan: x.plan } : {}),
      days,
    }
  }

  return out
}

/** Adds what a turn used to the account it ran under. The last 62 days are kept by day, the total for good. */
export function addUsage(held: unknown, key: string, at: number, usdSpent: number, requests: number): Accounts {
  const all = asAccounts(held)
  if (!key) return all
  const a = all[key] ?? { first: at, last: at, usd: 0, req: 0, days: {} }
  const day = dayKey(at)
  const was = a.days[day] ?? { usd: 0, req: 0 }
  const days = { ...a.days, [day]: { usd: was.usd + usdSpent, req: was.req + requests } }
  const kept = Object.fromEntries(Object.entries(days).sort((x, y) => x[0].localeCompare(y[0])).slice(-62))
  all[key] = { ...a, last: at, usd: a.usd + usdSpent, req: a.req + requests, days: kept }

  return all
}

const nameOf = (key: string, a: Account | undefined): string => a?.label ?? `account ${key.slice(0, 4)}`

export function accountLines(all: Accounts, current: string, now: number, docs: readonly DeviceDoc[], kind: string): string[] {
  if (!current && Object.keys(all).length === 0) {
    return [`The app names no account for this chat (${kind || 'unknown sign-in'}), so usage cannot be told apart by account here. Everything is counted together.`]
  }
  const lines: string[] = []
  const month = dayKey(now).slice(0, 7)
  let sum = 0
  for (const [key, a] of Object.entries(all).sort((x, y) => y[1].last - x[1].last)) {
    const m = Object.entries(a.days).filter(([day]) => day.startsWith(month)).reduce((s, [, d]) => s + d.usd, 0)
    sum += m
    const devices = docs.filter(d => !d.gone && d.extra?.acct === key).map(d => d.name)
    lines.push(
      `${nameOf(key, a)}${key === current ? ' (signed in now)' : ''}: this month ${usd(m)} · all counted ${usd(a.usd)} over ${a.req} requests since ${dayKey(a.first)}` +
        (a.plan ? ` · plan ${usd(a.plan)} a month: ${a.plan > 0 ? (m / a.plan).toFixed(1) : '0'}× its price so far` : '') +
        (devices.length > 0 ? ` · on ${devices.join(', ')}` : ''),
    )
  }
  if (current && !all[current]) lines.push(`${nameOf(current, undefined)} (signed in now): nothing counted yet.`)
  if (Object.keys(all).length > 1) lines.push(`All accounts together this month: ${usd(sum)}. Their limits are separate and are never added up: the limits shown are those of the account signed in now.`)
  lines.push('Counted from the requests this plugin saw since accounts were told apart. What the transcripts hold from before carries no account and stays in the totals unassigned.')
  lines.push('An account shows as a short hash of its id, never the id or an e-mail address. /usage-pro account name <label> names the one signed in; /usage-pro account plan <usd> sets its monthly price.')

  return lines
}

// ------------------------------------------------------------ storage

const GROUPS: readonly (readonly [string, RegExp, string])[] = [
  ['usage read from transcripts', /^scan-v1$/, 'rebuilt from the transcripts on disk; holds the only copy for chats whose transcript is gone'],
  ['usage imported from Usage Pilot', /^legacy-v1$/, '/usage-import undo removes it'],
  ['usage log (where there are no transcripts)', /^ledger-v1$/, 'the only record in Cowork'],
  ['handoffs', /^handoff(:|s$)/, '/usage-pro handoffs clear empties the list; the texts go as chats are picked up'],
  ['requests kept for the explorer', /^reqlog$/, '/usage-pro requests clear, or the setting "Requests kept"'],
  ['what was learned', /^(gaps|ratios.*|decisions|preflight-cal|profile:.*|ttlShare|ttlRecent)$/, '/usage-pro routing reset, /usage-pro preflight reset'],
  ['accounts', /^accounts$/, 'totals by account'],
  ['templates', /^templates$/, '/usage-pro template delete <name>'],
]

export function storageLines(sizes: readonly (readonly [string, number])[], limit: number): string[] {
  const total = sizes.reduce((s, [, n]) => s + n, 0)
  const lines = [`This plugin keeps ${tok(total)} characters on this computer, ${Math.round((total / limit) * 100)}% of the ${tok(limit)} the app allows a plugin.`]
  const rest: [string, number][] = []
  const sums = new Map<string, { n: number; keys: number; how: string }>()
  for (const [key, n] of sizes) {
    const g = GROUPS.find(([, re]) => re.test(key))
    if (!g) {
      rest.push([key, n])
      continue
    }
    const held = sums.get(g[0]) ?? { n: 0, keys: 0, how: g[2] }
    sums.set(g[0], { n: held.n + n, keys: held.keys + 1, how: held.how })
  }
  for (const [name, x] of [...sums].sort((a, b) => b[1].n - a[1].n)) lines.push(`${name}: ${tok(x.n)} (${total > 0 ? Math.round((x.n / total) * 100) : 0}%) · ${x.how}`)
  if (rest.length > 0) lines.push(`settings and small state (${rest.length} entries): ${tok(rest.reduce((s, [, n]) => s + n, 0))}`)
  lines.push('Old usage is folded from hours into days and then months as room runs short; lifetime totals are kept through that. /usage-pro backup writes all of it to a file first.')

  return lines
}

// ------------------------------------------------------------ backup and restore

/** Store keys a backup never holds: this computer's identity and what belongs to its sync link. */
const NEVER = /^(device|sync-link|sync-salt|prefs|welcomed|report-last|warm-day|backup-undo|boot|log|codex-v1|setup-done|settings-at|preflight-cal-from)$/
/** Keys that hold what a person wrote: left out unless asked for. */
const TEXTS = /^(handoff:|handoff$|templates$|notes:|queue$)/
/** The keys a restore may write: what this plugin itself stores, and nothing else a file might name. */
const KNOWN = /^(scan-v1|legacy-v1|ledger-v1|reqlog|gaps|ratios(:[a-z0-9]+)?|decisions|preflight-cal|profile:[a-z0-9]+|accounts|templates|handoffs|handoff:.{1,400}|ttlShare|ttlRecent|notes:[a-z0-9]+|queue|tasks-seen|profiles)$/

export type Backup = { kind: 'usage-pro-backup'; v: 1; at: number; app: string; withTexts: boolean; sum: string; keys: Record<string, unknown> }

/** The text the checksum is made over: the keys in order, so the same content always gives the same sum. */
export function backupBody(keys: Record<string, unknown>): string {
  return JSON.stringify(Object.fromEntries(Object.entries(keys).sort((a, b) => a[0].localeCompare(b[0]))))
}

export function pickBackup(entries: readonly (readonly [string, unknown])[], withTexts: boolean): Record<string, unknown> {
  const keys: Record<string, unknown> = {}
  for (const [key, value] of entries) {
    if (NEVER.test(key) || value === undefined) continue
    if (TEXTS.test(key) && !withTexts) continue
    keys[key] = value
  }

  return keys
}

export function readBackup(text: string): { backup?: Backup; error?: string } {
  let b: Partial<Backup>
  try {
    b = JSON.parse(text) as Partial<Backup>
  } catch {
    return { error: 'that file is not JSON' }
  }
  if (typeof b !== 'object' || b === null || b.kind !== 'usage-pro-backup') return { error: 'that file is not a backup of this plugin' }
  if (b.v !== 1) return { error: `that backup is in format ${String(b.v)}, which this version does not read: update the plugin` }
  if (typeof b.keys !== 'object' || b.keys === null || typeof b.sum !== 'string') return { error: 'that backup is incomplete' }

  return { backup: { kind: 'usage-pro-backup', v: 1, at: Number(b.at) || 0, app: String(b.app ?? ''), withTexts: b.withTexts === true, sum: b.sum, keys: b.keys as Record<string, unknown> } }
}

export type RestorePlan = { write: string[]; same: string[]; refused: string[]; lines: string[] }

/** What a restore would change. A key this plugin does not store is refused, whatever the file says. */
export function restorePlan(backup: Backup, current: ReadonlyMap<string, unknown>, sumNow: string): RestorePlan {
  const write: string[] = []
  const same: string[] = []
  const refused: string[] = []
  for (const [key, value] of Object.entries(backup.keys)) {
    if (!KNOWN.test(key) || NEVER.test(key)) refused.push(key)
    else if (JSON.stringify(current.get(key) ?? null) === JSON.stringify(value)) same.push(key)
    else write.push(key)
  }
  const lines: string[] = []
  if (sumNow !== backup.sum) {
    return { write: [], same, refused, lines: ['The checksum does not match: the file was changed or cut after it was written. Nothing is restored from it.'] }
  }
  lines.push(`Backup of ${dayKey(backup.at)}, written by version ${backup.app || 'unknown'}; its checksum holds.`)
  lines.push(write.length > 0 ? `Would replace ${write.length} entr${write.length === 1 ? 'y' : 'ies'}: ${write.map(k => (k.startsWith('handoff:') ? 'a handoff' : k.startsWith('profile:') ? 'a project profile' : k)).join(', ')}.` : 'Everything in it is already here: nothing to restore.')
  if (same.length > 0) lines.push(`${same.length} entr${same.length === 1 ? 'y is' : 'ies are'} the same here already.`)
  if (refused.length > 0) lines.push(`${refused.length} entr${refused.length === 1 ? 'y' : 'ies'} in the file ${refused.length === 1 ? 'is' : 'are'} not something this plugin stores and would be left out.`)
  if (write.length > 0) lines.push('What is here now is written to a file first, so the restore can be taken back. Settings, the sync link and this device\'s identity are never part of a backup.')

  return { write, same, refused, lines }
}
