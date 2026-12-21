// Import from Usage Pilot, the tool this plugin grew out of. Its store is one
// JSON file beside this plugin's own. What it holds is read as data from
// outside: every value is checked for its shape, nothing in it is run or
// trusted, and a credential in it is never copied.
//
// What is worth carrying over is the usage of transcripts that are gone from
// disk: Claude Code deletes old transcripts, and only the old tool's archives
// still know them. Transcripts still on disk are left out, since this plugin
// reads them itself; that is what keeps an import from counting twice.
//
// The imported usage is kept as a layer of its own (`legacy-v1`), frozen at
// the import. The scan cache is not rewritten, so an undo is dropping the layer.

import type { Prefs } from '../types'
import { dayKey, dirname, hash, usd } from './fmt'
import { asCache, cleanRows, coarsen, isArchive, merger } from './scan'
import type { Rows, ScanCache } from './scan'

export const LEGACY_KEY = 'legacy-v1'
/** The plugin whose store is read. */
export const OLD_PLUGIN = 'usage-pilot'
/** What the layer may take of the 4 MiB store: older hours are rolled up until it fits. */
export const LEGACY_LIMIT = 600_000

const HOUR = 3_600_000
const ARCHIVE = '@archive:'
const MAX_HANDOFFS = 400_000
const KNOWN = new Set(['device', 'prefs', 'scan-v1', 'ttlShare', 'ttlRecent', 'ledger-v1', 'sync-link'])

export type LegacyArchive = Rows & { cwd: string; last: number }

/** The imported usage as stored: archives by working folder, and the old tool's own request log. */
export type LegacyLayer = {
  v: 1
  /** The store file's name, without its folder. */
  source: string
  fingerprint: string
  at: number
  archives: Record<string, LegacyArchive>
  /** The old tool's log of the requests it saw: the history where there are no transcripts (Cowork). */
  ledger: Rows
  /** Hashed paths of transcripts this import marked as partly counted, taken back by an undo. */
  marks: string[]
  /** Where this plugin had such a mark of its own before the import: what an undo puts back. */
  was?: Record<string, number>
  req: number
  micros: number
}

export type StoreFile = { name: string; path: string; size: number; mtimeMs: number; isInline: boolean }

/** What this plugin knows itself when an import is planned. */
export type Own = {
  cache: ScanCache
  /** Every transcript on disk now. */
  onDisk: ReadonlySet<string>
  ledger: Rows
  /** Whether this plugin's own log is the history here (no transcripts, as in Cowork). */
  isLedgerMode: boolean
  /** The keys this plugin's store holds. */
  keys: ReadonlySet<string>
  hasLink: boolean
}

export type ImportPlan = {
  source: StoreFile
  layer: LegacyLayer
  /** Transcripts on disk whose first bytes an imported archive already holds: hashed path, and the bytes counted. */
  gone: Record<string, number>
  /** Paths to take out of this plugin's cache: each is read again from the byte its mark names. */
  reread: string[]
  usage: { folders: number; deleted: number; onDisk: number; malformed: number; badRows: number; overlap: number; first: number; last: number }
  ledger: { rows: number; req: number; micros: number; isUsed: boolean }
  prefs: Partial<Pick<Prefs, 'showBand' | 'scope' | 'preflight'>>
  device?: { id: string; writer?: string; name?: string; nameFor?: string }
  handoffs: Record<string, { text: string; at: number; cwd?: string; told?: boolean }>
  folder?: string
  ttl: { share?: number; recent?: '1h' | '5m' }
  /** What was found and deliberately left behind, a sentence each. */
  notes: string[]
  /** Keys this version does not know: named, never read. */
  unsupported: string[]
}

// ------------------------------------------------------------ finding the store

/** The stores Usage Pilot left on this computer: the installed one first, then the newest. */
export function pickStores(entries: readonly { name: string; kind: string; size: number; mtimeMs: number }[], folder: string): StoreFile[] {
  const pattern = new RegExp(`^${OLD_PLUGIN}_(.+)-[0-9a-f]{6,}\\.json$`)

  return entries
    .filter(e => e.kind === 'file' && pattern.test(e.name))
    .map(e => ({
      name: e.name,
      path: `${folder}/${e.name}`,
      size: e.size,
      mtimeMs: e.mtimeMs,
      isInline: (pattern.exec(e.name)?.[1] ?? '') === 'inline',
    }))
    .sort((a, b) => Number(a.isInline) - Number(b.isInline) || b.mtimeMs - a.mtimeMs)
}

