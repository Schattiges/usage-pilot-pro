// Made by scripts/make-plugins.mjs from hooks/scan.ts: change it there.
// Reads Claude Code's own transcripts (~/.claude/projects/**/*.jsonl) for the
// usage the API reported on every request, so history covers sessions from
// before this mod was installed. A transcript only grows, so a changed file is
// read from where the last read ended, and one of any size is read in pieces.

                                                           
import { basename, dayKey, dayLabel, daysBefore, dirname, hash, monthKey, monthLabel, weekKey, windowHolds, windowMs } from './fmt.mjs'
import { costOf, modelLabel, ratesFor, rightCost, wasMispriced } from './pricing.mjs'
                                      

/** Usage by hour and model: rows of [hour, model, req, in, out, read, write5m, write1h, usd x 1e6]. */
                                                         

/** One file's usage, and how far the file has been read. */
                              
              
                 
                   
             
              
                                                                                           
             
                                                                                   
                
                                                                                                                                                                               
                                                         
                                                                                                   
              
                                                                                                                            
               
     
                                                                                                 
                                                                                               
                                                                         
     
                   
 

                         
      
                                
     
                                                                             
                                                             
     
                               
 

/** Reads `length` bytes of a file from `offset`, as text. */
                                                                        

const HOUR = 3_600_000
const DAY = 24 * HOUR
/** The store holds 4 MiB per plugin; the log, the handoffs and the settings need the rest. */
export const STORE_LIMIT = 2_400_000
/** One read of a transcript: under the 4 MiB a single `$.fs.read` may answer. */
export const CHUNK = 2 * 1024 * 1024
const KEEP_IDS = 48
/** How many bytes before a file's read mark are hashed to tell a rewritten file from a grown one. */
const PROBE = 256
/** The step of `fine` rows, and how long they are kept: a day more than the longest limit window. */
export const FINE = 5 * 60_000
const FINE_DAYS = 8
const ARCHIVE = '@archive:'
const COLUMNS = 9
/** How old an hour is before it is rolled into its day, and a day into its month: tried in turn until the cache fits. */
const ROLLUPS                                         = [
  [90, 400],
  [30, 180],
  // Never tighter than the views read: the hour of day over 30 days, weeks over eight.
  [45, 120],
  // A month goes to its 15th only once all of it is older than the eight weeks shown.
  [31, 93],
]

export const SCAN_KEY = 'scan-v1'

export const isArchive = (path        )          => path.startsWith(ARCHIVE)

// ------------------------------------------------------------ rows

/** Adds rows together by hour and model name, whatever order each side lists its models in. */
export function merger(into       = { models: [], rows: [] }) {
  const index = new Map(into.rows.map(r => [`${r[0]}:${r[1]}`, r]))

  return {
    rows: into,
    add(from      , fromHour = -Infinity)       {
      const map = from.models.map(model => {
        const at = into.models.indexOf(model)

        return at < 0 ? into.models.push(model) - 1 : at
      })
      for (const r of from.rows) {
        const hour = r[0] ?? 0
        if (hour < fromHour) continue
        const mi = map[r[1] ?? 0] ?? 0
        const key = `${hour}:${mi}`
        const row = index.get(key)
        if (row) {
          for (let i = 2; i < COLUMNS; i++) row[i] = (row[i] ?? 0) + (r[i] ?? 0)
        } else {
          const copy = [hour, mi, ...r.slice(2, COLUMNS)]
          into.rows.push(copy)
          index.set(key, copy)
        }
      }
    },
  }
}

/** Every file's usage as one set of rows: what this device used, by hour and model. */
export function foldAll(cache           )       {
  const all = merger()
  for (const agg of Object.values(cache.files)) all.add(agg)

  return all.rows
}

/** Stored rows with the costs set right that an earlier version counted at another model's price. `step` is what column 0 counts. */
export function rightRows(models                   , rows            , step = HOUR)             {
  if (!models.some(wasMispriced)) return rows

  return rows.map(r => {
    const cost = rightCost(models[r[1] ?? 0] ?? '', r, (r[0] ?? 0) * step)

    return cost === r[8] ? r : [...r.slice(0, 8), cost, ...r.slice(9)]
  })
}

/** The usage log as stored, in the shape and at the prices it should have. */
export function asLedger(stored         )       {
  const held = stored                             
  const models = held?.models ?? []

  return { models, rows: rightRows(models, held?.rows ?? []) }
}

/**
 * Rows that came from outside this session (a device file, an imported store),
 * kept only where they have the shape of usage: nine finite, non-negative
 * numbers and a model the list names.
 */
