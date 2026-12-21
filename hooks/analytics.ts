// Analytics: what the requests, tools and subagents of a chat came to, and
// what the transcripts say over a chosen range. Worked out here from numbers
// and names this plugin saw; no prompt, reply or tool input is kept for it.

import type { Bucket, History, HistoryRow, TurnTag } from '../types'
import { clock, dayKey, dur, hash, tok, usd } from './fmt'
import { contextCost, modelLabel, priceOf, ratesFor } from './pricing'
import type { Decision } from './routing'
import { addRow, emptyBucket, projectNames } from './scan'
import type { ScanCache } from './scan'

const HOUR = 3_600_000
const DAY = 24 * HOUR

// ------------------------------------------------------------ records

/** One request as it is kept: when, which model, whose, how large, how long. Never its text. */
export type Req = {
  at: number
  ms: number
  model: string
  /** The subagent that made it; absent for the main chat. */
  agent?: string
  in: number
  out: number
  read: number
  write: number
  usd: number
  effort?: string
  /** The chat it belongs to, as a short hash. */
  s?: string
}

/** One tool call: its name, how long it ran, whether it failed, how large its result was. */
export type ToolUse = { at: number; tool: string; ms: number; ok: boolean; size: number; agent?: string; key: string }

/** One subagent: what it was spawned as, by whom, and what the app reported when it was done. */
export type AgentNode = {
  id: string
  type: string
  parent?: string
  at: number
  ms?: number
  tokens?: number
  /** Thinking tokens, where the app reports them for a finished subagent. Part of its output, not on top. */
  thinking?: number
  tools?: number
  model?: string
}

export function asReqs(held: unknown, keep = 2_000): Req[] {
  return Array.isArray(held) ? (held as Req[]).filter(r => r && Number.isFinite(r.at) && typeof r.model === 'string' && Number.isFinite(r.usd)).slice(-keep) : []
}

/** A tool call's identity for spotting the same call again: the tool and a hash of its input. The input is not kept. */
export function callKey(tool: string, input: unknown): string {
  let text = ''
  try {
    text = JSON.stringify(input) ?? ''
  } catch {
    text = ''
  }

  return `${tool}:${hash(text)}`
}

// ------------------------------------------------------------ filters

export type Filter = { from?: number; to?: number; model?: string; agent?: string; tool?: string; project?: string; /** A project by its whole name, lower-cased. */ projectExact?: string; min?: number; label: string; errors: string[] }

const localDay = (y: number, m: number, d: number): number => new Date(y, m - 1, d).getTime()

/** The start of the local day `t` falls in. Built from the calendar, so a day of 23 or 25 hours is whole. */
export function dayStart(t: number): number {
  const d = new Date(t)

  return localDay(d.getFullYear(), d.getMonth() + 1, d.getDate())
}

const addDays = (start: number, n: number): number => {
  const d = new Date(start)

  return localDay(d.getFullYear(), d.getMonth() + 1, d.getDate() + n)
}

/**
 * Reads filter words: `range=today|yesterday|7d|30d|week|month|last-month|all|
 * YYYY-MM-DD|YYYY-MM-DD..YYYY-MM-DD`, `model=`, `project=`, `agent=`, `tool=`,
 * `min=<usd>`. A range starts at its first local midnight and ends just
 * before the midnight after its last day: both days named are in it.
 */
export function parseFilter(text: string, now: number, allowed?: readonly string[]): Filter {
  const f: Filter = { label: 'no filter', errors: [] }
  const labels: string[] = []
  let rangeLabel = ''
  for (const word of text.trim().split(/\s+/).filter(Boolean)) {
    const [key = '', ...rest] = word.split('=')
    const value = rest.join('=')
    const name = key.toLowerCase()
    if (rest.length === 0 || value === '') {
      f.errors.push(`"${word}" is not a filter: use name=value`)
    } else if (allowed && !allowed.includes(name) && ['range', 'model', 'project', 'agent', 'tool', 'min'].includes(name)) {
      // A filter a report cannot apply is refused: it would be named in the title and change nothing below it.
      f.errors.push(`${name}= does not apply to this report: ${allowed.join(', ')} ${allowed.length === 1 ? 'does' : 'do'}`)
    } else if (name === 'range') {
      const today = dayStart(now)
      const day = /^(\d{4})-(\d{2})-(\d{2})$/
      const one = day.exec(value)
      const two = /^(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})$/.exec(value)
      const at = (s: string): number => {
        const m = day.exec(s)

        const t = m ? localDay(Number(m[1]), Number(m[2]), Number(m[3])) : NaN

        // A day the calendar does not have (02-31, month 13) would roll over into another one.
        return Number.isFinite(t) && dayKey(t) === s ? t : NaN
      }
      const days = /^(\d{1,4})d$/.exec(value)
      if (value === 'today') [f.from, f.to] = [today, addDays(today, 1)]
      else if (value === 'yesterday') [f.from, f.to] = [addDays(today, -1), today]
      else if (value === 'week') [f.from, f.to] = [addDays(today, -((new Date(today).getDay() + 6) % 7)), addDays(today, 1)]
      else if (value === 'month') [f.from, f.to] = [localDay(new Date(now).getFullYear(), new Date(now).getMonth() + 1, 1), addDays(today, 1)]
      else if (value === 'last-month') [f.from, f.to] = [localDay(new Date(now).getFullYear(), new Date(now).getMonth(), 1), localDay(new Date(now).getFullYear(), new Date(now).getMonth() + 1, 1)]
      else if (value === 'all') [f.from, f.to] = [undefined, undefined]
      else if (days && Number(days[1]) >= 1) [f.from, f.to] = [addDays(today, -(Number(days[1]) - 1)), addDays(today, 1)]
      else if (one && Number.isFinite(at(value))) [f.from, f.to] = [at(value), addDays(at(value), 1)]
      else if (one || (two && !(Number.isFinite(at(two[1] ?? '')) && Number.isFinite(at(two[2] ?? ''))))) f.errors.push(`"${value}" names a day the calendar does not have`)
      else if (two && at(two[1] ?? '') <= at(two[2] ?? '')) [f.from, f.to] = [at(two[1] ?? ''), addDays(at(two[2] ?? ''), 1)]
      else f.errors.push(`"${value}" is no range: use today, yesterday, 7d, week, month, last-month, all, a day or first..last (YYYY-MM-DD)`)
      // The last range given is the one that holds, and the one named in the title.
      rangeLabel = f.from !== undefined && f.to !== undefined ? (f.to - f.from <= DAY + HOUR ? dayKey(f.from) : `${dayKey(f.from)} to ${dayKey(f.to - 1)}`) : ''
    } else if (name === 'model') {
      f.model = value.toLowerCase()
      labels.push(`model ${value}`)
    } else if (name === 'project') {
      f.project = value.toLowerCase()
      labels.push(`project ${value}`)
    } else if (name === 'agent') {
      f.agent = value.toLowerCase()
      labels.push(`agent ${value}`)
    } else if (name === 'tool') {
      f.tool = value.toLowerCase()
      labels.push(`tool ${value}`)
    } else if (name === 'min') {
      const n = Number(value.replace(/^\$/, ''))
      if (Number.isFinite(n) && n >= 0) {
        f.min = n
        labels.push(`at least ${usd(n)}`)
      } else f.errors.push(`"${value}" is no amount`)
    } else {
      f.errors.push(`"${key}" is no filter: range, model, project, agent, tool and min are`)
    }
  }
  if (rangeLabel) labels.unshift(rangeLabel)
  if (labels.length > 0) f.label = labels.join(', ')

  return f
}