/**
 * The stores a fresh install may take over: those of the other edition and of the build before the two were
 * split, the one last written first. Never this plugin's own, and never the old Usage Pilot's (that is /usage-import).
 */
export function pickPredecessors(entries: readonly { name: string; kind: string; size: number; mtimeMs: number }[], folder: string, ids: readonly string[]): StoreFile[] {
  const pattern = new RegExp(`^(${ids.map(id => id.replace(/[^\w-]/g, '')).join('|')})_(.+)-[0-9a-f]{6,}\\.json$`)

  return entries
    .filter(e => e.kind === 'file' && ids.length > 0 && pattern.test(e.name) && e.size > 2 && e.size <= 4_000_000)
    .map(e => ({ name: e.name, path: `${folder}/${e.name}`, size: e.size, mtimeMs: e.mtimeMs, isInline: (pattern.exec(e.name)?.[2] ?? '') === 'inline' }))
    .sort((a, b) => Number(a.isInline) - Number(b.isInline) || b.mtimeMs - a.mtimeMs)
}

/** Keys of a predecessor's store that are its own moment and are not taken over. */
const NOT_ADOPTED = /^(boot|log|welcomed|adopted-from|backup-undo|report-last|settings-at|setup-done)$/

/** What of a predecessor's store is taken over: every value it kept, but for the marks of its own starts. Nothing where the text is no store. */
export function adoptable(text: string): Record<string, unknown> | undefined {
  let held: unknown
  try {
    held = JSON.parse(text)
  } catch {
    return undefined
  }
  if (typeof held !== 'object' || held === null || Array.isArray(held)) return undefined
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(held)) {
    if (key.length <= 500 && !NOT_ADOPTED.test(key) && value !== undefined && value !== null) out[key] = value
  }

  return Object.keys(out).length > 0 ? out : undefined
}

// ------------------------------------------------------------ planning

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x)
const text = (x: unknown, max: number): string => (typeof x === 'string' ? x.slice(0, max) : '')
const finite = (x: unknown): number | undefined => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : undefined)

function sums(rows: Rows): { req: number; micros: number; first: number; last: number } {
  let req = 0
  let micros = 0
  let first = Infinity
  let last = 0
  for (const r of rows.rows) {
    req += r[2] ?? 0
    micros += r[8] ?? 0
    first = Math.min(first, r[0] ?? 0)
    last = Math.max(last, r[0] ?? 0)
  }

  return { req, micros, first: Number.isFinite(first) ? first : 0, last }
}

/**
 * Takes `own` out of `from`, cell by cell (an hour and a model): what is left
 * is what `from` knows beyond `own`. Where both hold the same requests, adding
 * the rest to `own` counts them once.
 */
export function beyond(from: Rows, own: Rows): { rows: Rows; overlap: number } {
  const held = new Map<string, number[]>()
  for (const r of own.rows) held.set(`${r[0]}:${own.models[r[1] ?? 0] ?? ''}`, r)
  let overlap = 0
  const rows: number[][] = []
  for (const r of from.rows) {
    const mine = held.get(`${r[0]}:${from.models[r[1] ?? 0] ?? ''}`)
    if (!mine) {
      rows.push([...r])
      continue
    }
    overlap += 1
    const rest = [r[0] ?? 0, r[1] ?? 0, ...r.slice(2).map((n, i) => Math.max(0, n - (mine[i + 2] ?? 0)))]
    if (rest.slice(2).some(n => n > 0)) rows.push(rest)
  }

  return { rows: { models: [...from.models], rows }, overlap }
}

/**
 * `beyond` where either side may have rolled its hours up: the two are compared
 * month by month, and what is left of a month is spread over the rows `from`
 * had in it, in their proportion. So the rest keeps its days and hours, and
 * every count sums to exactly what the monthly comparison left.
 */