export function cleanRows(x         )                   {
  const r = x                        
  if (typeof r !== 'object' || r === null || !Array.isArray(r.models) || !Array.isArray(r.rows)) return undefined
  const models = r.models.map(m => String(m).slice(0, 80))

  const rows = r.rows
    .filter(
      (row)                  =>
        Array.isArray(row) &&
        row.length >= COLUMNS &&
        row.slice(0, COLUMNS).every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0) &&
        Number.isInteger(row[1]) &&
        (row[1]          ) < Math.max(1, models.length),
    )
    .map(row => row.slice(0, COLUMNS))

  return { models, rows: rightRows(models, rows) }
}

/** The hour that stands for a whole local day (its noon), or for a whole month (noon on the 15th). */
export function standIn(hour        , isMonth         )         {
  const d = new Date(hour * HOUR + HOUR / 2)

  return Math.floor(new Date(d.getFullYear(), d.getMonth(), isMonth ? 15 : d.getDate(), 12).getTime() / HOUR)
}

/**
 * Rolls old hours up instead of dropping them: past `dayAfter` days a day's
 * rows become one row per model, past `monthAfter` days a month's do. Every
 * count and cost is kept, so lifetime totals outlive any retention; only the
 * hour of day is lost, which no view asks of rows that old. Doing it twice
 * changes nothing.
 */
export function coarsen(rows      , now        , dayAfter = 90, monthAfter = 400)       {
  const dayCut = Math.floor((now - dayAfter * DAY) / HOUR)
  const monthCut = Math.floor((now - monthAfter * DAY) / HOUR)
  const recent             = []
  const old             = []
  for (const r of rows.rows) {
    const hour = r[0] ?? 0
    if (hour >= dayCut) recent.push([...r])
    // A day goes into its month only where the month's own stand-in (the 15th) is past the cut too:
    // usage is never dated later into a recent window or the future. A second pass leaves it alone.
    else old.push([standIn(hour, standIn(hour, true) < monthCut), ...r.slice(1)])
  }
  if (old.length === 0) return { models: [...rows.models], rows: recent }
  const all = merger({ models: [...rows.models], rows: recent })
  all.add({ models: rows.models, rows: old })
  all.rows.rows.sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0) || (a[1] ?? 0) - (b[1] ?? 0))

  return all.rows
}

// ------------------------------------------------------------ one transcript

              
                       
                        
                                  
                                      
                                                                                             
                
 

             
               
                    
                    
                    
              
                                                          
 

/** What one response has added so far in this read: a later line of it that reports more output raises it. */
                                                                                                  

                                                                                                                                                         

/** A count from a transcript line: a number that is not negative, or nothing. */
const count = (v         )         => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)

function begin(was          )       {
  const agg          = was
    ? { ...was, models: [...was.models], rows: was.rows.map(r => [...r]) }
    : { size: 0, mtimeMs: 0, sessionId: '', cwd: '', last: 0, models: [], rows: [] }

  const fine = (was?.fine ?? []).map(r => [...r])

  const byKey = new Map(agg.rows.map(r => [`${r[0]}:${r[1]}`, r]))
  const byStep = new Map(fine.map(r => [`${r[0]}:${r[1]}`, r]))
  const counted = new Map                 ()
  // The response the last read ended on may go on in this one: its rows are found again by their keys.
  if (was?.tail && Array.isArray(was.tail) && was.tail.length === 6) {
    const [id, hour, mi, step, output, micros] = was.tail
    const rows = [byKey.get(`${hour}:${mi}`), byStep.get(`${step}:${mi}`)].filter((r)                => r !== undefined)
    if (typeof id === 'string' && rows.length > 0) counted.set(id, { rows, output: Number(output) || 0, micros: Number(micros) || 0, key: [hour, mi, step] })
  }

  return {
    agg,
    byKey,
    fine: byStep,
    seen: new Set(was?.ids ?? []),
    counted,
    lastId: typeof was?.tail?.[0] === 'string' ? was.tail[0] : '',
  }
}

