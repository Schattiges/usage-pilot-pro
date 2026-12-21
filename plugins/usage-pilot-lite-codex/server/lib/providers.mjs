// Made by scripts/make-plugins.mjs from hooks/providers.ts: change it there.
// Numeric usage from local provider records. Chat content is never retained.

import { dayKey, dur, hash, tok, usd } from './fmt.mjs'
                                      

const HOUR = 3_600_000
const DAY = 24 * HOUR

/** Rows are [hour, model, requests, input, output, cached, cacheWrite, reasoning, toolInput?]. */
                          
              
                                                     
            
                                                                     
               
                  
                  
                                                             
                        
                  
                    
                                         
                       
                
 

                                                                               
                                                                                              

                                                                      

export function asForeign(held         )               {
  const c = held                                     
  if (c?.v !== 1 || typeof c.files !== 'object' || c.files === null) return { v: 1, files: {} }
  const files                             = {}
  for (const [key, a] of Object.entries(c.files)) {
    if (!a || !Array.isArray(a.rows) || !Array.isArray(a.models) || !Number.isFinite(a.size) || !Number.isFinite(a.at)) continue
    files[key] = { ...a, rows: a.rows.filter(r => Array.isArray(r) && r.length >= 8 && r.every(n => typeof n === 'number' && Number.isFinite(n))), ids: Array.isArray(a.ids) ? a.ids.slice(-200) : [] }
  }

  return { v: 1, files }
}

const num = (x         )         => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : 0)
const record = (x         )                                      =>
  x && typeof x === 'object' && !Array.isArray(x) ? x                            : undefined
const modelOf = (x         )         => typeof x === 'string' && /^[a-zA-Z0-9_][a-zA-Z0-9_.:/-]{0,79}$/.test(x) ? x : 'unknown'
const empty = ()             => ({ size: 0, at: 0, ids: [], models: [], rows: [] })

function addRows(agg            ) {
  const index = new Map(agg.rows.map(r => [`${r[0]}:${r[1]}`, r]))

  return (at        , model        , input        , output        , cached        , written        , reasoning        , tool = 0)       => {
    let m = agg.models.indexOf(model)
    if (m < 0) m = agg.models.push(model) - 1
    const hour = Math.floor(at / HOUR)
    const key = `${hour}:${m}`
    let row = index.get(key)
    if (!row) {
      row = [hour, m, 0, 0, 0, 0, 0, 0]
      index.set(key, row)
      agg.rows.push(row)
    }
    row[2] = (row[2] ?? 0) + 1
    row[3] = (row[3] ?? 0) + input
    row[4] = (row[4] ?? 0) + output
    row[5] = (row[5] ?? 0) + cached
    row[6] = (row[6] ?? 0) + written
    row[7] = (row[7] ?? 0) + reasoning
    if (tool) row[8] = (row[8] ?? 0) + tool
  }
}

const codexCounts = (u                         )           =>
  [num(u.input_tokens), num(u.output_tokens), num(u.cached_input_tokens), num(u.cache_write_input_tokens), num(u.reasoning_output_tokens)]

const windowOf = (x         )                            => {
  const w = x                                                                                    
  if (typeof w !== 'object' || w === null || typeof w.used_percent !== 'number' || !Number.isFinite(w.used_percent)) return undefined

  // The reset is given in seconds since the epoch.
  return { used: Math.max(0, Math.min(100, w.used_percent)), minutes: num(w.window_minutes), resetsAt: num(w.resets_at) * 1000 }
}

/**
 * Adds the whole lines of `text` to what a Codex log came to. A line counts
 * when it is a `token_usage_record`: its model and six token counts are kept,
 * by the hour. `input_tokens` holds the cached ones too, and `output_tokens`
 * the reasoning ones, so each is split and none is counted twice.
 */