export function beyondByMonth(from: Rows, own: Rows, now: number): { rows: Rows; overlap: number } {
  const whole = coarsen(from, now, 0, 0)
  const rest = beyond(whole, coarsen(own, now, 0, 0))
  if (rest.overlap === 0) return { rows: { models: [...from.models], rows: from.rows.map(r => [...r]) }, overlap: 0 }
  const cellOf = (r: readonly number[]) => `${coarsen({ models: from.models, rows: [[...r]] }, now, 0, 0).rows[0]?.[0] ?? 0}:${from.models[r[1] ?? 0] ?? ''}`
  const keyed = (rows: Rows) => new Map<string, number[]>(rows.rows.map(r => [`${r[0]}:${rows.models[r[1] ?? 0] ?? ''}`, r]))
  const before = keyed(whole)
  const after = keyed(rest.rows)
  const cells = new Map<string, number[][]>()
  for (const r of from.rows) {
    const key = cellOf(r)
    cells.set(key, [...(cells.get(key) ?? []), r])
  }
  const rows: number[][] = []
  for (const [key, members] of cells) {
    const left = after.get(key)
    const had = before.get(key)
    if (!left || !had) continue
    const given = new Array<number>(left.length).fill(0)
    members.forEach((r, at) => {
      const isLast = at === members.length - 1
      const out = [r[0] ?? 0, r[1] ?? 0]
      for (let i = 2; i < left.length; i++) {
        const total = had[i] ?? 0
        const share = isLast ? (left[i] ?? 0) - (given[i] ?? 0) : total > 0 ? Math.floor(((r[i] ?? 0) * (left[i] ?? 0)) / total) : 0
        given[i] = (given[i] ?? 0) + share
        out.push(Math.max(0, share))
      }
      if (out.slice(2).some(n => n > 0)) rows.push(out)
    })
  }
  rows.sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0) || (a[1] ?? 0) - (b[1] ?? 0))

  return { rows: { models: [...from.models], rows }, overlap: rest.overlap }
}

/** Rolls the layer's older hours up until it fits what the store can spare. Nothing is dropped. */
export function fitLayer(layer: LegacyLayer, now: number, limit = LEGACY_LIMIT): LegacyLayer {
  const steps: readonly (readonly [number, number])[] = [
    [90, 400],
    [30, 180],
    [7, 30],
    [0, 0],
  ]
  for (const [dayAfter, monthAfter] of steps) {
    if (JSON.stringify(layer).length <= limit) break
    for (const [key, held] of Object.entries(layer.archives)) {
      layer.archives[key] = { ...held, ...coarsen(held, now, dayAfter, monthAfter) }
    }
    layer.ledger = coarsen(layer.ledger, now, dayAfter, monthAfter)
  }

  return layer
}

/**
 * Reads what a Usage Pilot store holds and says what an import would carry
 * over, given what this plugin already knows. Changes nothing.
 */
