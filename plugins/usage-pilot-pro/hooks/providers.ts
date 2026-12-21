// Numeric usage from local provider records. Chat content is never retained.

import { dayKey, dur, hash, tok, usd } from './fmt'
import type { Rates } from './pricing'

const HOUR = 3_600_000
const DAY = 24 * HOUR

/** Rows are [hour, model, requests, input, output, cached, cacheWrite, reasoning, toolInput?]. */
export type ForeignAgg = {
  size: number
  /** The byte just past the last whole line read. */
  at: number
  /** The latest responses counted, so one read twice counts once. */
  ids: string[]
  models: string[]
  rows: number[][]
  /** The limits the tool itself last reported, with when. */
  limits?: ForeignLimits
  mtimeMs?: number
  signature?: string
  codexFormat?: 'responses' | 'snapshots'
  codexTotal?: number[]
  model?: string
}

export type ForeignWindow = { used: number; minutes: number; resetsAt: number }
export type ForeignLimits = { at: number; primary?: ForeignWindow; secondary?: ForeignWindow }

export type ForeignCache = { v: 1; files: Record<string, ForeignAgg> }

export function asForeign(held: unknown): ForeignCache {
  const c = held as Partial<ForeignCache> | undefined
  if (c?.v !== 1 || typeof c.files !== 'object' || c.files === null) return { v: 1, files: {} }
  const files: Record<string, ForeignAgg> = {}
  for (const [key, a] of Object.entries(c.files)) {
    if (!a || !Array.isArray(a.rows) || !Array.isArray(a.models) || !Number.isFinite(a.size) || !Number.isFinite(a.at)) continue
    files[key] = { ...a, rows: a.rows.filter(r => Array.isArray(r) && r.length >= 8 && r.every(n => typeof n === 'number' && Number.isFinite(n))), ids: Array.isArray(a.ids) ? a.ids.slice(-200) : [] }
  }

  return { v: 1, files }
}

const num = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? x : 0)
const record = (x: unknown): Record<string, unknown> | undefined =>
  x && typeof x === 'object' && !Array.isArray(x) ? x as Record<string, unknown> : undefined
const modelOf = (x: unknown): string => typeof x === 'string' && /^[a-zA-Z0-9_][a-zA-Z0-9_.:/-]{0,79}$/.test(x) ? x : 'unknown'
const empty = (): ForeignAgg => ({ size: 0, at: 0, ids: [], models: [], rows: [] })