function foldLine(w      , raw        )       {
  const agg = w.agg
  if (!agg.cwd && raw.includes('"cwd"')) {
    try {
      const line = JSON.parse(raw)        
      agg.cwd = typeof line.cwd === 'string' ? line.cwd : ''
      agg.sessionId = agg.sessionId || (typeof line.sessionId === 'string' ? line.sessionId : '')
    } catch {
      // a torn last line while the session writes it
    }
  }
  if (!raw.includes('"usage"') || !raw.includes('"assistant"')) return
  let line      
  try {
    line = JSON.parse(raw)        
  } catch {
    return
  }
  const message = line.message
  const usage = message?.usage
  const model = message?.model
  if (line.type !== 'assistant' || !usage || typeof usage !== 'object' || typeof model !== 'string' || !model || model === '<synthetic>') return
  const t = Date.parse(typeof line.timestamp === 'string' ? line.timestamp : '')
  if (!Number.isFinite(t)) return
  const input = count(usage.input_tokens)
  const output = count(usage.output_tokens)
  const read = count(usage.cache_read_input_tokens)
  const written = count(usage.cache_creation_input_tokens)
  const write1h = count(usage.cache_creation?.ephemeral_1h_input_tokens)
  const write5m = usage.cache_creation?.ephemeral_5m_input_tokens === undefined ? Math.max(0, written - write1h) : count(usage.cache_creation.ephemeral_5m_input_tokens)
  // One response is written as several lines, one per content block. It is counted once; where an early
  // line carries the output so far and a later one the final figure, the larger one is what was billed.
  const id = message.id || line.requestId ? hash(`${message.id ?? ''}:${line.requestId ?? ''}`) : ''
  if (id && w.seen.has(id)) {
    const had = w.counted.get(id)
    if (!had || output <= had.output) return
    const micros = Math.round(costOf({ input_tokens: input, output_tokens: output, cache_read_input_tokens: read, cache_creation_input_tokens: written, write5m, write1h, speed: usage.speed }, model, '5m', t) * 1e6)
    for (const into of had.rows) {
      into[4] = (into[4] ?? 0) + output - had.output
      into[8] = (into[8] ?? 0) + Math.max(0, micros - had.micros)
    }
    had.output = output
    had.micros = Math.max(had.micros, micros)

    return
  }
  if (id) w.seen.add(id)
  agg.sessionId = agg.sessionId || (typeof line.sessionId === 'string' ? line.sessionId : '')
  agg.last = Math.max(agg.last, t)

  const cost = costOf(
    {
      input_tokens: input,
      output_tokens: output,
      cache_read_input_tokens: read,
      cache_creation_input_tokens: written,
      write5m,
      write1h,
      speed: usage.speed,
    },
    model,
    '5m',
    // Priced at the rates in force when the request was made: a later price change leaves it as it was.
    t,
  )

  let mi = agg.models.indexOf(model)
  if (mi < 0) mi = agg.models.push(model) - 1
  const hour = Math.floor(t / HOUR)
  const key = `${hour}:${mi}`
  let row = w.byKey.get(key)
  if (!row) {
    row = [hour, mi, 0, 0, 0, 0, 0, 0, 0]
    w.byKey.set(key, row)
  }
  const step = Math.floor(t / FINE)
  const fineKey = `${step}:${mi}`
  let fine = w.fine.get(fineKey)
  if (!fine) {
    fine = [step, mi, 0, 0, 0, 0, 0, 0, 0]
    w.fine.set(fineKey, fine)
  }
  for (const into of [row, fine]) {
    into[2] = (into[2] ?? 0) + 1
    into[3] = (into[3] ?? 0) + input
    into[4] = (into[4] ?? 0) + output
    into[5] = (into[5] ?? 0) + read
    into[6] = (into[6] ?? 0) + write5m
    into[7] = (into[7] ?? 0) + write1h
    into[8] = (into[8] ?? 0) + Math.round(cost * 1e6)
  }
  if (id) {
    w.counted.set(id, { rows: [row, fine], output, micros: Math.round(cost * 1e6), key: [hour, mi, step] })
    w.lastId = id
  }
}

/** Drops the five-minute rows no limit window reaches back to any more. */
function recentFine(fine                     , latest        )             {
  const from = Math.floor((latest - FINE_DAYS * DAY) / FINE)

  return fine.filter(r => (r[0] ?? 0) >= from)
}

function finish(w      , size        , mtimeMs        , at                    , end         , head         )          {
  const last = w.lastId ? w.counted.get(w.lastId) : undefined

  return {
    ...w.agg,
    size,
    mtimeMs,
    at,
    end,
    head,
    rows: [...w.byKey.values()],
    fine: recentFine([...w.fine.values()], w.agg.last),
    ids: [...w.seen].slice(-KEEP_IDS),
    ...(last ? { tail: [w.lastId, ...last.key, last.output, last.micros]                                                     } : {}),
  }
}

/** A file counted up to byte `at` whose rows are kept elsewhere: read on from there. */
export function countedTo(at        )          {
  return { size: at, mtimeMs: 0, sessionId: '', cwd: '', last: 0, models: [], rows: [], at }
}

async function endOf(read        , at        )                  {
  return at > 0 ? hash(await read(Math.max(0, at - PROBE), Math.min(PROBE, at))) : ''
}