export function planImport(stored: unknown, own: Own, source: StoreFile, now: number): ImportPlan | { error: string } {
  if (!isObject(stored)) return { error: 'that file is not a Usage Pilot store (it holds no JSON object)' }
  const notes: string[] = []
  const unsupported = Object.keys(stored)
    .filter(key => !KNOWN.has(key) && !key.startsWith('handoff:'))
    .map(key => key.replace(/[^\w.:-]/g, '?').slice(0, 40))
    .slice(0, 20)

  // ---- usage: the archives, and the chats whose transcripts are gone
  const cache = asCache(stored['scan-v1'], true)
  const hashed = new Map<string, string>()
  for (const path of own.onDisk) hashed.set(hash(path), path)
  const archives: Record<string, LegacyArchive> = {}
  const open = new Map<string, ReturnType<typeof merger>>()
  const into = (folder: string, rows: Rows, last: number) => {
    const key = folder.slice(0, 400)
    let m = open.get(key)
    if (!m) {
      const held: LegacyArchive = { models: [], rows: [], cwd: key, last: 0 }
      archives[key] = held
      m = merger(held)
      open.set(key, m)
    }
    m.add(rows)
    const held = archives[key]
    if (held) held.last = Math.max(held.last, last)
  }
  const usage = { folders: 0, deleted: 0, onDisk: 0, malformed: 0, badRows: 0, overlap: 0, first: 0, last: 0 }
  for (const [path, agg] of Object.entries(isObject(cache.files) ? cache.files : {})) {
    const rows = cleanRows(agg)
    if (!rows) {
      usage.malformed += 1
      continue
    }
    // Rows that are not usage (a negative count, a text, a model that is not listed) are left out one by one.
    usage.badRows += ((agg as { rows: unknown[] }).rows.length ?? 0) - rows.rows.length
    const last = finite((agg as { last?: unknown }).last) ?? 0
    const cwd = text((agg as { cwd?: unknown }).cwd, 400)
    if (isArchive(path)) into(cwd || path.slice(ARCHIVE.length), rows, last)
    else if (own.onDisk.has(path) || path in own.cache.files) usage.onDisk += 1
    else {
      usage.deleted += 1
      into(cwd || dirname(path), rows, last)
    }
  }
  // A transcript still on disk that the old tool had folded into an archive: that
  // archive holds its first bytes, so this plugin counts it only from there on.
  const gone: Record<string, number> = {}
  const reread: string[] = []
  for (const [key, at] of Object.entries(isObject(cache.gone) ? cache.gone : {})) {
    const upTo = finite(at)
    const path = hashed.get(key)
    if (upTo === undefined || upTo < 0 || !path) continue
    // A mark past the end of the transcript as it stands (rewritten shorter since, or a damaged store) would hide it for good.
    const size = own.cache.files[path]?.size
    if (size !== undefined && size > 0 && upTo > size) continue
    gone[key] = Math.max(upTo, own.cache.gone?.[key] ?? 0)
    if (path in own.cache.files) reread.push(path)
  }
  // What this plugin archived itself may be in the old archives too: take it out, month by month,
  // since either side may have rolled its hours up.
  for (const [key, held] of Object.entries(archives)) {
    const mine = own.cache.files[ARCHIVE + key]
    if (!mine) continue
    const rest = beyondByMonth(held, mine, now)
    usage.overlap += rest.overlap
    archives[key] = { ...held, ...rest.rows }
  }
  for (const [key, held] of Object.entries(archives)) {
    if (held.rows.length === 0) delete archives[key]
  }
  usage.folders = Object.keys(archives).length

  // ---- the old tool's own log: the history only where there are no transcripts
  const oldLedger = cleanRows(stored['ledger-v1']) ?? { models: [], rows: [] }
  const ledgerRest = own.isLedgerMode ? beyond(oldLedger, own.ledger).rows : { models: [], rows: [] }
  const ledgerSums = sums(ledgerRest)
  if (!own.isLedgerMode && oldLedger.rows.length > 0) {
    notes.push('The old request log is not needed here: this device has transcripts, and they are the history.')
  }

  // ---- preferences: what shows, never what calls a model
  const prefs: ImportPlan['prefs'] = {}
  const oldPrefs = isObject(stored.prefs) && isObject(stored.prefs.prefs) ? stored.prefs.prefs : undefined
  if (oldPrefs) {
    if (typeof oldPrefs.showBand === 'boolean') prefs.showBand = oldPrefs.showBand
    if (oldPrefs.scope === 'device' || oldPrefs.scope === 'all') prefs.scope = oldPrefs.scope
    if (oldPrefs.preflight === 'off') prefs.preflight = 'off'
    if (oldPrefs.preflight === 'always' || oldPrefs.preflight === 'auto') {
      notes.push(`Preflight was set to "${oldPrefs.preflight}", which calls a model for every prompt: it is not turned on here. Set it in the stats pane if you want it.`)
    }
    if (oldPrefs.keepWarm === true) {
      notes.push('Keep-warm was on, and it sends requests while you are away: it stays off here. /keepwarm on turns it on.')
    }
  }

  // ---- the device's name beside the others
  let device: ImportPlan['device']
  // Never the id of the file cloud or Cowork sessions share: this device would write into theirs.
  if (isObject(stored.device) && /^[\w-]{1,40}$/.test(text(stored.device.id, 41)) && !/^(cloud|cowork)/i.test(text(stored.device.id, 41))) {
    const writer = text(stored.device.writer, 41)
    device = {
      id: text(stored.device.id, 40),
      ...(/^[\w-]{1,40}$/.test(writer) ? { writer } : {}),
      ...(text(stored.device.name, 40) ? { name: text(stored.device.name, 40), nameFor: text(stored.device.nameFor, 80) } : {}),
    }
  }

  // ---- handoffs: this computer's own notes, copied where there is none yet
  const handoffs: ImportPlan['handoffs'] = {}
  let size = 0
  for (const [key, value] of Object.entries(stored)) {
    if (!key.startsWith('handoff:') || key.length > 500 || !isObject(value)) continue
    const body = text(value.text, 200_000)
    const at = finite(value.at)
    if (!body || at === undefined || own.keys.has(key)) continue
    size += body.length
    if (size > MAX_HANDOFFS) {
      notes.push('Some handoffs were left behind: together they are larger than the store can spare.')
      break
    }
    handoffs[key] = { text: body, at, ...(text(value.cwd, 400) ? { cwd: text(value.cwd, 400) } : {}), ...(value.told === true ? { told: true } : {}) }
  }

  // ---- where the devices meet: a folder is carried over, a token never
  let folder: string | undefined
  if (isObject(stored['sync-link'])) {
    const link = stored['sync-link']
    const named = text(link.folder, 400)
    // A folder on this computer only: no network share, and nothing that climbs out with "..".
    if (named && /^(~|\/(?!\/)|[A-Za-z]:[\\/])/.test(named) && !/(^|[\\/])\.\.([\\/]|$)/.test(named) && !own.hasLink) folder = named
    if (typeof link.token === 'string' && link.token.length > 0) {
      notes.push(
        'A GitHub token was stored there in plain text. It is not copied. To keep syncing through the gist, paste a token into the plugin setting "Device sync: GitHub token", which the app keeps as a secret. ' +
          'Consider making a new token on github.com and deleting the old one: /devices link showed it in the chat.',
      )
    }
  }

  const share = finite(stored.ttlShare)
  const recent = stored.ttlRecent === '1h' || stored.ttlRecent === '5m' ? stored.ttlRecent : undefined

  const all = merger()
  for (const held of Object.values(archives)) all.add(held)
  const total = sums(all.rows)
  usage.first = total.first
  usage.last = total.last
  const layer = fitLayer(
    {
      v: 1,
      source: source.name,
      fingerprint: '',
      at: now,
      archives,
      ledger: ledgerRest,
      marks: Object.keys(gone),
      was: Object.fromEntries(Object.keys(gone).flatMap(key => (own.cache.gone?.[key] === undefined ? [] : [[key, own.cache.gone[key]]]))),
      req: total.req + ledgerSums.req,
      micros: total.micros + ledgerSums.micros,
    },
    now,
  )
  // The same store read twice plans the same import: what tells two apart is the usage itself.
  layer.fingerprint = hash(
    [source.name, total.req, total.micros, all.rows.rows.length, oldLedger.rows.length, sums(oldLedger).micros, device?.id ?? ''].join('|'),
  )

  return {
    source,
    layer,
    gone,
    reread,
    usage,
    ledger: { rows: ledgerRest.rows.length, req: ledgerSums.req, micros: ledgerSums.micros, isUsed: own.isLedgerMode },
    prefs,
    device,
    handoffs,
    folder,
    ttl: { ...(share !== undefined && share <= 1 ? { share } : {}), ...(recent ? { recent } : {}) },
    notes,
    unsupported,
  }
}