/** Every filter given has to hold: they narrow, never widen. */
export function matches(r: Req, f: Filter, agentType: (id: string) => string = id => id): boolean {
  if (f.from !== undefined && r.at < f.from) return false
  if (f.to !== undefined && r.at >= f.to) return false
  if (f.model && !r.model.toLowerCase().includes(f.model)) return false
  if (f.min !== undefined && r.usd < f.min) return false
  if (f.agent) {
    const who = r.agent ? agentType(r.agent).toLowerCase() : 'main'
    if (!who.includes(f.agent)) return false
  }

  return true
}

// ------------------------------------------------------------ request explorer and replay

const who = (r: Req, agents: ReadonlyMap<string, AgentNode>): string => (r.agent ? (agents.get(r.agent)?.type ?? 'subagent') : 'main')

export function explorerLines(reqs: readonly Req[], f: Filter, agents: ReadonlyMap<string, AgentNode>, retention: number): string[] {
  if (f.errors.length > 0) return f.errors
  const found = reqs.filter(r => matches(r, f, id => agents.get(id)?.type ?? 'subagent'))
  if (found.length === 0) return [`No kept request matches (${f.label}). ${reqs.length} are kept.`]
  const sum = found.reduce((s, r) => s + r.usd, 0)
  const lines = [`**${found.length} request${found.length === 1 ? '' : 's'}** (${f.label}): ${usd(sum)}, ${tok(found.reduce((s, r) => s + r.out, 0))} tokens written, ${tok(found.reduce((s, r) => s + r.read, 0))} read from the cache.`]
  for (const r of found.slice(-15).reverse()) {
    lines.push(`${dayKey(r.at)} ${clock(r.at)} · ${modelLabel(r.model)} · ${who(r, agents)} · in ${tok(r.in + r.read + r.write)} (cache ${tok(r.read)}) · out ${tok(r.out)} · ${usd(r.usd)} · ${(r.ms / 1000).toFixed(1)}s${r.effort ? ` · ${r.effort}` : ''}`)
  }
  if (found.length > 15) lines.push(`…and ${found.length - 15} earlier ones.`)
  lines.push(
    `Seen live by this plugin as each request finished; ${reqs.length} kept${retention > 0 ? ` (the newest ${retention} are kept across chats)` : ' for this chat only'}. No prompt or reply text is kept. Filters: range= model= agent= min=.`,
  )

  return lines
}

export type ReplayEvent = { at: number; text: string }

/** A chat's events in order: requests folded into turns, with whatever else happened between them. */
export function replayLines(turns: readonly TurnTag[], events: readonly ReplayEvent[], startedAt: number): string[] {
  const all: ReplayEvent[] = [
    ...turns.map(t => ({ at: t.at, text: `turn done: ${t.steps} request${t.steps === 1 ? '' : 's'}, ${usd(t.usd)}, ${dur(t.ms)}, ${Math.round(t.hit * 100)}% from the cache${t.effort ? `, effort ${t.effort}` : ''}${t.ctx ? `, context ${tok(t.ctx)}` : ''}` })),
    ...events,
  ]
    .filter(e => e.at >= startedAt)
    .sort((a, b) => a.at - b.at)
  if (all.length === 0) return ['Nothing has happened in this chat yet.']
  const lines = all.slice(-40).map(e => `${clock(e.at)} · ${e.text}`)
  if (all.length > 40) lines.unshift(`…${all.length - 40} earlier events left out.`)
  lines.push('From what this plugin saw since the chat started or the plugin was last loaded; a reload starts the list over.')

  return lines
}

// ------------------------------------------------------------ subagents