/** The file's first bytes and those halfway to `at`: what a rewrite at the same length changes even when it ends alike. */
async function headOf(read        , at        )                  {
  if (at <= 0) return ''
  const first = await read(0, Math.min(PROBE, at))
  const half = Math.floor(at / 2)
  const middle = half >= PROBE ? await read(half, Math.min(PROBE, at - half)) : ''

  return hash(`${first}\u0000${middle}`)
}

/** Whether the part of the file read so far still reads as it did then. */
async function isUntouched(read        , was         , at        )                   {
  if (was.end !== undefined && (await endOf(read, at)) !== was.end) return false

  return was.head === undefined || (await headOf(read, at)) === was.head
}

/** Folds a whole transcript held as text. */
export function parseTranscript(text        , size        , mtimeMs        )          {
  const w = begin()
  for (const raw of text.split('\n')) foldLine(w, raw)

  return finish(w, size, mtimeMs, undefined)
}

/**
 * Reads a transcript of any size piece by piece. With `was`, the file's last
 * reading, only what was appended since is read and added to it.
 */
export async function readTranscript(read        , size        , mtimeMs        , was          )                   {
  let from = was?.at !== undefined && was.at <= size ? was.at : undefined
  // The same length at the same time: the file was not touched, and nothing is read.
  if (was && from === size && was.mtimeMs === mtimeMs) return { ...was, size, mtimeMs }
  // A file cut back and written anew no longer begins or ends the old part the same way: read it whole.
  // That holds at the same length too, where only the file's time says it was touched.
  if (was && from !== undefined && !(await isUntouched(read, was, from))) from = undefined
  // A reading from before five-minute rows were kept is read whole once it changes, so they are complete.
  if (was && from !== undefined && from < size && was.fine === undefined && was.rows.length > 0) from = undefined
  // Touched, but nothing was appended and what was read still reads the same: there is nothing to add.
  if (was && from === size) return { ...was, size, mtimeMs }
  const w = begin(from === undefined ? undefined : was)
  let offset = from ?? 0
  let carry = ''
  while (offset < size) {
    const length = Math.min(CHUNK, size - offset)
    const text = await read(offset, length)
    if (text === '') break
    offset += length
    const lines = (carry + text).split('\n')
    carry = lines.pop() ?? ''
    for (const raw of lines) foldLine(w, raw)
  }
  // An unfinished last line is read again next time, from its first byte. A piece
  // that cut a character there leaves that byte count unknown: start over then.
  const at = carry.includes('\uFFFD') ? undefined : Math.max(0, offset - new TextEncoder().encode(carry).length)

  return finish(
    w,
    size,
    mtimeMs,
    at,
    at === undefined ? undefined : await endOf(read, at),
    at === undefined ? undefined : await headOf(read, at),
  )
}

/** The cache lifetime a transcript's latest write used, if it made one. */
export function latestTtl(agg      )                          {
  let at = -1
  let out                         
  for (const r of agg.rows) {
    const w5 = r[6] ?? 0
    const w1 = r[7] ?? 0
    if (w5 + w1 === 0 || (r[0] ?? 0) < at) continue
    at = r[0] ?? 0
    out = w1 > 0 ? '1h' : '5m'
  }

  return out
}

// ------------------------------------------------------------ the cache of all files

/** `keepsAll` leaves entries without the shape of a reading in, for the import, which counts and names them. */
export function asCache(stored         , keepsAll = false)            {
  const c = stored                                                                               
  // A cache of version 1 holds the same files, read whole: each is read again when it changes.
  if ((c?.v !== 1 && c?.v !== 2) || !c.files || typeof c.files !== 'object') return { v: 2, files: {}, gone: {} }
  const gone = typeof c.gone === 'object' && c.gone !== null && !Array.isArray(c.gone) ? (c.gone                          ) : {}

  const files = Object.fromEntries(
    Object.entries(c.files).flatMap(([path, agg]) => {
      // One damaged entry must not stop every scan: it is left out, and its transcript is read again.
      if (!Array.isArray(agg?.models) || !Array.isArray(agg.rows)) return keepsAll ? [[path, agg]] : []
      if (!agg.models.some(m => typeof m === 'string' && wasMispriced(m)) || !agg.rows.every(Array.isArray)) return [[path, agg]]

      return [[path, { ...agg, rows: rightRows(agg.models, agg.rows), ...(agg.fine ? { fine: rightRows(agg.models, agg.fine, FINE) } : {}) }]]
    }),
  )

  return { v: 2, files, gone }
}

/** How many bytes of this transcript an archive already holds, where it was folded to save room. */
export function countedUpTo(cache           , path        )                     {
  return cache.gone?.[hash(path)]
}