// ------------------------------------------------------------ in words

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`

/** Whether the plan carries anything at all. */
export function isEmptyPlan(p: ImportPlan): boolean {
  return (
    p.layer.req === 0 &&
    Object.keys(p.handoffs).length === 0 &&
    Object.keys(p.prefs).length === 0 &&
    !p.device &&
    !p.folder
  )
}

/** The plan as a person reads it before saying yes. */
export function importPreview(p: ImportPlan, settings: readonly string[] = []): string {
  const lines = [
    'Import from Usage Pilot: preview. Nothing is changed yet.',
    `Source: ${p.source.name}${p.source.isInline ? ' (a development copy)' : ''}, last written ${dayKey(p.source.mtimeMs)}.`,
    '',
    'Would be imported:',
  ]
  const micros = p.layer.micros - p.ledger.micros
  const req = p.layer.req - p.ledger.req
  lines.push(
    req > 0
      ? `- Usage history: ${plural(req, 'request')}, ${usd(micros / 1e6)} at API prices, ${dayKey(p.usage.first * HOUR)} to ${dayKey(p.usage.last * HOUR)}, from ${plural(p.usage.deleted, 'deleted chat')} and the old archives, in ${plural(p.usage.folders, 'folder')}.`
      : '- Usage history: nothing beyond what this plugin reads itself.',
  )
  if (p.usage.onDisk > 0) {
    lines.push(`  ${plural(p.usage.onDisk, 'transcript')} still on disk ${p.usage.onDisk === 1 ? 'is' : 'are'} left out: this plugin reads ${p.usage.onDisk === 1 ? 'it' : 'them'} itself, so nothing is counted twice.`)
  }
  if (p.usage.overlap > 0) {
    lines.push(`  ${plural(p.usage.overlap, 'month')} of a folder ${p.usage.overlap === 1 ? 'is' : 'are'} in this plugin's own archive too: counted once.`)
  }
  if (p.reread.length > 0 || Object.keys(p.gone).length > 0) {
    lines.push(`  ${plural(Object.keys(p.gone).length, 'transcript')} on disk ${Object.keys(p.gone).length === 1 ? 'is' : 'are'} partly in the old archives: counted from there on.`)
  }
  if (p.ledger.isUsed && p.ledger.req > 0) {
    lines.push(`- The old request log: ${plural(p.ledger.req, 'request')}, ${usd(p.ledger.micros / 1e6)} (the history here, where there are no transcripts).`)
  }
  if (p.device) lines.push(`- This device's identity beside your others${p.device.name ? ` (named "${p.device.name}")` : ''}, so it stays one device in the sync.`)
  const shown = [
    p.prefs.showBand !== undefined ? `usage bar ${p.prefs.showBand ? 'shown' : 'hidden'}` : '',
    p.prefs.scope ? `period tabs show ${p.prefs.scope === 'all' ? 'all devices' : 'this device'}` : '',
    p.prefs.preflight ? 'preflight off' : '',
  ].filter(Boolean)
  if (shown.length) lines.push(`- Display choices: ${shown.join(', ')}.`)
  const handoffs = Object.keys(p.handoffs).filter(key => key !== 'handoff:last').length
  if (handoffs > 0) lines.push(`- ${plural(handoffs, 'saved handoff')}.`)
  if (p.folder) lines.push(`- The sync folder ${p.folder}.`)
  if (settings.length) lines.push(`- Settings that differ from the defaults: ${settings.join(', ')}.`)
  if (p.notes.length || p.usage.malformed > 0 || p.usage.badRows > 0) {
    lines.push('', 'Left behind:')
    for (const note of p.notes) lines.push(`- ${note}`)
    if (p.usage.malformed > 0) lines.push(`- ${plural(p.usage.malformed, 'entry', 'entries')} that did not have the shape of usage.`)
    if (p.usage.badRows > 0) lines.push(`- ${plural(p.usage.badRows, 'row')} of usage with values that cannot be counts.`)
  }
  if (p.unsupported.length) lines.push('', `Not understood, and left alone: ${p.unsupported.join(', ')}.`)
  lines.push(
    '',
    isEmptyPlan(p) && settings.length === 0
      ? 'There is nothing to import.'
      : '/usage-import apply imports this. A backup of this plugin\'s own data is written first, and /usage-import undo takes the usage back out.',
  )

  return lines.join('\n')
}