export function agentLines(reqs: readonly Req[], agents: ReadonlyMap<string, AgentNode>): string[] {
  const own = reqs.filter(r => !r.agent)
  const sub = reqs.filter(r => r.agent)
  if (sub.length === 0 && agents.size === 0) return ['No subagent has run in this chat.']
  const total = reqs.reduce((s, r) => s + r.usd, 0)
  const byType = new Map<string, { usd: number; req: number; ms: number; ids: Set<string> }>()
  for (const r of sub) {
    const node = agents.get(r.agent ?? '')
    const type = node?.type ?? 'unknown (spawn not seen)'
    const x = byType.get(type) ?? { usd: 0, req: 0, ms: 0, ids: new Set<string>() }
    x.usd += r.usd
    x.req += 1
    x.ms += r.ms
    x.ids.add(r.agent ?? '')
    byType.set(type, x)
  }
  const share = (n: number) => (total > 0 ? `${Math.round((n / total) * 100)}%` : '0%')
  const lines = [`Main chat: ${own.length} requests, ${usd(own.reduce((s, r) => s + r.usd, 0))} (${share(own.reduce((s, r) => s + r.usd, 0))}).`]
  for (const [type, x] of [...byType].sort((a, b) => b[1].usd - a[1].usd)) {
    lines.push(`${type}: ${x.ids.size} agent${x.ids.size === 1 ? '' : 's'}, ${x.req} requests, ${usd(x.usd)} (${share(x.usd)}), ${dur(x.ms)} of model time.`)
  }
  const thinking = [...agents.values()].filter(a => typeof a.thinking === 'number')
  if (thinking.length > 0) {
    lines.push(`Thinking tokens, as the app reports them for finished subagents: ${tok(thinking.reduce((s, a) => s + (a.thinking ?? 0), 0))} over ${thinking.length} agent${thinking.length === 1 ? '' : 's'}. They are part of the output tokens above, not on top. The app reports none for the main chat.`)
  }
  lines.push('Counted from each request as it finished. A subagent whose start was not seen is listed as unknown, not guessed.')

  return lines
}

/** The tree of who spawned whom, with what each came to; children's figures are also counted in no parent. */
export function treeLines(reqs: readonly Req[], agents: ReadonlyMap<string, AgentNode>): string[] {
  if (agents.size === 0) return ['No subagent start was seen in this chat.']
  const cost = new Map<string, { usd: number; req: number }>()
  for (const r of reqs) {
    if (!r.agent) continue
    const x = cost.get(r.agent) ?? { usd: 0, req: 0 }
    cost.set(r.agent, { usd: x.usd + r.usd, req: x.req + 1 })
  }
  const kids = new Map<string, AgentNode[]>()
  for (const a of agents.values()) kids.set(a.parent ?? '', [...(kids.get(a.parent ?? '') ?? []), a])
  const lines: string[] = ['main chat']
  const walk = (parent: string, depth: number): void => {
    for (const a of (kids.get(parent) ?? []).sort((x, y) => x.at - y.at)) {
      const c = cost.get(a.id)
      lines.push(`${'  '.repeat(depth)}└ ${a.type}${a.model ? ` (${modelLabel(a.model)})` : ''}: ${c ? `${c.req} requests, ${usd(c.usd)}` : 'no request seen'}${a.ms !== undefined ? `, ${dur(a.ms)}` : ', still running or not reported'}${a.tools !== undefined ? `, ${a.tools} tool calls` : ''}`)
      if (depth < 6) walk(a.id, depth + 1)
    }
  }
  walk('', 1)
  const orphans = [...agents.values()].filter(a => a.parent && !agents.has(a.parent))
  for (const a of orphans) lines.push(`  └ ${a.type}: parent not seen`)
  lines.push("Each line is that agent's own requests: a parent's figure does not include its children's.")

  return lines.slice(0, 60)
}

// ------------------------------------------------------------ tools

type ToolSum = { calls: number; fails: number; ms: number; size: number; repeats: number }

function byTool(tools: readonly ToolUse[], name: (tool: string) => string = t => t): Map<string, ToolSum> {
  const seen = new Map<string, number>()
  const out = new Map<string, ToolSum>()
  for (const u of tools) {
    const x = out.get(name(u.tool)) ?? { calls: 0, fails: 0, ms: 0, size: 0, repeats: 0 }
    const n = seen.get(u.key) ?? 0
    seen.set(u.key, n + 1)
    out.set(name(u.tool), { calls: x.calls + 1, fails: x.fails + (u.ok ? 0 : 1), ms: x.ms + u.ms, size: x.size + u.size, repeats: x.repeats + (n > 0 ? 1 : 0) })
  }

  return out
}

const pick = (tools: readonly ToolUse[], f?: Filter): ToolUse[] =>
  tools.filter(u => (!f?.tool || u.tool.toLowerCase().includes(f.tool)) && (f?.from === undefined || u.at >= f.from) && (f?.to === undefined || u.at < f.to))

/**
 * What each tool cost: a tool is not billed, its result is. The result enters
 * the context, is written to the cache once and read again by every request
 * after it. Sizes are estimated from the result's length.
 */
export function toolLines(tools: readonly ToolUse[], model: string, ttl: '5m' | '1h', requestsLeft: number, f?: Filter): string[] {
  const used = pick(tools, f)
  if (used.length === 0) return [tools.length === 0 ? 'No tool call has been seen in this chat.' : `No tool call matches (${f?.label ?? ''}).`]
  const rows = [...byTool(used)].sort((a, b) => b[1].size - a[1].size)
  const lines = [`${used.length} tool calls, ${used.filter(u => !u.ok).length} failed, ${dur(used.reduce((s, u) => s + u.ms, 0))} of tool time.`]
  for (const [tool, x] of rows.slice(0, 14)) {
    const tokens = Math.ceil(x.size / 4)
    const once = priceOf(ttl === '1h' ? { write1h: tokens } : { write5m: tokens }, model)
    const again = contextCost(tokens, model, ttl).warm
    lines.push(
      `${tool}: ${x.calls} call${x.calls === 1 ? '' : 's'}${x.fails > 0 ? `, ${x.fails} failed` : ''}${x.repeats > 0 ? `, ${x.repeats} repeated` : ''} · ${dur(x.ms)} · results ≈ ${tok(tokens)} tokens: ${usd(once)} to take in, ${usd(again)} on each later request`,
    )
  }
  if (rows.length > 14) lines.push(`…and ${rows.length - 14} more tools.`)
  if (requestsLeft > 0) {
    const all = Math.ceil(used.reduce((s, u) => s + u.size, 0) / 4)
    lines.push(`Carried for ${requestsLeft} more requests, all of these results would cost about ${usd(contextCost(all, model, ttl).warm * requestsLeft)} to re-read.`)
  }
  lines.push(`Estimates: token counts from the length of each result (about 4 characters a token), priced as ${modelLabel(model)}. No tool input or result is kept.`)

  return lines
}