/** Folds files into the archive of their working folder, one archive per folder. */
function archiver(cache           ) {
  const open = new Map                                                                              ()

  return (agg         , path        )       => {
    // An archive without a folder (the one-archive last resort) has none: its own key is no folder.
    const cwd = agg.cwd || (isArchive(path) ? '' : dirname(path))
    const key = isArchive(path) ? path : ARCHIVE + cwd
    let into = open.get(key)
    if (!into) {
      const held = cache.files[key] ?? { size: 0, mtimeMs: 0, sessionId: '', cwd, last: 0, models: [], rows: [] }
      cache.files[key] = held
      held.fine = held.fine ?? []
      // Both share the archive's list of models, so a row of either names its model the same way.
      into = { rows: merger(held), fine: merger({ models: held.models, rows: held.fine }) }
      open.set(key, into)
    }
    into.rows.add(agg)
    // A file with no five-minute rows lends its hours, each at its middle: the best that is known of it.
    into.fine.add({
      models: agg.models,
      rows: recentFine(agg.fine ?? agg.rows.map(r => [Math.floor(((r[0] ?? 0) * HOUR + HOUR / 2) / FINE), ...r.slice(1)]), agg.last),
    })
    const held = cache.files[key]
    if (held) held.last = Math.max(held.last, agg.last)
  }
}

/** How many transcripts that left the disk are remembered, in case they come back. */
const KEEP_AWAY = 500

/**
 * Carries over what `old` knew and `next` (the files read from disk now) lacks.
 * Claude Code deletes old transcripts: a file that is gone has its usage folded
 * into its folder's archive, so history outlives the files. Where part of the
 * folder could not be listed, a missing file is kept as it was instead.
 * `onDisk` names every transcript found, read or not.
 */
export function carryOver(old           , next           , isWalkWhole         , onDisk                     )       {
  const archive = archiver(next)
  const left                         = {}
  // Archives first, so a file archived below adds to what its folder already holds.
  for (const [path, agg] of Object.entries(old.files)) {
    if (isArchive(path)) archive(agg, path)
  }
  for (const [path, agg] of Object.entries(old.files)) {
    if (isArchive(path) || path in next.files) continue
    if (isWalkWhole) {
      archive(agg, path)
      // Should the file come back (a folder moved away and restored), its archived part is not counted again.
      left[hash(path)] = agg.at ?? agg.size
    } else next.files[path] = agg
  }
  // A file folded to save room is remembered while it stays on disk and has not been read again; one
  // that is gone from the disk only among the latest of those, so the list cannot grow without end.
  const here = new Set([...onDisk].map(hash))
  const read = new Set(Object.keys(next.files).map(hash))
  const gone                         = {}
  const away                     = []
  for (const [key, at] of Object.entries(old.gone ?? {})) {
    if (read.has(key)) continue
    if (!isWalkWhole || here.has(key)) gone[key] = at
    else away.push([key, at])
  }
  next.gone = { ...gone, ...Object.fromEntries([...away, ...Object.entries(left)].slice(-KEEP_AWAY)) }
}

/**
 * Makes the cache fit the store without losing a request. A settled file first
 * drops what only a growing one needs; then the oldest settled files are folded
 * into their folders' archives (their usage stays, their own rows go); then old
 * hours are rolled up into days and months, sooner and sooner; and at the very
 * last every archive becomes one. Counts and costs are the same before and after.
 */
export function fitCache(cache           , now        , limit = STORE_LIMIT)            {
  const settledBefore = now - 2 * DAY
  // Only a file still being written can have a response split across two reads.
  for (const agg of Object.values(cache.files)) {
    if (agg.ids && agg.mtimeMs < settledBefore) delete agg.ids
    if (agg.tail && agg.mtimeMs < settledBefore) delete agg.tail
    if (agg.fine) agg.fine = recentFine(agg.fine, now)
  }
  const sizeOf = (value         ) => JSON.stringify(value).length
  let total = sizeOf(cache)
  if (total > limit) {
    const archive = archiver(cache)
    const gone = cache.gone ?? {}
    cache.gone = gone
    const oldestFirst = Object.entries(cache.files)
      .filter(([path, agg]) => !isArchive(path) && agg.mtimeMs < settledBefore)
      .sort(([, a], [, b]) => a.mtimeMs - b.mtimeMs)
    for (const [path, agg] of oldestFirst) {
      // Down to four fifths, so the next scans have room before this runs again.
      if (total <= limit * 0.8) break
      total -= sizeOf(agg) + path.length
      archive(agg, path)
      gone[hash(path)] = agg.at ?? agg.size
      delete cache.files[path]
    }
  }
  // What was folded brought its five-minute rows along: only the last days of them are kept.
  for (const agg of Object.values(cache.files)) {
    if (agg.fine) agg.fine = recentFine(agg.fine, now)
  }
  for (const [dayAfter, monthAfter] of ROLLUPS) {
    if (sizeOf(cache) <= limit) break
    for (const agg of Object.values(cache.files)) {
      const rolled = coarsen(agg, now, dayAfter, monthAfter)
      agg.models = rolled.models
      agg.rows = rolled.rows
    }
  }
  if (sizeOf(cache) > limit) {
    // More folders than the store holds a row for: one archive for all of them.
    const all = merger()
    const fine = merger({ models: all.rows.models, rows: [] })
    let last = 0
    for (const [path, agg] of Object.entries(cache.files)) {
      if (!isArchive(path)) continue
      all.add(agg)
      fine.add({ models: agg.models, rows: agg.fine ?? [] })
      last = Math.max(last, agg.last)
      delete cache.files[path]
    }
    cache.files[ARCHIVE] = { size: 0, mtimeMs: 0, sessionId: '', cwd: '', last, ...all.rows, fine: fine.rows.rows }
  }

  return cache
}

