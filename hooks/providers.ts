// Usage of other AI tools on this computer, read from the logs they keep
// themselves. One adapter so far: Codex (the ChatGPT coding tool), whose
// session logs name the tokens of every response. Only those lines are
// read: never a message, a tool call or its output. What is found is shown
// apart from Claude's usage and is never counted against Claude's limits.

import { dayKey, dur, hash, tok, usd } from './fmt'
import type { Rates } from './pricing'

const HOUR = 3_600_000
const DAY = 24 * HOUR

/** One log file as counted so far: rows of [hour, model, requests, input, output, cached, cacheWrite, reasoning]. */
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

const windowOf = (x: unknown): ForeignWindow | undefined => {
  const w = x as { used_percent?: unknown; window_minutes?: unknown; resets_at?: unknown } | null
  if (typeof w !== 'object' || w === null || typeof w.used_percent !== 'number') return undefined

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
  const agg: ForeignAgg = was ? { ...was, ids: [...was.ids], models: [...was.models], rows: was.rows.map(r => [...r]) } : { size: 0, at: 0, ids: [], models: [], rows: [] }
  const seen = new Set(agg.ids)
  const index = new Map<string, number[]>()
  for (const r of agg.rows) index.set(`${r[0]}:${r[1]}`, r)
  const end = text.lastIndexOf('\n')
  if (end < 0) return { agg, taken: 0 }
  for (const line of text.slice(0, end).split('\n')) {
    // Most lines are messages and tool output, and long: they are passed over without being parsed.
    const isUsage = line.includes('"token_usage_record"')
    if (!isUsage && !line.includes('"token_count"')) continue
    let o: { timestamp?: unknown; type?: unknown; payload?: Record<string, unknown> }
    try {
      o = JSON.parse(line) as typeof o
    } catch {
      continue
    }
    const at = typeof o.timestamp === 'string' ? Date.parse(o.timestamp) : NaN
    const p = o.payload
    if (!Number.isFinite(at) || typeof p !== 'object' || p === null) continue
    if (o.type === 'event_msg' && p.type === 'token_count') {
      const limits = p.rate_limits as { primary?: unknown; secondary?: unknown } | null
      if (typeof limits === 'object' && limits !== null && (!agg.limits || at >= agg.limits.at)) {
        const primary = windowOf(limits.primary)
        const secondary = windowOf(limits.secondary)
        if (primary || secondary) agg.limits = { at, ...(primary ? { primary } : {}), ...(secondary ? { secondary } : {}) }
      }
      continue
    }
    if (o.type !== 'token_usage_record') continue
    const id = typeof p.response_id === 'string' ? p.response_id : ''
    if (id && seen.has(id)) continue
    const u = p.usage as Record<string, unknown> | null
    if (typeof u !== 'object' || u === null) continue
    if (id) {
      seen.add(id)
      agg.ids.push(id)
    }
    const model = typeof p.model === 'string' && p.model ? p.model.slice(0, 80) : 'unknown'
    let m = agg.models.indexOf(model)
    if (m < 0) m = agg.models.push(model) - 1
    const hour = Math.floor(at / HOUR)
    const cached = num(u.cached_input_tokens)
    const written = num(u.cache_write_input_tokens)
    const reasoning = num(u.reasoning_output_tokens)
    let row = index.get(`${hour}:${m}`)
    if (!row) {
      row = [hour, m, 0, 0, 0, 0, 0, 0]
      index.set(`${hour}:${m}`, row)
      agg.rows.push(row)
    }
    row[2] = (row[2] ?? 0) + 1
    row[3] = (row[3] ?? 0) + Math.max(0, num(u.input_tokens) - cached - written)
    row[4] = (row[4] ?? 0) + Math.max(0, num(u.output_tokens) - reasoning)
    row[5] = (row[5] ?? 0) + cached
    row[6] = (row[6] ?? 0) + written
    row[7] = (row[7] ?? 0) + reasoning
  }
  agg.ids = agg.ids.slice(-200)

  return { agg, taken: end + 1 }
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

/** A log's place in the cache: a hash, so no folder name is kept. */
export const fileKey = (path: string): string => hash(path.toLowerCase())

type Sum = { req: number; input: number; output: number; cached: number; written: number; reasoning: number; usd: number; priced: number }
const zero = (): Sum => ({ req: 0, input: 0, output: 0, cached: 0, written: 0, reasoning: 0, usd: 0, priced: 0 })

/** A custom price for a model, or nothing: this plugin holds no price table for other providers and guesses none. */
export type PriceOf = (model: string, at: number) => Rates | undefined

function add(into: Sum, r: number[], rates: Rates | undefined): void {
  into.req += r[2] ?? 0
  into.input += r[3] ?? 0
  into.output += r[4] ?? 0
  into.cached += r[5] ?? 0
  into.written += r[6] ?? 0
  into.reasoning += r[7] ?? 0
  if (rates) {
    // Reasoning tokens are output tokens: billed at the output price.
    into.usd += ((r[3] ?? 0) * rates.input + ((r[4] ?? 0) + (r[7] ?? 0)) * rates.output + (r[5] ?? 0) * rates.read + (r[6] ?? 0) * rates.write5m) / 1e6
    into.priced += r[2] ?? 0
  }
}

const figures = (s: Sum): string =>
  `${s.req} request${s.req === 1 ? '' : 's'} · in ${tok(s.input)} + ${tok(s.cached)} cached · out ${tok(s.output)} + ${tok(s.reasoning)} reasoning` + (s.priced > 0 ? ` · ${usd(s.usd)}${s.priced < s.req ? ' (for the priced part)' : ''}` : '')

const windowLine = (name: string, w: ForeignWindow | undefined, now: number): string | undefined => {
  if (!w) return undefined
  const span = w.minutes >= 1_440 ? `${Math.round(w.minutes / 1_440)}-day` : w.minutes >= 60 ? `${Math.round(w.minutes / 60)}-hour` : `${w.minutes}-minute`
  // A window that has reset since the reading is not shown at its old figure.
  if (w.resetsAt && w.resetsAt <= now) return `${name} (${span}): has reset since it was last read; it stood at ${Math.round(w.used)}%`

  return `${name} (${span}): ${Math.round(w.used)}% used${w.resetsAt ? `, resets in ${dur(w.resetsAt - now)}` : ''}`
}

export function codexLines(cache: ForeignCache, now: number, priceOf: PriceOf, note: string): string[] {
  const aggs = Object.values(cache.files)
  if (aggs.length === 0) return [`Codex: no usage found in its logs of the last 35 days.${note ? ` ${note}` : ''}`]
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
      if (hour < month) continue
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
  if (sums.month.req === 0) return [`Codex: no usage in the last 30 days.${note ? ` ${note}` : ''}`]
  const lines = [`**Codex** (read from its own logs on this computer; last used ${dayKey(last)})`, `Today: ${figures(sums.today)}`, `7 days: ${figures(sums.week)}`, `30 days: ${figures(sums.month)}`]
  for (const [model, s] of [...models].sort((a, b) => b[1].req - a[1].req).slice(0, 6)) lines.push(`${model}: ${figures(s)}`)
  if (limits) {
    const age = now - limits.at
    for (const line of [windowLine('Its first limit', limits.primary, now), windowLine('Its second limit', limits.secondary, now)]) if (line) lines.push(`${line} · as Codex last reported it, ${dur(Math.max(0, age))} ago`)
  }
  const unpriced = [...models].filter(([, s]) => s.priced === 0).map(([model]) => model)
  if (unpriced.length > 0) lines.push(`No price is set for ${unpriced.join(', ')}, so tokens are shown and no cost: this plugin holds no price table for other providers and guesses none. A price of your own goes in the setting "Custom prices" (for example ${unpriced[0] ?? 'model'}=<input>/<output>/<cached> per million tokens).`)
  lines.push('Reasoning tokens are reported by Codex itself and shown apart from the other output. Counted apart from Claude: none of this is added to your Claude limits, budgets or totals.')
  if (note) lines.push(note)

  return lines
}