/** MCP tools by server: `mcp__server__tool`. */
export function mcpLines(tools: readonly ToolUse[]): string[] {
  const mcp = tools.filter(u => u.tool.startsWith('mcp__'))
  if (mcp.length === 0) return ['No MCP tool has been called in this chat.']
  const rows = [...byTool(mcp, t => t.split('__')[1] ?? 'unknown')].sort((a, b) => b[1].size - a[1].size)
  const lines = [`${mcp.length} MCP calls to ${rows.length} server${rows.length === 1 ? '' : 's'}; ${Math.round((mcp.length / tools.length) * 100)}% of all tool calls.`]
  for (const [server, x] of rows) {
    lines.push(`${server}: ${x.calls} call${x.calls === 1 ? '' : 's'}${x.fails > 0 ? `, ${x.fails} failed` : ''} · ${dur(x.ms)} · results ≈ ${tok(Math.ceil(x.size / 4))} tokens`)
  }
  lines.push('From the names of the tools called. What each server\'s tool list adds to the system prompt is not in this figure: see /usage-pro system.')

  return lines
}

/** Calls that look repeated or retried. Suggestions: the work may have needed them. */
export function retryLines(tools: readonly ToolUse[], turns: readonly TurnTag[]): string[] {
  if (tools.length === 0) return ['No tool call has been seen in this chat.']
  const groups = new Map<string, ToolUse[]>()
  for (const u of tools) groups.set(u.key, [...(groups.get(u.key) ?? []), u])
  const same = [...groups.values()].filter(g => g.length >= 2)
  // A retry: a call that failed, and the same tool called again within two minutes.
  let retries = 0
  let retryMs = 0
  for (let i = 0; i < tools.length; i++) {
    const u = tools[i]
    if (!u || u.ok) continue
    const again = tools.slice(i + 1, i + 6).find(v => v.tool === u.tool && v.agent === u.agent && v.at - u.at <= 120_000)
    if (again) {
      retries += 1
      retryMs += u.ms
    }
  }
  const lines: string[] = []
  if (same.length > 0) {
    const size = same.reduce((s, g) => s + g.slice(1).reduce((n, u) => n + u.size, 0), 0)
    lines.push(`${same.reduce((s, g) => s + g.length - 1, 0)} calls repeated an earlier call with the same input (${same.length} distinct): about ${tok(Math.ceil(size / 4))} tokens of results that were already in the context.`)
    for (const g of same.sort((a, b) => b.length - a.length).slice(0, 5)) lines.push(`${g[0]?.tool ?? ''}: the same input ${g.length} times`)
  }
  if (retries > 0) lines.push(`${retries} failed call${retries === 1 ? ' was' : 's were'} followed by the same tool again within two minutes (${dur(retryMs)} spent on the failed ones).`)
  const heavy = turns.filter(t => t.steps >= 25)
  if (heavy.length > 0) lines.push(`${heavy.length} turn${heavy.length === 1 ? '' : 's'} made 25 or more requests.`)
  if (lines.length === 0) return ['Nothing in this chat looks repeated or retried.']
  const fails = tools.filter(u => !u.ok).length
  lines.push(`Confidence: a repeat is certain (the same tool and input); that it was avoidable is not. ${fails} of ${tools.length} calls failed in all.`)

  return lines
}

// ------------------------------------------------------------ effort, model, session, project

const median = (list: readonly number[]): number => {
  if (list.length === 0) return 0
  const s = [...list].sort((a, b) => a - b)

  return s[Math.floor(s.length / 2)] ?? 0
}
const quantile = (list: readonly number[], q: number): number => {
  if (list.length === 0) return 0
  const s = [...list].sort((a, b) => a - b)

  return s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? 0
}

export function effortLines(turns: readonly TurnTag[], decisions: readonly Decision[]): string[] {
  const tagged = turns.filter(t => t.effort)
  if (tagged.length < 3) return ['Effort comparison: needs three finished turns with a known effort first.']
  const by = new Map<string, TurnTag[]>()
  for (const t of tagged) by.set(t.effort ?? '', [...(by.get(t.effort ?? '') ?? []), t])
  const lines: string[] = []
  for (const [effort, list] of by) {
    const rated = decisions.filter(d => d.effort === effort && d.rating)
    const good = rated.filter(d => d.rating === 'good').length
    lines.push(
      `${effort}: ${list.length} turn${list.length === 1 ? '' : 's'} · median ${usd(median(list.map(t => t.usd)))} and ${dur(median(list.map(t => t.ms)))} · ${median(list.map(t => t.steps))} requests a turn` +
        (rated.length > 0 ? ` · rated good ${good} of ${rated.length}` : ''),
    )
  }
  lines.push('Turns differ in what they were asked: a higher effort often went to a harder task, so this compares what happened, not what an effort causes.')

  return lines
}