// ------------------------------------------------------------ the views

export const emptyBucket = ()         => ({
  req: 0,
  input: 0,
  output: 0,
  cacheRead: 0,
  write5m: 0,
  write1h: 0,
  usd: 0,
  saved: 0,
})

export function addRow(b        , r          , rates       )       {
  b.req += r[2] ?? 0
  b.input += r[3] ?? 0
  b.output += r[4] ?? 0
  b.cacheRead += r[5] ?? 0
  b.write5m += r[6] ?? 0
  b.write1h += r[7] ?? 0
  b.usd += (r[8] ?? 0) / 1e6
  b.saved += ((r[5] ?? 0) * (rates.input - rates.read)) / 1e6
  const premium = ((r[6] ?? 0) * (rates.write5m - rates.input) + (r[7] ?? 0) * (rates.write1h - rates.input)) / 1e6
  if (premium !== 0) b.premium = (b.premium ?? 0) + premium
}

export function addBucket(into        , b        )       {
  into.req += b.req
  into.input += b.input
  into.output += b.output
  into.cacheRead += b.cacheRead
  into.write5m += b.write5m
  into.write1h += b.write1h
  into.usd += b.usd
  into.saved += b.saved
  if (b.premium) into.premium = (into.premium ?? 0) + b.premium
}

                                                                    