export function parseCodex(text        , was             )                                     {
  const agg             = was ? { ...was, ids: [...was.ids], models: [...was.models], rows: was.rows.map(r => [...r]) } : empty()
  const seen = new Set(agg.ids)
  let addRow = addRows(agg)
  const addUsage = (at        , model        , counts          ) => {
    const [input = 0, output = 0, read = 0, write = 0, thought = 0] = counts
    const cached = Math.min(input, read)
    const written = Math.min(input - cached, write)
    const reasoning = Math.min(output, thought)
    addRow(at, model, input - cached - written, output - reasoning, cached, written, reasoning)
  }
  const end = text.lastIndexOf('\n')
  if (end < 0) return { agg, taken: 0 }
  for (const line of text.slice(0, end).split('\n')) {
    // Most lines are messages and tool output, and long: they are passed over without being parsed.
    const isUsage = line.includes('"token_usage_record"')
    if (!isUsage && !line.includes('"token_count"') && !line.includes('"turn_context"')) continue
    let o                                                                            
    try {
      o = JSON.parse(line)            
    } catch {
      continue
    }
    const at = typeof o?.timestamp === 'string' ? Date.parse(o.timestamp) : NaN
    const p = record(o?.payload)
    if (!Number.isFinite(at) || !p) continue
    if (o.type === 'turn_context') {
      agg.model = modelOf(p.model)
      continue
    }
    if (o.type === 'event_msg' && p.type === 'token_count') {
      const limits = p.rate_limits                                                     
      if (typeof limits === 'object' && limits !== null && (!agg.limits || at >= agg.limits.at)) {
        const primary = windowOf(limits.primary)
        const secondary = windowOf(limits.secondary)
        if (primary || secondary) agg.limits = { at, ...(primary ? { primary } : {}), ...(secondary ? { secondary } : {}) }
      }
      // Older logs contain only snapshots. Count a new increment if the
      // cumulative counters confirm it, excluding repeats and context estimates.
      const info = record(p.info)
      const total = record(info?.total_token_usage)
      const usage = record(info?.last_token_usage)
      if (agg.codexFormat !== 'responses' && total && usage) {
        const counts = codexCounts(usage)
        const cumulative = codexCounts(total)
        if (counts.some(n => n > 0) && cumulative.every((n, i) => n - (agg.codexTotal?.[i] ?? 0) === counts[i])) {
          addUsage(at, agg.model ?? 'unknown', counts)
          agg.codexFormat = 'snapshots'
        }
        agg.codexTotal = cumulative
      }
      continue
    }
    if (o.type !== 'token_usage_record') continue
    const id = typeof p.response_id === 'string' ? p.response_id : ''
    if (id && seen.has(id)) continue
    const u = record(p.usage)
    if (!u || typeof u.input_tokens !== 'number' || typeof u.output_tokens !== 'number') continue
    if (agg.codexFormat !== 'responses') {
      // New logs still contain snapshots for the same usage. Prefer the
      // explicit responses for this file so the same consumption counts once.
      agg.rows = []
      agg.models = []
      agg.codexFormat = 'responses'
      delete agg.codexTotal
      addRow = addRows(agg)
    }
    if (id) {
      seen.add(id)
      agg.ids.push(id)
    }
    addUsage(at, modelOf(p.model ?? agg.model), codexCounts(u))
  }
  agg.ids = agg.ids.slice(-200)

  return { agg, taken: end + 1 }
}

/** Gemini CLI stores message snapshots in .json or append-only records in .jsonl. */
export function parseGemini(text        , isJsonl         )                         {
  const agg = empty()
  const addRow = addRows(agg)
  const seen = new Set        ()
  const count = (value         ) => {
    const message = record(value)
    if (message?.type !== 'gemini' || typeof message.timestamp !== 'string' || typeof message.id !== 'string' || seen.has(message.id)) return
    const at = Date.parse(message.timestamp)
    const tokens = record(message.tokens)
    if (!Number.isFinite(at) || !tokens || typeof tokens.input !== 'number' || typeof tokens.output !== 'number') return
    const input = num(tokens.input)
    const cached = Math.min(input, num(tokens.cached))
    seen.add(message.id)
    // Gemini reports candidate and thought tokens separately. Tool prompt
    // tokens are a separate usage field as well.
    addRow(at, modelOf(message.model), input - cached, num(tokens.output), cached, 0, num(tokens.thoughts), num(tokens.tool))
  }
  try {
    const clean = text.replace(/^\uFEFF/, '')
    if (!isJsonl) {
      const messages = record(JSON.parse(clean))?.messages
      if (!Array.isArray(messages)) return undefined
      for (const message of messages) count(message)
    } else {
      const end = clean.lastIndexOf('\n')
      if (end < 0) return undefined
      for (const line of clean.slice(0, end).split('\n')) {
        if (!line.includes('"gemini"') && !line.includes('"$set"')) continue
        let body         
        try {
          body = JSON.parse(line)
        } catch {
          // A line cut off by a crash costs its own request, not the session's.
          continue
        }
        count(body)
        const messages = record(record(body)?.$set)?.messages
        if (Array.isArray(messages)) for (const message of messages) count(message)
      }
    }
  } catch {
    return undefined
  }

  return agg
}