export function modelLines(hist: History | null, reqs: readonly Req[], decisions: readonly Decision[]): string[] {
  const lines: string[] = []
  // The model rows cover the last 30 days: their shares are of that, not of all time.
  const total = (hist?.models ?? []).reduce((sum, m) => sum + m.usd, 0)
  for (const m of (hist?.models ?? []).slice(0, 8)) {
    const prompt = m.input + m.cacheRead + m.write5m + m.write1h
    lines.push(`${m.label}: ${m.req} requests · ${usd(m.usd)} (${total > 0 ? Math.round((m.usd / total) * 100) : 0}%) · ${prompt > 0 ? Math.round((m.cacheRead / prompt) * 100) : 0}% of prompt tokens from the cache · ${usd(m.req > 0 ? m.usd / m.req : 0)} a request`)
  }
  if (lines.length === 0) lines.push('Your transcripts are still being read: try again in a moment.')
  else lines.unshift('The last 30 days, from your transcripts:')
  const by = new Map<string, Req[]>()
  for (const r of reqs) by.set(r.model, [...(by.get(r.model) ?? []), r])
  if (by.size > 0) lines.push('In the requests kept by this plugin:')
  for (const [model, list] of by) {
    const speeds = list.filter(r => r.ms >= 500 && r.out >= 50).map(r => r.out / (r.ms / 1000))
    const rated = decisions.filter(d => d.outcome?.model === model && d.rating)
    lines.push(
      `${modelLabel(model)}: ${list.length} requests · median ${(median(list.map(r => r.ms)) / 1000).toFixed(1)}s` +
        (speeds.length >= 3 ? ` · about ${Math.round(median(speeds))} tokens a second` : '') +
        (rated.length > 0 ? ` · rated good ${rated.filter(d => d.rating === 'good').length} of ${rated.length}` : ''),
    )
  }
  lines.push('Anthropic is the only provider this plugin sees requests of; other providers appear only where a device file of theirs is synced.')

  return lines
}

const perRequest = (b: Bucket): number => (b.req > 0 ? b.usd / b.req : 0)
const hitOf = (b: Bucket): number => {
  const prompt = b.input + b.cacheRead + b.write5m + b.write1h

  return prompt > 0 ? b.cacheRead / prompt : 0
}

function compare(rows: readonly HistoryRow[], what: string, nowLabel?: string): string[] {
  if (rows.length === 0) return [`No ${what} has usage yet.`]
  const usds = rows.map(r => r.usd)
  const lines = [`${rows.length} ${what}s: median ${usd(median(usds))}, the costliest tenth above ${usd(quantile(usds, 0.9))}.`]
  for (const r of [...rows].sort((a, b) => b.usd - a.usd).slice(0, 8)) {
    lines.push(`${r.label}${r.label === nowLabel ? ' (this one)' : ''}: ${usd(r.usd)} · ${r.req} requests · ${usd(perRequest(r))} a request · ${Math.round(hitOf(r) * 100)}% from the cache${r.last ? ` · last used ${dayKey(r.last)}` : ''}`)
  }

  return lines
}

export function sessionLines(hist: History | null): string[] {
  if (!hist) return ['Your transcripts are still being read: try again in a moment.']

  return [...compare(hist.sessions, 'chat'), 'Each chat over the last 30 days, in API prices. The list holds the chats the summary keeps: the costliest ones.']
}

export function projectLines(hist: History | null): string[] {
  if (!hist) return ['Your transcripts are still being read: try again in a moment.']
  const month = hist.monthProjects ?? []

  return [
    ...compare(hist.projects, 'project'),
    ...(month.length > 0 ? ['This month:', ...[...month].sort((a, b) => b.usd - a.usd).slice(0, 5).map(r => `${r.label}: ${usd(r.usd)} · ${r.req} requests`)] : []),
    'A project is the folder a chat ran in; a folder that was renamed or moved counts as a new one unless you map it (the setting "Project map").',
  ]
}

// ------------------------------------------------------------ heatmap, baseline, activity, latency

const BARS = ' ▁▂▃▄▅▆▇█'
const bar = (n: number, max: number): string => BARS[max > 0 ? Math.min(8, Math.ceil((n / max) * 8)) : 0] ?? ' '

export function heatLines(hist: History | null, zone: string): string[] {
  if (!hist) return ['Your transcripts are still being read: try again in a moment.']
  const hours = hist.dayHours
  const days = hist.weekdays
  if (hours.every(h => h.req === 0)) return ['No usage in the last 30 days to plot.']
  const maxH = Math.max(...hours.map(h => h.usd))
  const maxD = Math.max(...days.map(d => d.usd))
  const top = [...hours].sort((a, b) => b.usd - a.usd).slice(0, 3).filter(h => h.usd > 0)
  const topDay = [...days].sort((a, b) => b.usd - a.usd)[0]

  return [
    `By hour of the day, 00 to 23: \`${hours.map(h => bar(h.usd, maxH)).join('')}\``,
    `By weekday, Monday first: \`${days.map(d => bar(d.usd, maxD)).join('')}\``,
    `In words: the busiest hours are ${top.map(h => `${h.label} (${usd(h.usd)})`).join(', ')}; the busiest weekday is ${topDay?.label ?? ''} (${usd(topDay?.usd ?? 0)}).`,
    `The last 30 days, by cost in API prices, in this computer's time zone (${zone}).`,
  ]
}

/** Today against the person's own usual day: their own history is the only yardstick. */
export function baselineLines(hist: History | null, now: number): string[] {
  if (!hist) return ['Your transcripts are still being read: try again in a moment.']
  const today = dayKey(now)
  const past = hist.days.filter(d => d.key !== today && d.req > 0).slice(-30)
  if (past.length < 7) return [`A baseline needs seven earlier days with usage: there are ${past.length}.`]
  const usds = past.map(d => d.usd)
  const lines = [
    `Your usual day (median of your last ${past.length} days with usage): ${usd(median(usds))}, ${median(past.map(d => d.req))} requests, ${usd(median(past.map(perRequest)))} a request, ${Math.round(median(past.map(hitOf)) * 100)}% of prompt tokens from the cache.`,
    `Half of your days fall between ${usd(quantile(usds, 0.25))} and ${usd(quantile(usds, 0.75))}.`,
    `Today so far: ${usd(hist.today.usd)}, ${hist.today.req} requests, ${usd(perRequest(hist.today))} a request, ${Math.round(hitOf(hist.today) * 100)}% from the cache.`,
  ]
  const rank = usds.filter(x => x <= hist.today.usd).length
  lines.push(`Today is above ${Math.round((rank / usds.length) * 100)}% of those days, with the day not over.`)
  lines.push('Compared with your own days only. Days without usage are left out, so this is a usual working day.')

  return lines
}