/** When each rate-limit window began: from its reset time where the API gave one, else rolling. */
export function windowStarts(windows         , now        )                         {
  const starts                         = {}
  for (const w of windows) {
    const length = windowMs(w.kind)
    if (length === undefined) continue
    const resets = w.resetsAt ? Date.parse(w.resetsAt) : NaN
    starts[w.kind] = Number.isFinite(resets) ? resets - length : now - length
  }

  return starts
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/**
 * A working folder as one spelling: forward slashes, no trailing slash, and
 * lower case where the path is a Windows one (a drive letter or a share),
 * since `C:\\Work\\App` and `c:/work/app` are one folder there.
 */
export function folderIdentity(cwd        )         {
  const path = cwd.replace(/\\/g, '/').replace(/\/+$/, '')

  return /^([A-Za-z]:|\/\/)/.test(path) ? path.toLowerCase() : path
}

/**
 * How the projects of a cache are told apart and named, for every view alike.
 * Two folders named alike (`api/backend`, `shop/backend`) are two projects:
 * the whole path tells them apart, and the parent's name is added to the label.
 */
export function projectNames(cache           )                                                                                                 {
  const placeOf = (path        , agg         ) => (agg.cwd || (isArchive(path) ? '' : path.replace(/\/[^/]*$/, ''))).replace(/\\/g, '/').replace(/\/+$/, '')
  const folderOf = (path        , agg         ) => folderIdentity(placeOf(path, agg))
  const named = new Map                     ()
  // The folder as it was first written, for its name: the identity is lower-cased where the disk does not tell cases apart.
  const written = new Map                ()
  for (const [path, agg] of Object.entries(cache.files)) {
    const folder = folderOf(path, agg)
    const name = basename(folder)
    named.set(name, (named.get(name) ?? new Set()).add(folder))
    if (!written.has(folder)) written.set(folder, placeOf(path, agg))
  }
  const projectLabel = (folder        ) => {
    const shown = written.get(folder) ?? folder
    const name = basename(shown) || 'unknown folder'
    if ((named.get(basename(folder))?.size ?? 0) < 2) return name
    const parent = basename(dirname(shown))

    return parent ? `${name} (${parent})` : name
  }

  return { folderOf, projectLabel }
}

/** The legacy layer's own archives: usage imported from Usage Pilot, kept apart from what this plugin read itself. */
export const LEGACY = '@archive:@legacy:'

/**
 * The scan cache with the imported archives beside it: what the views and the
 * device file are built from. The cache itself is never changed by an import,
 * so undoing one is dropping the layer.
 */
export function withLegacy(cache           , legacy                                                                    )            {
  if (!legacy || Object.keys(legacy).length === 0) return cache
  const files                          = { ...cache.files }
  for (const [key, held] of Object.entries(legacy)) {
    files[LEGACY + key] = {
      size: 0,
      mtimeMs: 0,
      sessionId: '',
      cwd: held.cwd ?? '',
      last: held.last ?? 0,
      models: held.models,
      rows: held.rows,
    }
  }

  return { ...cache, files }
}

/** Folds the per-file rows into the views the stats pane draws. */
export function summarize(cache           , now        , windows         , read        , period                                 )          {
  const periodBucket = emptyBucket()
  const periodFrom = period ? Math.floor(period.start / HOUR) : Infinity
  const split = { month: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, total: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 } }
  /** Where a row's cost went, by price class: its counted cost, shared out by what each class comes to at the model's rates. */
  const shareOut = (into                    , r          , rate       ) => {
    const parts = [(r[3] ?? 0) * rate.input, (r[4] ?? 0) * rate.output, (r[5] ?? 0) * rate.read, (r[6] ?? 0) * rate.write5m + (r[7] ?? 0) * rate.write1h]
    const sum = parts.reduce((a, b) => a + b, 0)
    if (sum <= 0) return
    const usd = (r[8] ?? 0) / 1e6
    into.input += (usd * (parts[0] ?? 0)) / sum
    into.output += (usd * (parts[1] ?? 0)) / sum
    into.cacheRead += (usd * (parts[2] ?? 0)) / sum
    into.cacheWrite += (usd * (parts[3] ?? 0)) / sum
  }
  const row = (key        , label        )             => ({ ...emptyBucket(), key, label })
  const days = new Map                    ()
  const weeks = new Map                    ()
  const months = new Map                    ()
  const models = new Map                    ()
  const projects = new Map                    ()
  const monthProjects = new Map                    ()
  const sessions = new Map                    ()
  const hours = new Map                    ()
  const weekdays = WEEKDAYS.map((label, i) => row(String(i), label))
  const dayHours = Array.from({ length: 24 }, (_, h) => row(String(h), `${h}h`))
  const total = emptyBucket()
  const today = emptyBucket()
  const week = emptyBucket()
  const lastWeek = emptyBucket()
  const month = emptyBucket()
  const todayKey = dayKey(now)
  const thisWeek = weekKey(now)
  const weekBefore = weekKey(Date.parse(thisWeek + 'T12:00:00') - 7 * DAY)
  const thisMonth = monthKey(now)
  const recent = now - 30 * DAY
  let w5 = 0
  let w1 = 0

  const starts = windowStarts(windows, now)
  const windowBuckets                         = {}
  for (const kind of Object.keys(starts)) windowBuckets[kind] = emptyBucket()

  // Seed the last 14 days, 8 weeks and 6 months so empty ones still show.
  for (let i = 0; i < 14; i++) {
    const t = daysBefore(now, i)
    days.set(dayKey(t), row(dayKey(t), dayLabel(t)))
  }
  for (let i = 0; i < 8; i++) {
    const k = weekKey(Date.parse(thisWeek + 'T12:00:00') - i * 7 * DAY)
    weeks.set(k, row(k, `Week of ${dayLabel(Date.parse(k + 'T12:00:00'))}`))
  }
  for (let i = 0; i < 6; i++) {
    const d = new Date(now)
    const t = new Date(d.getFullYear(), d.getMonth() - i, 15).getTime()
    months.set(monthKey(t), row(monthKey(t), monthLabel(t)))
  }
  for (let i = 0; i < 24; i++) {
    const h = Math.floor(now / HOUR) - i
    hours.set(String(h), row(String(h), String(new Date(h * HOUR).getHours())))
  }

  // The cache lifetime the main chat uses now: its latest hour with a cache write.
  // Subagents write 5m caches even on a 1h plan, so they are left out.
  let ttlAt = -1
  let ttlRecent                         
  for (const [path, agg] of Object.entries(cache.files)) {
    if (/[\/]subagents[\/]/.test(path) || isArchive(path)) continue
    for (const r of agg.rows) {
      const w5r = r[6] ?? 0
      const w1r = r[7] ?? 0
      if (w5r + w1r === 0 || (r[0] ?? 0) < ttlAt) continue
      ttlAt = r[0] ?? 0
      ttlRecent = w1r > 0 ? '1h' : '5m'
    }
  }

  const { folderOf, projectLabel } = projectNames(cache)

  for (const [path, agg] of Object.entries(cache.files)) {
    const folder = folderOf(path, agg)
    const project = projectLabel(folder)
    // The key is the folder's identity, hashed: the path itself stays out of what the views carry.
    const projectKey = `p-${hash(folder)}`
    const rates = agg.models.map(m => ratesFor(m).rates)
    const fallback = ratesFor('').rates
    for (const r of agg.rows) {
      const hour = r[0] ?? 0
      const t = hour * HOUR + HOUR / 2
      const model = agg.models[r[1] ?? 0] ?? 'unknown'
      const rate = rates[r[1] ?? 0] ?? fallback
      const add = (b                    ) => {
        if (b) addRow(b, r, rate)
      }
      add(total)
      const dk = dayKey(t)
      const wk = weekKey(t)
      add(days.get(dk))
      add(weeks.get(wk))
      add(months.get(monthKey(t)))
      add(hours.get(String(hour)))
      if (dk === todayKey) add(today)
      // A row dated ahead of now (another device's clock ran fast) is in the total and in no recent stretch.
      const isAhead = t > now + DAY
      if (wk === thisWeek && !isAhead) add(week)
      if (wk === weekBefore) add(lastWeek)
      if (monthKey(t) === thisMonth && !isAhead) {
        add(month)
        shareOut(split.month, r, rate)
      }
      shareOut(split.total, r, rate)
      if (hour >= periodFrom) add(periodBucket)
      // A window starts at a minute, not on the hour. Where the five-minute rows are kept they
      // are summed below; else an hour counts when its middle lies in the window, not whenever
      // it touches it, so the hour the window starts in is not counted whole every time.
      if (!agg.fine) {
        for (const [kind, start] of Object.entries(starts)) {
          if (t >= start && !isAhead && windowHolds(kind, model)) add(windowBuckets[kind])
        }
      }
      if (monthKey(t) === thisMonth) {
        const mp = monthProjects.get(projectKey) ?? row(projectKey, project)
        add(mp)
        monthProjects.set(projectKey, mp)
      }
      if (t < recent) continue
      const at = new Date(t)
      add(weekdays[(at.getDay() + 6) % 7])
      add(dayHours[at.getHours()])
      const label = modelLabel(model)
      const m = models.get(label) ?? row(label, label)
      add(m)
      models.set(label, m)
      const p = projects.get(projectKey) ?? row(projectKey, project)
      add(p)
      projects.set(projectKey, p)
      if (isArchive(path)) continue
      const sk = agg.sessionId || path
      const s = sessions.get(sk) ?? { ...row(sk, `${project} · ${sk.slice(0, 8)}`), last: agg.last }
      add(s)
      // A chat's files (its own and its subagents') share the row: the latest of them is when it was last active.
      s.last = Math.max(s.last ?? 0, agg.last)
      sessions.set(sk, s)
      if (t > now - 7 * DAY) {
        w5 += r[6] ?? 0
        w1 += r[7] ?? 0
      }
    }
    // A window is the half-open stretch from its start to now: a step counts from the one the start falls in.
    for (const r of agg.fine ?? []) {
      const step = r[0] ?? 0
      const rate = rates[r[1] ?? 0] ?? fallback
      for (const [kind, start] of Object.entries(starts)) {
        const bucket = windowBuckets[kind]
        if (bucket && (step + 1) * FINE > start && step * FINE <= now + DAY && windowHolds(kind, agg.models[r[1] ?? 0] ?? 'unknown')) addRow(bucket, r, rate)
      }
    }
  }

  const byKeyDesc = (a            , b            ) => (a.key < b.key ? 1 : -1)
  const byUsd = (a            , b            ) => b.usd - a.usd

  return {
    scannedAt: now,
    files: Object.keys(cache.files).filter(path => !isArchive(path)).length,
    readFiles: read,
    days: [...days.values()].sort(byKeyDesc),
    weeks: [...weeks.values()].sort(byKeyDesc),
    months: [...months.values()].sort(byKeyDesc),
    models: [...models.values()].sort(byUsd),
    projects: [...projects.values()].sort(byUsd).slice(0, 12),
    sessions: [...sessions.values()].sort(byUsd).slice(0, 12),
    hours: [...hours.values()].sort((a, b) => Number(a.key) - Number(b.key)),
    weekdays,
    dayHours,
    today,
    week,
    lastWeek,
    month,
    total,
    windows: windowBuckets,
    monthProjects: [...monthProjects.values()].sort((a, b) => b.usd - a.usd).slice(0, 30),
    split,
    ...(period ? { period: { start: period.start, end: period.end, usd: periodBucket.usd, req: periodBucket.req } } : {}),
    ttl1hShare: w5 + w1 > 0 ? w1 / (w5 + w1) : 0,
    ttlRecent,
  }
}