// ------------------------------------------------------------ shared with the other devices

/** What a device tells the others of one provider's usage here: the hour rows of its logs added up, and the limits last seen. No file, no path. */
                                                                                                    

const SHARED_DAYS = 31
const SHARED_ROWS = 1_500

/** Adds up every log of a provider into one list of hour rows for the last 31 days, newest kept where there are too many. */
export function shareOf(cache              , now        )                          {
  const out              = { at: now, models: [], rows: [] }
  const index = new Map                  ()
  const from = Math.floor((now - SHARED_DAYS * DAY) / HOUR)
  for (const a of Object.values(cache.files)) {
    if (a.limits && (!out.limits || a.limits.at > out.limits.at)) out.limits = a.limits
    for (const r of a.rows) {
      const hour = r[0] ?? 0
      if (hour < from || hour > Math.floor(now / HOUR)) continue
      const model = a.models[r[1] ?? 0] ?? 'unknown'
      let m = out.models.indexOf(model)
      if (m < 0) m = out.models.push(model) - 1
      const key = `${hour}:${m}`
      let row = index.get(key)
      if (!row) {
        row = [hour, m, 0, 0, 0, 0, 0, 0, 0]
        index.set(key, row)
        out.rows.push(row)
      }
      for (let i = 2; i < 9; i++) row[i] = (row[i] ?? 0) + (r[i] ?? 0)
    }
  }
  if (out.rows.length === 0 && !out.limits) return undefined
  out.rows = out.rows.sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0)).slice(-SHARED_ROWS)

  return out
}

const sharedWindow = (x         )                            => {
  const w = record(x)
  if (!w || typeof w.used !== 'number' || !Number.isFinite(w.used)) return undefined

  return { used: Math.max(0, Math.min(100, w.used)), minutes: Math.min(num(w.minutes), 525_600), resetsAt: num(w.resetsAt) }
}

/** Another device's file is read as untrusted: numbers that are numbers, model names of the plain kind, and no more rows than a device sends. */
export function asShared(x         )                          {
  const u = record(x)
  if (!u || !Array.isArray(u.models) || !Array.isArray(u.rows)) return undefined
  const models = u.models.slice(0, 60).map(modelOf)
  const rows = (u.rows             )
    .filter((r)                => Array.isArray(r) && r.length >= 8 && r.length <= 9 && r.every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0) && (r[1] ?? 0) < models.length && Number.isInteger(r[1]))
    .slice(-SHARED_ROWS)
  const l = record(u.limits)
  const primary = sharedWindow(l?.primary)
  const secondary = sharedWindow(l?.secondary)
  const limits = l && (primary || secondary) ? { at: num(l.at), ...(primary ? { primary } : {}), ...(secondary ? { secondary } : {}) } : undefined
  if (rows.length === 0 && !limits) return undefined

  return { at: num(u.at), models, rows, ...(limits ? { limits } : {}) }
}

/** This device's logs with what the other devices shared, each device as one more log: the report sums them alike. */
export function withShared(cache              , others                        )               {
  const files                             = { ...cache.files }
  for (const [i, u] of others.entries()) files[`device:${i}`] = { size: 0, at: 0, ids: [], models: u.models, rows: u.rows, ...(u.limits ? { limits: u.limits } : {}) }

  return { v: 1, files }
}

/** Which chat export a file is: ChatGPT's, claude.ai's, or Google Takeout's Gemini activity. */
                                                        
/** `chars` is the length of the visible text, kept as a number only; the text itself is never kept. */
                                                                                        

const textLength = (x         )         => {
  if (typeof x === 'string') return x.length
  if (Array.isArray(x)) return x.reduce((sum        , part) => sum + textLength(typeof part === 'string' ? part : record(part)?.text), 0)

  return 0
}

/** Count visible assistant messages on the branch selected when ChatGPT exported the conversation. */
export function chatGptReplies(text        , replies                        )          {
  let conversations         
  try {
    conversations = JSON.parse(text.replace(/^﻿/, ''))
  } catch {
    return false
  }

  return chatGptIn(conversations, replies)
}