/** One line on the layer in place: what `/usage-import` answers once an import is done. */
export function layerLine(layer: LegacyLayer): string {
  return `Imported from Usage Pilot on ${dayKey(layer.at)}: ${plural(layer.req, 'request')}, ${usd(layer.micros / 1e6)} at API prices, in ${plural(Object.keys(layer.archives).length, 'folder')} (from ${layer.source}).`
}

/** Reads a stored layer, or nothing where the value is not one. */
export function asLayer(stored: unknown): LegacyLayer | undefined {
  if (!isObject(stored) || stored.v !== 1 || !isObject(stored.archives)) return undefined
  const archives: Record<string, LegacyArchive> = {}
  for (const [key, held] of Object.entries(stored.archives)) {
    const rows = cleanRows(held)
    if (rows) archives[key] = { ...rows, cwd: text((held as { cwd?: unknown }).cwd, 400), last: finite((held as { last?: unknown }).last) ?? 0 }
  }

  return {
    v: 1,
    source: text(stored.source, 120),
    fingerprint: text(stored.fingerprint, 40),
    at: finite(stored.at) ?? 0,
    archives,
    ledger: cleanRows(stored.ledger) ?? { models: [], rows: [] },
    marks: Array.isArray(stored.marks) ? stored.marks.filter((m): m is string => typeof m === 'string').slice(0, 5_000) : [],
    was: isObject(stored.was) ? Object.fromEntries(Object.entries(stored.was).filter((x): x is [string, number] => (finite(x[1]) ?? -1) >= 0)) : {},
    req: finite(stored.req) ?? 0,
    micros: finite(stored.micros) ?? 0,
  }
}