function addRows(agg: ForeignAgg) {
  const index = new Map(agg.rows.map(r => [`${r[0]}:${r[1]}`, r]))

  return (at: number, model: string, input: number, output: number, cached: number, written: number, reasoning: number, tool = 0): void => {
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

const codexCounts = (u: Record<string, unknown>): number[] =>
  [num(u.input_tokens), num(u.output_tokens), num(u.cached_input_tokens), num(u.cache_write_input_tokens), num(u.reasoning_output_tokens)]

const windowOf = (x: unknown): ForeignWindow | undefined => {
  const w = x as { used_percent?: unknown; window_minutes?: unknown; resets_at?: unknown } | null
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
export function parseCodex(text: string, was?: ForeignAgg): { agg: ForeignAgg; taken: number } {
  const agg: ForeignAgg = was ? { ...was, ids: [...was.ids], models: [...was.models], rows: was.rows.map(r => [...r]) } : empty()
  const seen = new Set(agg.ids)
  let addRow = addRows(agg)
  const addUsage = (at: number, model: string, counts: number[]) => {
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
    let o: { timestamp?: unknown; type?: unknown; payload?: Record<string, unknown> }
    try {
      o = JSON.parse(line) as typeof o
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
      const limits = p.rate_limits as { primary?: unknown; secondary?: unknown } | null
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
export function parseGemini(text: string, isJsonl: boolean): ForeignAgg | undefined {
  const agg = empty()
  const addRow = addRows(agg)
  const seen = new Set<string>()
  const count = (value: unknown) => {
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
        let body: unknown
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
export type SharedUsage = { at: number; models: string[]; rows: number[][]; limits?: ForeignLimits }

const SHARED_DAYS = 31
const SHARED_ROWS = 1_500

/** Adds up every log of a provider into one list of hour rows for the last 31 days, newest kept where there are too many. */
export function shareOf(cache: ForeignCache, now: number): SharedUsage | undefined {
  const out: SharedUsage = { at: now, models: [], rows: [] }
  const index = new Map<string, number[]>()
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

const sharedWindow = (x: unknown): ForeignWindow | undefined => {
  const w = record(x)
  if (!w || typeof w.used !== 'number' || !Number.isFinite(w.used)) return undefined

  return { used: Math.max(0, Math.min(100, w.used)), minutes: Math.min(num(w.minutes), 525_600), resetsAt: num(w.resetsAt) }
}

/** Another device's file is read as untrusted: numbers that are numbers, model names of the plain kind, and no more rows than a device sends. */
export function asShared(x: unknown): SharedUsage | undefined {
  const u = record(x)
  if (!u || !Array.isArray(u.models) || !Array.isArray(u.rows)) return undefined
  const models = u.models.slice(0, 60).map(modelOf)
  const rows = (u.rows as unknown[])
    .filter((r): r is number[] => Array.isArray(r) && r.length >= 8 && r.length <= 9 && r.every(n => typeof n === 'number' && Number.isFinite(n) && n >= 0) && (r[1] ?? 0) < models.length && Number.isInteger(r[1]))
    .slice(-SHARED_ROWS)
  const l = record(u.limits)
  const primary = sharedWindow(l?.primary)
  const secondary = sharedWindow(l?.secondary)
  const limits = l && (primary || secondary) ? { at: num(l.at), ...(primary ? { primary } : {}), ...(secondary ? { secondary } : {}) } : undefined
  if (rows.length === 0 && !limits) return undefined

  return { at: num(u.at), models, rows, ...(limits ? { limits } : {}) }
}

/** This device's logs with what the other devices shared, each device as one more log: the report sums them alike. */
export function withShared(cache: ForeignCache, others: readonly SharedUsage[]): ForeignCache {
  const files: Record<string, ForeignAgg> = { ...cache.files }
  for (const [i, u] of others.entries()) files[`device:${i}`] = { size: 0, at: 0, ids: [], models: u.models, rows: u.rows, ...(u.limits ? { limits: u.limits } : {}) }

  return { v: 1, files }
}

/** Which chat export a file is: ChatGPT's, claude.ai's, or Google Takeout's Gemini activity. */
export type ExportKind = 'chatgpt' | 'claude' | 'gemini'
/** `chars` is the length of the visible text, kept as a number only; the text itself is never kept. */
export type ChatReply = { at: number; model: string; chars?: number; kind?: ExportKind }

const textLength = (x: unknown): number => {
  if (typeof x === 'string') return x.length
  if (Array.isArray(x)) return x.reduce((sum: number, part) => sum + textLength(typeof part === 'string' ? part : record(part)?.text), 0)

  return 0
}

/** Count visible assistant messages on the branch selected when ChatGPT exported the conversation. */
export function chatGptReplies(text: string, replies: Map<string, ChatReply>): boolean {
  let conversations: unknown
  try {
    conversations = JSON.parse(text.replace(/^﻿/, ''))
  } catch {
    return false
  }

  return chatGptIn(conversations, replies)
}

function chatGptIn(conversations: unknown, replies: Map<string, ChatReply>): boolean {
  if (!Array.isArray(conversations)) return false
  let isRecognized = conversations.length === 0
  for (const value of conversations) {
    const conversation = record(value)
    const mapping = record(conversation?.mapping)
    let id = conversation?.current_node
    if (!mapping || typeof id !== 'string') continue
    isRecognized = true
    const trail = new Set<string>()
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
function claudeAiIn(conversations: unknown, replies: Map<string, ChatReply>): boolean {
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
function geminiActivityIn(entries: unknown, replies: Map<string, ChatReply>): boolean {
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
export function exportReplies(text: string, replies: Map<string, ChatReply>): ExportKind | undefined {
  let body: unknown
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
export function dayFolders(now: number, days: number): string[] {
  const out: string[] = []
  const d = new Date(now)
  for (let i = 0; i < days; i++) {
    const day = new Date(d.getFullYear(), d.getMonth(), d.getDate() - i)
    out.push(`${day.getFullYear()}/${String(day.getMonth() + 1).padStart(2, '0')}/${String(day.getDate()).padStart(2, '0')}`)
  }

  return out
}

/** Hash the path without folding case on case-sensitive file systems. */
export const fileKey = (path: string): string => hash(/^[a-z]:\//i.test(path) ? path.toLowerCase() : path)

type Sum = { req: number; input: number; output: number; cached: number; written: number; reasoning: number; tool: number; usd: number; priced: number }
const zero = (): Sum => ({ req: 0, input: 0, output: 0, cached: 0, written: 0, reasoning: 0, tool: 0, usd: 0, priced: 0 })

/** A custom price for a model, or nothing: this plugin holds no price table for other providers and guesses none. */
export type PriceOf = (model: string, at: number) => Rates | undefined

function add(into: Sum, r: number[], rates: Rates | undefined): void {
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

const figures = (s: Sum): string =>
  `${s.req} request${s.req === 1 ? '' : 's'} · in ${tok(s.input)} + ${tok(s.cached)} cached${s.written ? ` + ${tok(s.written)} cache writes` : ''}${s.tool ? ` + ${tok(s.tool)} tool prompt` : ''} · out ${tok(s.output)} + ${tok(s.reasoning)} reasoning` + (s.priced > 0 ? ` · ${usd(s.usd)}${s.priced < s.req ? ' (for the priced part)' : ''}` : '')

const windowLine = (name: string, w: ForeignWindow | undefined, now: number): string | undefined => {
  if (!w) return undefined
  const span = w.minutes >= 1_440 ? `${Math.round(w.minutes / 1_440)}-day` : w.minutes >= 60 ? `${Math.round(w.minutes / 60)}-hour` : `${w.minutes}-minute`
  // A window that has reset since the reading is not shown at its old figure.
  if (w.resetsAt && w.resetsAt <= now) return `${name} (${span}): has reset since it was last read; it stood at ${Math.round(w.used)}%`

  return `${name} (${span}): ${Math.round(w.used)}% used${w.resetsAt ? `, resets in ${dur(w.resetsAt - now)}` : ''}`
}

export type LocalProvider = 'codex' | 'gemini'
export const providerName = (provider: LocalProvider): string => provider === 'codex' ? 'Codex' : 'Gemini CLI'

export function providerLines(provider: LocalProvider, cache: ForeignCache, now: number, priceOf: PriceOf, note: string, others: readonly string[] = [], isLocal = true): string[] {
  const name = providerName(provider)
  const aggs = Object.values(cache.files)
  if (aggs.length === 0) return [`${name}: no usage found in its logs of the last 35 days.${note ? ` ${note}` : ''}`]
  const today = Math.floor(new Date(new Date(now).getFullYear(), new Date(now).getMonth(), new Date(now).getDate()).getTime() / HOUR)
  const week = Math.floor((now - 7 * DAY) / HOUR)
  const month = Math.floor((now - 30 * DAY) / HOUR)
  const sums = { today: zero(), week: zero(), month: zero() }
  const models = new Map<string, Sum>()
  let limits: ForeignLimits | undefined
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

const EXPORTS: Record<ExportKind, { name: string; unit: [string, string]; note: string }> = {
  chatgpt: { name: 'ChatGPT', unit: ['visible assistant reply', 'visible assistant replies'], note: 'Counts reflect the selected branch of each conversation.' },
  claude: { name: 'Claude (claude.ai)', unit: ['assistant reply', 'assistant replies'], note: 'Counted from the chats in the export, which names no model. Shown apart: none of this is added to the Claude Code totals, limits or budgets of this plugin.' },
  gemini: { name: 'Gemini (web and app)', unit: ['prompt', 'prompts'], note: 'Counted from the dated entries of the Gemini Apps activity in a Google Takeout, which holds neither models nor replies.' },
}

export function exportLines(kind: ExportKind, replies: Map<string, ChatReply>, now: number): string[] {
  const { name, unit, note } = EXPORTS[kind]
  const date = new Date(now)
  const today = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  const models = new Map<string, number>()
  const sums = { day: [0, 0], week: [0, 0], month: [0, 0], all: [0, 0] }
  let first = Infinity
  let last = 0
  const add = (into: number[], chars: number) => {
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
  const count = (n: number) => `${n} ${n === 1 ? unit[0] : unit[1]}`
  const figure = ([n = 0, chars = 0]: number[]) => `${count(n)}${hasText && n > 0 ? ` · about ${tok(Math.round(chars / 4))} tokens of text` : ''}`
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

export const chatGptLines = (replies: Map<string, ChatReply>, now: number): string[] => exportLines('chatgpt', replies, now)