function chatGptIn(conversations         , replies                        )          {
  if (!Array.isArray(conversations)) return false
  let isRecognized = conversations.length === 0
  for (const value of conversations) {
    const conversation = record(value)
    const mapping = record(conversation?.mapping)
    let id = conversation?.current_node
    if (!mapping || typeof id !== 'string') continue
    isRecognized = true
    const trail = new Set        ()
    while (typeof id === 'string' && !trail.has(id) && Object.prototype.hasOwnProperty.call(mapping, id)) {
      trail.add(id)
      const node = record(mapping[id])
      const message = record(node?.message)
      const metadata = record(message?.metadata)
      if (message && record(message.author)?.role === 'assistant' && metadata?.is_visually_hidden_from_conversation !== true &&
        (message.recipient === 'all' || message.recipient === undefined) && typeof message.create_time === 'number' && Number.isFinite(message.create_time)) {
        const messageId = typeof message.id === 'string' ? message.id : id
        replies.set(messageId, { at: message.create_time * 1000, model: modelOf(metadata?.model_slug), chars: textLength(record(message.content)?.parts), kind: 'chatgpt' })
      }
      id = node?.parent
    }
  }

  return isRecognized
}

/** A claude.ai data export: conversations, each with `chat_messages` that name their sender and time. It names no model. */
function claudeAiIn(conversations         , replies                        )          {
  if (!Array.isArray(conversations)) return false
  let isRecognized = false
  for (const value of conversations) {
    const conversation = record(value)
    const messages = conversation?.chat_messages
    if (!Array.isArray(messages)) continue
    isRecognized = true
    for (const [i, entry] of messages.entries()) {
      const message = record(entry)
      const at = typeof message?.created_at === 'string' ? Date.parse(message.created_at) : NaN
      if (!message || message.sender !== 'assistant' || !Number.isFinite(at)) continue
      const id = typeof message.uuid === 'string' ? message.uuid : `${String(conversation?.uuid ?? '')}:${i}`
      replies.set(`claude:${id}`, { at, model: 'unknown', chars: textLength(message.text) || textLength(message.content), kind: 'claude' })
    }
  }

  return isRecognized
}

/** Google Takeout's "My Activity" for Gemini Apps, as JSON: one dated entry per prompt. No model and no tokens are in it. */
function geminiActivityIn(entries         , replies                        )          {
  if (!Array.isArray(entries)) return false
  let isRecognized = false
  for (const value of entries) {
    const entry = record(value)
    const at = typeof entry?.time === 'string' ? Date.parse(entry.time) : NaN
    const products = Array.isArray(entry?.products) ? entry.products : []
    if (!entry || !Number.isFinite(at) || ![entry.header, ...products].some(x => typeof x === 'string' && /gemini|bard/i.test(x))) continue
    isRecognized = true
    replies.set(`gemini:${at}:${textLength(entry.title)}`, { at, model: 'unknown', kind: 'gemini' })
  }

  return isRecognized
}

/** Reads one export file of any of the three kinds into `replies`, and says which it was. */
export function exportReplies(text        , replies                        )                         {
  let body         
  try {
    body = JSON.parse(text.replace(/^﻿/, ''))
  } catch {
    return undefined
  }
  if (!Array.isArray(body)) return undefined
  if (claudeAiIn(body, replies)) return 'claude'
  if (geminiActivityIn(body, replies)) return 'gemini'

  return chatGptIn(body, replies) ? 'chatgpt' : undefined
}

/** The day folders Codex files a session under, for the last `days` days: `YYYY/MM/DD`, newest first. */
export function dayFolders(now        , days        )           {
  const out           = []
  const d = new Date(now)
  for (let i = 0; i < days; i++) {
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate() - i)
    out.push(`${day.getFullYear()}/${String(day.getMonth() + 1).padStart(2, '0')}/${String(day.getDate()).padStart(2, '0')}`)
  }

  return out
}