/** What a request usually costs this person: the median over their recent days. */
export function usualRequestUsd(hist: History | null, now: number): number {
  const today = dayKey(now)
  const past = (hist?.days ?? []).filter(d => d.key !== today && d.req > 0).slice(-30)

  return past.length >= 7 ? median(past.map(perRequest)) : 0
}

/** Stretches of work: requests less than `idleMs` apart belong to one. */
export function activity(times: readonly number[], idleMs = 5 * 60_000): { spans: { from: number; to: number }[]; activeMs: number } {
  const sorted = [...times].sort((a, b) => a - b)
  const spans: { from: number; to: number }[] = []
  for (const t of sorted) {
    const last = spans[spans.length - 1]
    if (last && t - last.to <= idleMs) last.to = t
    else spans.push({ from: t, to: t })
  }

  return { spans, activeMs: spans.reduce((s, x) => s + (x.to - x.from), 0) }
}

export function activityLines(reqs: readonly Req[], now: number): string[] {
  if (reqs.length === 0) return ['No request is kept yet to measure activity from.']
  const lines: string[] = []
  for (let back = 0; back < 7; back++) {
    const from = addDays(dayStart(now), -back)
    const to = addDays(from, 1)
    const day = reqs.filter(r => r.at >= from && r.at < to)
    if (day.length === 0) continue
    const a = activity(day.map(r => r.at))
    lines.push(`${dayKey(from)}: active ${dur(a.activeMs)} in ${a.spans.length} stretch${a.spans.length === 1 ? '' : 'es'} (${clock(a.spans[0]?.from ?? from)} to ${clock(a.spans[a.spans.length - 1]?.to ?? from)}), ${day.length} requests`)
  }
  if (lines.length === 0) return ['No kept request falls in the last seven days.']
  lines.push('A stretch is requests less than five minutes apart; a single request counts as no time. From the requests this plugin kept, so chats on other devices and days before it was installed are not in it.')

  return lines
}

export function latencyLines(reqs: readonly Req[], turns: readonly TurnTag[]): string[] {
  const timed = reqs.filter(r => r.ms > 0)
  if (timed.length < 5) return [`Latency needs five timed requests: ${timed.length} so far.`]
  const ms = timed.map(r => r.ms)
  const speeds = timed.filter(r => r.ms >= 500 && r.out >= 50).map(r => r.out / (r.ms / 1000))
  const lines = [`A request takes ${(median(ms) / 1000).toFixed(1)}s at the median and ${(quantile(ms, 0.9) / 1000).toFixed(1)}s at the slowest tenth (${timed.length} requests).`]
  if (speeds.length >= 3) lines.push(`Output arrives at about ${Math.round(median(speeds))} tokens a second (between ${Math.round(quantile(speeds, 0.25))} and ${Math.round(quantile(speeds, 0.75))} for half of the requests; ${speeds.length} requests with at least 50 tokens and half a second).`)
  else lines.push('Output speed: not enough requests with at least 50 output tokens and half a second to say.')
  if (turns.length >= 3) lines.push(`A turn takes ${dur(median(turns.map(t => t.ms)))} at the median and ${dur(quantile(turns.map(t => t.ms), 0.9))} at the slowest tenth, tools included.`)
  lines.push("Timed by this computer's clock from when a request was sent to when its answer was complete: the wait for the first token is in it, so the true writing speed is somewhat higher.")

  return lines
}

// ------------------------------------------------------------ success, score, overhead, system prompt

export function successLines(decisions: readonly Decision[], turns: readonly TurnTag[]): string[] {
  const rated = decisions.filter(d => d.rating)
  const good = rated.filter(d => d.rating === 'good')
  const withCost = decisions.filter(d => d.outcome)
  const lines = [`Tasks you rated: ${good.length} good, ${rated.length - good.length} bad. Not rated: ${Math.max(0, Math.max(turns.length, decisions.length) - rated.length)} (unknown, counted as neither).`]
  if (good.length === 0) {
    lines.push('Cost per successful task: no task is rated good yet, so there is nothing to divide by. /usage-pro rate good|bad rates the last turn.')
  } else {
    const spent = rated.reduce((s, d) => s + (d.outcome?.usd ?? 0), 0)
    lines.push(`Cost per successful task: ${usd(spent / good.length)} (${usd(spent)} spent on the ${rated.length} rated tasks, bad ones included, over ${good.length} good ones).`)
  }
  lines.push(`${withCost.length} routed turns have a known cost. A rating is your own word; nothing here judges a result for you.`)

  return lines
}

export type ScoreFacts = { hit: number; requests: number; repeats: number; toolCalls: number; fails: number; turnUsd: number; baselineTurnUsd: number; coldUsd: number; spentUsd: number }

/** One figure built from parts that are each shown: no part is hidden in the sum. */
export function scoreLines(f: ScoreFacts): string[] {
  if (f.requests < 5) return [`An efficiency score needs five requests in this chat: ${f.requests} so far.`]
  const parts: [string, number, number, string][] = [
    ['Cache reuse', 40, Math.round(40 * Math.min(1, f.hit / 0.9)), `${Math.round(f.hit * 100)}% of prompt tokens read from the cache (90% earns all points)`],
    ['Cold starts', 20, Math.round(20 * (1 - Math.min(1, f.spentUsd > 0 ? (f.coldUsd / f.spentUsd) * 4 : 0))), `${usd(f.coldUsd)} of ${usd(f.spentUsd)} went on re-writing a cold cache (a quarter loses all points)`],
    ['Repeats and failures', 20, Math.round(20 * (1 - Math.min(1, f.toolCalls > 0 ? ((f.repeats + f.fails) / f.toolCalls) * 3 : 0))), `${f.repeats} repeated and ${f.fails} failed of ${f.toolCalls} tool calls (a third loses all points)`],
    [
      'Cost per turn',
      20,
      f.baselineTurnUsd > 0 ? Math.round(20 * Math.max(0, Math.min(1, 1.5 - f.turnUsd / (2 * f.baselineTurnUsd)))) : 10,
      f.baselineTurnUsd > 0 ? `${usd(f.turnUsd)} a turn against your usual ${usd(f.baselineTurnUsd)}` : 'no baseline of your own yet: half the points',
    ],
  ]

  return [
    `Efficiency in this chat: **${parts.reduce((s, p) => s + p[2], 0)} of 100**.`,
    ...parts.map(([name, max, got, why]) => `${name}: ${got} of ${max} · ${why}`),
    'A measure of waste, not of worth: a hard task that needed many requests scores lower and may still be the right way to spend them.',
  ]
}

export type Section = { id: string; tokens: number; scope: string }

/** The system prompt by section: names and sizes only. */
export function systemLines(sections: readonly Section[], model: string, ttl: '5m' | '1h'): string[] {
  if (sections.length === 0) return ['The system prompt has not been composed since this plugin loaded: it is measured at the next request.']
  const total = sections.reduce((s, x) => s + x.tokens, 0)
  const lines = [`The system prompt is about ${tok(total)} tokens in ${sections.length} sections: ${usd(contextCost(total, model, ttl).warm)} on every request while the cache is warm, ${usd(contextCost(total, model, ttl).cold)} when it is cold.`]
  for (const s of [...sections].sort((a, b) => b.tokens - a.tokens).slice(0, 12)) lines.push(`${s.id}: ≈ ${tok(s.tokens)} tokens (${total > 0 ? Math.round((s.tokens / total) * 100) : 0}%) · ${s.scope}`)
  if (sections.length > 12) lines.push(`…and ${sections.length - 12} smaller sections.`)
  lines.push('Sizes estimated from length; the text of a section is never kept or shown. Tool definitions are sent beside the system prompt and are not in this figure.')

  return lines
}

// ------------------------------------------------------------ a range of the transcripts

export type RangeSum = { total: Bucket; models: Map<string, Bucket>; projects: Map<string, Bucket>; days: Map<string, Bucket>; files: number }

/**
 * Sums the transcripts' hour rows over a range, a model and a project. A row
 * is one hour of one model in one chat, so a range is cut at whole hours: in
 * a time zone with a half-hour offset a day's edge is off by that half hour.
 */
export function sumRange(cache: ScanCache, f: Filter, projectOf?: (cwd: string) => string): RangeSum {
  // Without a naming of the caller's own, projects are told apart and named as the tabs do it.
  const names = projectOf ? undefined : projectNames(cache)
  const out: RangeSum = { total: emptyBucket(), models: new Map(), projects: new Map(), days: new Map(), files: 0 }
  const from = f.from === undefined ? -Infinity : Math.floor(f.from / HOUR)
  const to = f.to === undefined ? Infinity : Math.ceil(f.to / HOUR)
  const into = (map: Map<string, Bucket>, key: string): Bucket => {
    const b = map.get(key) ?? emptyBucket()
    map.set(key, b)

    return b
  }
  for (const [path, agg] of Object.entries(cache.files)) {
    const project = projectOf ? projectOf(agg.cwd) : (names?.projectLabel(names.folderOf(path, agg)) ?? 'unknown folder')
    if (f.project && !project.toLowerCase().includes(f.project)) continue
    if (f.projectExact !== undefined && project.toLowerCase() !== f.projectExact) continue
    let isUsed = false
    for (const r of agg.rows) {
      const hour = r[0] ?? 0
      if (hour < from || hour >= to) continue
      const model = agg.models[r[1] ?? 0] ?? ''
      if (f.model && !model.toLowerCase().includes(f.model)) continue
      const rates = ratesFor(model, hour * HOUR).rates
      isUsed = true
      addRow(out.total, r, rates)
      addRow(into(out.models, modelLabel(model)), r, rates)
      addRow(into(out.projects, project), r, rates)
      addRow(into(out.days, dayKey(hour * HOUR)), r, rates)
    }
    if (isUsed) out.files += 1
  }

  return out
}

const top = (map: Map<string, Bucket>, n: number): [string, Bucket][] => [...map].sort((a, b) => b[1].usd - a[1].usd).slice(0, n)

export function rangeLines(sum: RangeSum, f: Filter): string[] {
  if (f.errors.length > 0) return f.errors
  if (sum.total.req === 0) return [`No usage matches (${f.label}).`]
  const lines = [`**${f.label}**: ${usd(sum.total.usd)} · ${sum.total.req} requests · ${tok(sum.total.output)} tokens written · ${Math.round(hitOf(sum.total) * 100)}% of prompt tokens from the cache · ${sum.files} chat${sum.files === 1 ? '' : 's'} · ${sum.days.size} day${sum.days.size === 1 ? '' : 's'} with usage.`]
  for (const [label, b] of top(sum.models, 5)) lines.push(`Model ${label}: ${usd(b.usd)} · ${b.req} requests`)
  for (const [label, b] of top(sum.projects, 5)) lines.push(`Project ${label}: ${usd(b.usd)} · ${b.req} requests`)
  lines.push("From this computer's transcripts, in API prices. Both days named in a range are in it; a range is cut at whole hours. Filters: range= model= project=, all of which have to hold.")

  return lines
}

// ------------------------------------------------------------ export and reports

export type ExportOptions = { format: 'json' | 'csv'; by: 'day' | 'model' | 'project'; names: boolean }