/** Hash the path without folding case on case-sensitive file systems. */
export const fileKey = (path        )         => hash(/^[a-z]:\//i.test(path) ? path.toLowerCase() : path)

                                                                                                                                                        
const zero = ()      => ({ req: 0, input: 0, output: 0, cached: 0, written: 0, reasoning: 0, tool: 0, usd: 0, priced: 0 })

/** A custom price for a model, or nothing: this plugin holds no price table for other providers and guesses none. */
                                                                      

function add(into     , r          , rates                   )       {
  into.req += r[2] ?? 0
  into.input += r[3] ?? 0
  into.output += r[4] ?? 0
  into.cached += r[5] ?? 0
  into.written += r[6] ?? 0
  into.reasoning += r[7] ?? 0
  into.tool += r[8] ?? 0
  if (rates) {
    // Reasoning tokens are output tokens: billed at the output price.
    into.usd += (((r[3] ?? 0) + (r[8] ?? 0)) * rates.input + ((r[4] ?? 0) + (r[7] ?? 0)) * rates.output + (r[5] ?? 0) * rates.read + (r[6] ?? 0) * rates.write5m) / 1e6
    into.priced += r[2] ?? 0
  }
}

const figures = (s     )         =>
  `${s.req} request${s.req === 1 ? '' : 's'} · in ${tok(s.input)} + ${tok(s.cached)} cached${s.written ? ` + ${tok(s.written)} cache writes` : ''}${s.tool ? ` + ${tok(s.tool)} tool prompt` : ''} · out ${tok(s.output)} + ${tok(s.reasoning)} reasoning` + (s.priced > 0 ? ` · ${usd(s.usd)}${s.priced < s.req ? ' (for the priced part)' : ''}` : '')

const windowLine = (name        , w                           , now        )                     => {
  if (!w) return undefined
  const span = w.minutes >= 1_440 ? `${Math.round(w.minutes / 1_440)}-day` : w.minutes >= 60 ? `${Math.round(w.minutes / 60)}-hour` : `${w.minutes}-minute`
  // A window that has reset since the reading is not shown at its old figure.
  if (w.resetsAt && w.resetsAt <= now) return `${name} (${span}): has reset since it was last read; it stood at ${Math.round(w.used)}%`

  return `${name} (${span}): ${Math.round(w.used)}% used${w.resetsAt ? `, resets in ${dur(w.resetsAt - now)}` : ''}`
}

                                              
export const providerName = (provider               )         => provider === 'codex' ? 'Codex' : 'Gemini CLI'

export function providerLines(provider               , cache              , now        , priceOf         , note        , others                    = [], isLocal = true)           {
  const name = providerName(provider)
  const aggs = Object.values(cache.files)
  if (aggs.length === 0) return [`${name}: no usage found in its logs of the last 35 days.${note ? ` ${note}` : ''}`]
  const today = Math.floor(new Date(new Date(now).getFullYear(), new Date(now).getMonth(), new Date(now).getDate()).getTime() / HOUR)
  const week = Math.floor((now - 7 * DAY) / HOUR)
  const month = Math.floor((now - 30 * DAY) / HOUR)
  const sums = { today: zero(), week: zero(), month: zero() }
  const models = new Map             ()
  let limits                           
  let last = 0
  for (const a of aggs) {
    if (a.limits && (!limits || a.limits.at > limits.at)) limits = a.limits
    for (const r of a.rows) {
      const hour = r[0] ?? 0
      if (hour < month || hour > Math.floor(now / HOUR)) continue
      const model = a.models[r[1] ?? 0] ?? 'unknown'
      const rates = priceOf(model, hour * HOUR)
      add(sums.month, r, rates)
      if (hour >= week) add(sums.week, r, rates)
      if (hour >= today) add(sums.today, r, rates)
      const m = models.get(model) ?? zero()
      add(m, r, rates)
      models.set(model, m)
      last = Math.max(last, hour * HOUR)
    }
  }
  const lines = sums.month.req === 0
    ? [`${name}: no usage in the last 30 days.${note ? ` ${note}` : ''}`]
    : [`**${name}** (${isLocal ? `read from its own logs on this computer${others.length > 0 ? ` and shared by ${others.join(', ')}` : ''}` : `shared by ${others.join(', ')}; this computer reads no ${name} logs`}; last used ${dayKey(last)})`, `Today: ${figures(sums.today)}`, `7 days: ${figures(sums.week)}`, `30 days: ${figures(sums.month)}`]
  for (const [model, s] of [...models].sort((a, b) => b[1].req - a[1].req).slice(0, 6)) lines.push(`${model}: ${figures(s)}`)
  if (limits) {
    const age = now - limits.at
    for (const line of [windowLine('Its first limit', limits.primary, now), windowLine('Its second limit', limits.secondary, now)]) if (line) lines.push(`${line} · as ${name} last reported it, ${dur(Math.max(0, age))} ago`)
  }
  const unpriced = [...models].filter(([, s]) => s.priced === 0).map(([model]) => model)
  if (unpriced.length > 0) lines.push(`No price is set for ${unpriced.join(', ')}, so tokens are shown and no cost: this plugin holds no price table for other providers and guesses none. A price of your own goes in the setting "Custom prices" (for example ${unpriced[0] ?? 'model'}=<input>/<output>/<cached> per million tokens).`)
  if (sums.month.priced > 0) lines.push('Costs are estimates based on your custom prices.')
  if (aggs.some(a => a.codexFormat === 'snapshots')) lines.push('Some older Codex logs contain cumulative snapshots. Their request counts reflect recorded increments.')
  if (provider === 'gemini') lines.push('Gemini CLI session files provide token counts. Live account limits are unavailable here.')
  if (sums.month.req > 0) lines.push(`Reasoning tokens are reported by ${name} itself and shown apart from the other output. Counted apart from Claude: none of this is added to your Claude limits, budgets or totals.`)
  if (note && sums.month.req > 0) lines.push(note)

  return lines
}

const EXPORTS                                                                             = {
  chatgpt: { name: 'ChatGPT', unit: ['visible assistant reply', 'visible assistant replies'], note: 'Counts reflect the selected branch of each conversation.' },
  claude: { name: 'Claude (claude.ai)', unit: ['assistant reply', 'assistant replies'], note: 'Counted from the chats in the export, which names no model. Shown apart: none of this is added to the Claude Code totals, limits or budgets of this plugin.' },
  gemini: { name: 'Gemini (web and app)', unit: ['prompt', 'prompts'], note: 'Counted from the dated entries of the Gemini Apps activity in a Google Takeout, which holds neither models nor replies.' },
}

export function exportLines(kind            , replies                        , now        )           {
  const { name, unit, note } = EXPORTS[kind]
  const date = new Date(now)
  const today = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  const models = new Map                ()
  const sums = { day: [0, 0], week: [0, 0], month: [0, 0], all: [0, 0] }
  let first = Infinity
  let last = 0
  const add = (into          , chars        ) => {
    into[0] = (into[0] ?? 0) + 1
    into[1] = (into[1] ?? 0) + chars
  }
  for (const { at, model, chars = 0, kind: from = 'chatgpt' } of replies.values()) {
    if (from !== kind || at > now) continue
    add(sums.all, chars)
    first = Math.min(first, at)
    last = Math.max(last, at)
    if (at < now - 30 * DAY) continue
    add(sums.month, chars)
    if (at >= now - 7 * DAY) add(sums.week, chars)
    if (at >= today) add(sums.day, chars)
    models.set(model, (models.get(model) ?? 0) + 1)
  }
  const hasText = (sums.all[1] ?? 0) > 0
  // About four characters make a token in English prose: an estimate, and said to be one.
  const count = (n        ) => `${n} ${n === 1 ? unit[0] : unit[1]}`
  const figure = ([n = 0, chars = 0]          ) => `${count(n)}${hasText && n > 0 ? ` · about ${tok(Math.round(chars / 4))} tokens of text` : ''}`
  const named = [...models].filter(([model]) => model !== 'unknown')

  return [
    `**${name}** (from the selected data export)`,
    `Today: ${figure(sums.day)}`,
    `7 days: ${figure(sums.week)}`,
    `30 days: ${figure(sums.month)}`,
    ...named.sort((a, b) => b[1] - a[1]).slice(0, 6).map(([model, n]) => `${model}: ${count(n)}`),
    ...((sums.all[0] ?? 0) > 0 ? [`In the whole export: ${figure(sums.all)}, from ${dayKey(first)} to ${dayKey(last)}`] : []),
    `${note} ${hasText ? 'Token figures are estimates from the length of the visible text (about four characters a token), not what was billed or counted against a limit. Costs and live account limits are unavailable in this report.' : 'Tokens, costs and live account limits are unavailable in this report.'}`,
  ]
}

export const chatGptLines = (replies                        , now        )           => exportLines('chatgpt', replies, now)