export function parseExport(text: string): { options: ExportOptions; rest: string; isSave: boolean } {
  const words = text.trim().split(/\s+/).filter(Boolean)
  const options: ExportOptions = { format: 'json', by: 'day', names: false }
  const rest: string[] = []
  let isSave = false
  for (const w of words) {
    const l = w.toLowerCase()
    if (l === 'json' || l === 'csv') options.format = l
    else if (l === 'by=day' || l === 'by=model' || l === 'by=project') options.by = l.slice(3) as ExportOptions['by']
    else if (l === 'names=yes') options.names = true
    else if (l === 'names=no') options.names = false
    else if (l === 'save') isSave = true
    else rest.push(w)
  }

  return { options, rest: rest.join(' '), isSave }
}

const FIELDS = ['req', 'input', 'output', 'cacheRead', 'write5m', 'write1h', 'usd'] as const

/** The filter as a file names it: a project it was narrowed to is not named where names are left out. */
const fileLabel = (f: Filter, names: boolean): string => (names || !f.project ? f.label : f.label.replace(/(^|, )project \S+?(?=, |$)/g, '$1one project (name left out)'))

/** The filtered sums as a file's text. Project names go out as short hashes unless asked for by name. */
export function exportText(sum: RangeSum, f: Filter, o: ExportOptions, now: number): string {
  const map = o.by === 'model' ? sum.models : o.by === 'project' ? sum.projects : sum.days
  const key = (label: string): string => (o.by === 'project' && !o.names ? `project-${hash(label)}` : label)
  const rows = [...map].sort((a, b) => (o.by === 'day' ? a[0].localeCompare(b[0]) : b[1].usd - a[1].usd)).map(([label, b]) => ({ [o.by]: key(label), ...Object.fromEntries(FIELDS.map(k => [k, k === 'usd' ? Math.round(b.usd * 1e6) / 1e6 : b[k]])) }))
  if (o.format === 'csv') {
    const cell = (v: unknown): string => {
      const s = String(v)
      // A cell a spreadsheet would run as a formula is made plain text.
      const safe = /^[=+\-@\t\r]/.test(s) && typeof v !== 'number' ? `'${s}` : s

      return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe
    }

    return [[o.by, ...FIELDS].join(','), ...rows.map(r => [o.by, ...FIELDS].map(k => cell((r as Record<string, unknown>)[k])).join(','))].join('\n') + '\n'
  }

  return JSON.stringify({ kind: 'usage-pro-export', v: 1, at: new Date(now).toISOString(), filter: fileLabel(f, o.names), by: o.by, prices: 'API list prices, USD', projectNames: o.by === 'project' ? (o.names ? 'as on this computer' : 'hashed') : 'not included', rows }, null, 2) + '\n'
}

export const METRICS = ['total', 'models', 'projects', 'days', 'cache'] as const
export type Metric = (typeof METRICS)[number]

export function parseMetrics(text: string): { metrics: Metric[]; unknown: string[] } {
  const words = text.toLowerCase().split(/[\s,]+/).filter(Boolean)
  const metrics = METRICS.filter(m => words.includes(m))

  return { metrics: metrics.length > 0 ? [...metrics] : ['total', 'models', 'cache'], unknown: words.filter(w => !(METRICS as readonly string[]).includes(w)) }
}

/** A report to hand to someone else: only the parts chosen, and project names only when asked for. */
export function reportText(sum: RangeSum, f: Filter, metrics: readonly Metric[], names: boolean, now: number): string {
  const out = [`# Usage report: ${fileLabel(f, names)}`, '', `Made ${dayKey(now)} on this computer. Costs are API list prices in USD, not what a subscription charges.`, '']
  const table = (head: string, rows: [string, Bucket][]): void => {
    out.push(`| ${head} | Cost | Requests | Output tokens |`, '| --- | ---: | ---: | ---: |', ...rows.map(([label, b]) => `| ${label.replace(/\|/g, '/')} | ${usd(b.usd)} | ${b.req} | ${tok(b.output)} |`), '')
  }
  if (metrics.includes('total')) out.push(`**Total:** ${usd(sum.total.usd)} over ${sum.total.req} requests, ${sum.days.size} days with usage.`, '')
  if (metrics.includes('cache')) out.push(`**Cache:** ${Math.round(hitOf(sum.total) * 100)}% of prompt tokens were read from the cache, which saved about ${usd(sum.total.saved)}.`, '')
  if (metrics.includes('models')) table('Model', top(sum.models, 10))
  if (metrics.includes('projects')) table('Project', top(sum.projects, 10).map(([label, b], i) => [names ? label : `Project ${i + 1}`, b]))
  if (metrics.includes('days')) table('Day', [...sum.days].sort((a, b) => a[0].localeCompare(b[0])).slice(-31))

  return out.join('\n')
}

/** Whether a periodic summary is due: the period named has to be over and not yet reported. */
export function periodDue(kind: string, now: number, lastKey: string): { key: string; filter: string } | undefined {
  if (kind !== 'weekly' && kind !== 'monthly') return undefined
  const today = dayStart(now)
  if (kind === 'monthly') {
    const d = new Date(now)
    const first = localDay(d.getFullYear(), d.getMonth(), 1)
    const key = `m-${dayKey(first).slice(0, 7)}`

    return key === lastKey ? undefined : { key, filter: 'range=last-month' }
  }
  const monday = addDays(today, -((new Date(today).getDay() + 6) % 7))
  const from = addDays(monday, -7)
  const key = `w-${dayKey(from)}`

  return key === lastKey ? undefined : { key, filter: `range=${dayKey(from)}..${dayKey(addDays(monday, -1))}` }
}

/** The topics a person chose for their own dashboard, in their order; unknown names are named, not dropped silently. */
export function dashboardTopics(text: string, known: readonly string[]): { topics: string[]; unknown: string[] } {
  const words = text.toLowerCase().split(/[\s,;]+/).filter(Boolean)

  return { topics: words.filter(w => known.includes(w)).slice(0, 8), unknown: words.filter(w => !known.includes(w)) }
}
