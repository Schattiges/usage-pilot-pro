// Advice, what-ifs and the person's own rules: suggestions with their reason
// and their arithmetic, simulations that send nothing, rules and metrics the
// person writes, notes and a task list they keep. All of it is worked out on
// this computer from numbers already here; none of it acts by itself.

import type { Bloat, History, LimitWindow, Live, TurnTag } from '../types'
import { dayKey, daysBefore, dur, hash, tok, usd, windowName } from './fmt'
import { contextCost } from './pricing'

const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

// ------------------------------------------------------------ advice

export type AdviceFacts = {
  live: Live
  hist: History | null
  turns: readonly TurnTag[]
  now: number
  ttl: '5m' | '1h'
  isKeepWarmOn: boolean
  autopilot: string
  monthlyBudget: number
  repeats: number
  toolCalls: number
  gaps: readonly number[]
}

type Advice = { saves: number; text: string }

/**
 * Suggestions from what this chat and the history show, the largest saving
 * first. Each says what it rests on and what it would cost; a suggestion that
 * cannot name a saving is listed last and says so.
 */
export function adviceLines(f: AdviceFacts): string[] {
  const out: Advice[] = []
  const ctx = f.live.contextTokens ?? 0
  const perTurn = f.turns.length > 0 ? f.turns.reduce((s, t) => s + t.steps, 0) / f.turns.length : 4
  const cost = contextCost(ctx, f.live.model, f.ttl)
  const cold = cost.cold - cost.warm

  const misses = f.live.misses
  if (misses && misses.count >= 2 && !f.isKeepWarmOn) {
    const ping = cost.warm
    const breaks = f.gaps.filter(g => g > (f.ttl === '1h' ? HOUR : 5 * MINUTE)).length
    out.push({
      saves: Math.max(0, misses.usd - misses.count * ping * 2),
      text: `${misses.count} cold starts in this chat cost about ${usd(misses.usd)} extra. Keep-warm in smart mode pings only while a ping (${usd(ping)} here) is cheaper than the cold start it avoids (${usd(cold)} here)${breaks > 0 ? `; ${breaks} of your recorded breaks were longer than the cache lives` : ''}. /keepwarm on, or /usage-pro chat keepwarm on for this chat alone.`,
    })
  }
  if (ctx >= 120_000) {
    const small = contextCost(23_000, f.live.model, f.ttl).warm
    const perRequest = cost.warm - small
    out.push({
      saves: perRequest * perTurn * 10,
      text: `The context is ${tok(ctx)} tokens: each request re-reads it for ${usd(cost.warm)}. A handoff to a fresh chat would save about ${usd(perRequest)} a request, ${usd(perRequest * perTurn * 10)} over the next ten turns at your ${perTurn.toFixed(1)} requests a turn. /usage-pro context compares the ways.`,
    })
  }
  const prompt = f.live.tokens.input + f.live.tokens.cacheRead + f.live.tokens.cacheWrite
  const hit = prompt > 0 ? f.live.tokens.cacheRead / prompt : 1
  if (f.live.steps >= 8 && hit < 0.6) {
    out.push({ saves: 0, text: `Only ${Math.round(hit * 100)}% of this chat's prompt tokens came from the cache. Long breaks, a change of model or effort, or an edit early in the chat each write it anew: /usage-pro timeline shows which.` })
  }
  if (f.toolCalls >= 10 && f.repeats / f.toolCalls >= 0.15) {
    out.push({ saves: 0, text: `${f.repeats} of ${f.toolCalls} tool calls repeated an earlier one with the same input. /usage-pro retries lists them; telling Claude what it already read often stops it.` })
  }
  const heavy = f.turns.filter(t => t.steps >= 25).length
  if (heavy >= 2) out.push({ saves: 0, text: `${heavy} turns made 25 or more requests. Smaller tasks keep each turn's context and cost down: /usage-pro prompt <text> says whether a prompt holds several.` })
  if (f.autopilot === 'off' && f.hist && f.hist.models.length > 0) {
    const top = f.hist.models[0]
    const recent = f.hist.models.reduce((sum, m) => sum + m.usd, 0)
    if (top && recent > 0 && top.usd / recent > 0.9 && /opus|fable/i.test(top.label)) {
      out.push({ saves: 0, text: `${Math.round((top.usd / recent) * 100)}% of your usage in the last 30 days is on ${top.label}. Routing in shadow mode shows, without changing anything, which tasks it would have given a smaller model: set "Routing" to shadow, then /usage-pro routing savings.` })
    }
  }
  if (f.monthlyBudget > 0 && f.hist) {
    const d = new Date(f.now)
    const share = d.getDate() / new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()
    const used = f.hist.month.usd / f.monthlyBudget
    if (used > share * 1.25 && used > 0.3) out.push({ saves: 0, text: `${Math.round(used * 100)}% of the monthly budget is used with ${Math.round(share * 100)}% of the month gone. /usage-pro pace shows where it lands.` })
  }
  for (const w of f.live.rateLimits) {
    if (!w.isAwaiting && w.percentUsed >= 80) out.push({ saves: 0, text: `${windowName(w.kind)} is at ${Math.round(w.percentUsed)}%. /usage-pro when says whether a large task is better started now or after the reset.` })
  }
  if (out.length === 0) return ['Nothing stands out: no cold starts to speak of, a context of ordinary size, and budgets and limits with room. /usage-pro score has the figures.']
  const ranked = out.sort((a, b) => b.saves - a.saves)

  return [
    ...ranked.map((a, i) => `${i + 1}. ${a.text}`),
    'Suggestions from numbers on this computer, in API prices; the savings are estimates. Nothing here is turned on for you.',
  ]
}

// ------------------------------------------------------------ where to go on, and when

/** Whether to go on here, in a fresh chat, or pick up what the last chat left: by cost, with the reason. */
export function whereLines(ctx: number, model: string, ttl: '5m' | '1h', isWarm: boolean, handoffAgeMs: number | undefined, turnsLeft: number, stepsPerTurn: number): string[] {
  const here = contextCost(ctx, model, ttl)
  const fresh = contextCost(23_000, model, ttl)
  const requests = Math.max(1, Math.round(turnsLeft * stepsPerTurn))
  const stay = (isWarm ? 0 : here.cold - here.warm) + requests * here.warm
  const move = fresh.cold + requests * fresh.warm
  const lines = [
    `Going on here: about ${usd(stay)} for the next ${turnsLeft} turns (${tok(ctx)} tokens re-read ${requests} times${isWarm ? '' : `, and the cache is cold: ${usd(here.cold - here.warm)} to write it again`}).`,
    `A fresh chat: about ${usd(move)} for the same turns, starting from about 23k tokens. It knows only what you tell it or a handoff carries.`,
  ]
  if (handoffAgeMs !== undefined) lines.push(`The last chat in this folder left a handoff ${dur(handoffAgeMs)} ago: /handoff-load puts it into a fresh chat's prompt.`)
  lines.push(
    ctx < 40_000
      ? 'Suggestion: stay here. The context is small, so a fresh chat saves little and loses what this one knows.'
      : stay > move * 1.5
        ? `Suggestion: a fresh chat${handoffAgeMs === undefined ? ' with a handoff (/handoff)' : ''}. It costs about ${usd(stay - move)} less over these turns${isWarm ? '' : ', and the cold cache has to be paid either way'}.`
        : 'Suggestion: stay here. The difference is small against what a fresh chat would have to be told again.',
  )
  lines.push('By cost alone, in API prices. Whether the next task needs what this chat knows is yours to judge.')

  return lines
}

/** Whether a task is better started now or after a limit resets. Advice: nothing is scheduled. */
export function whenLines(limits: readonly LimitWindow[], now: number, reservePercent: number, taskPercent: number): string[] {
  const live = limits.filter(w => !w.isAwaiting && w.resetsAt)
  if (live.length === 0) return ['The app reports no limit with a reset time, so there is nothing to time a task by. Start whenever you like.']
  const lines: string[] = []
  let wait: { until: number; name: string } | undefined
  for (const w of live) {
    const resets = Date.parse(w.resetsAt ?? '')
    const room = Math.max(0, 100 - reservePercent - w.percentUsed)
    const fits = taskPercent <= room
    lines.push(`${windowName(w.kind)}: ${Math.round(w.percentUsed)}% used, ${Math.round(room)}% room${reservePercent > 0 ? ` (with your ${reservePercent}% reserve)` : ''}, resets in ${dur(Math.max(0, resets - now))}${fits ? '' : `: a task of about ${taskPercent}% does not fit`}.`)
    if (!fits && (!wait || resets > wait.until)) wait = { until: resets, name: windowName(w.kind) }
  }
  lines.push(
    wait
      ? `Suggestion: wait for the ${wait.name.toLowerCase()} to reset, in ${dur(Math.max(0, wait.until - now))} (${dayKey(wait.until)}). Started now, the task would likely stop part way.`
      : `Suggestion: start now. A task of about ${taskPercent}% of a window fits every limit.`,
  )
  lines.push(`The size of the task is your figure (/usage-pro when <percent>); ${taskPercent}% is assumed. The limits are as the app last reported them. Nothing is scheduled or held back for you.`)

  return lines
}

// ------------------------------------------------------------ simulation and backtest

export type WarmRun = { name: string; usd: number; pings: number; colds: number }

/**
 * What a list of breaks would have cost under each keep-warm policy, with no
 * request sent. A break longer than the cache lives ends cold unless pings
 * bridged it; `smart` pings only while the pings so far cost less than the
 * cold start, and never past `maxIdle`.
 */
export function simulateWarm(gaps: readonly number[], ctx: number, model: string, ttl: '5m' | '1h', maxIdleMs: number): WarmRun[] {
  const life = ttl === '1h' ? HOUR : 5 * MINUTE
  const step = ttl === '1h' ? 56 * MINUTE : 3.75 * MINUTE
  const c = contextCost(ctx, model, ttl)
  const ping = c.warm
  const cold = c.cold - c.warm
  const off: WarmRun = { name: 'off', usd: 0, pings: 0, colds: 0 }
  const always: WarmRun = { name: 'always', usd: 0, pings: 0, colds: 0 }
  const smart: WarmRun = { name: 'smart', usd: 0, pings: 0, colds: 0 }
  for (const gap of gaps) {
    // A policy cannot see the return coming: it pings about every `step` of a break, a short one included.
    const cap = Math.floor(maxIdleMs / step)
    const during = Math.min(Math.floor(gap / step), cap)
    const worth = Math.max(0, Math.floor(cold / Math.max(ping, 1e-9)))
    if (gap <= life) {
      always.pings += during
      always.usd += during * ping
      smart.pings += Math.min(during, worth)
      smart.usd += Math.min(during, worth) * ping
      continue
    }
    off.colds += 1
    off.usd += cold
    const needed = Math.ceil((gap - life) / step)
    const sent = Math.max(Math.min(needed, cap), during)
    always.pings += sent
    always.usd += sent * ping + (sent < needed ? cold : 0)
    always.colds += sent < needed ? 1 : 0
    // Smart stops once the pings would cost more than the cold start they are meant to avoid.
    const tried = Math.min(sent, worth)
    smart.pings += tried
    smart.usd += tried * ping + (tried < needed ? cold : 0)
    smart.colds += tried < needed ? 1 : 0
  }

  return [off, always, smart]
}

export function simulateLines(gaps: readonly number[], ctx: number, model: string, ttl: '5m' | '1h', maxIdleMs: number, source: string): string[] {
  if (gaps.length === 0) return ['No breaks to run: give some (/usage-pro simulate 10m 20m 2h) or let the plugin record your own first.']
  if (ctx < 20_000) return [`The context is ${tok(ctx)} tokens: too small for a cold start to cost anything worth keeping warm for.`]
  const runs = simulateWarm(gaps, ctx, model, ttl, maxIdleMs)
  const best = [...runs].sort((a, b) => a.usd - b.usd)[0]
  const long = gaps.filter(g => g > (ttl === '1h' ? HOUR : 5 * MINUTE)).length

  return [
    `${gaps.length} breaks (${source}), ${long} of them longer than the cache lives (${ttl}), with a context of ${tok(ctx)} tokens:`,
    ...runs.map(r => `${r.name === best?.name ? '**' : ''}${r.name}${r.name === best?.name ? '**' : ''}: ${usd(r.usd)} · ${r.pings} pings · ${r.colds} cold start${r.colds === 1 ? '' : 's'}`),
    `A simulation at list prices with the context held at this size; nothing was sent. Keep-warm stops ${dur(maxIdleMs)} into a break here, as set.`,
  ]
}

/** A break length from words: `90s`, `10m`, `2h`. */
export function parseGaps(text: string): { gaps: number[]; errors: string[] } {
  const gaps: number[] = []
  const errors: string[] = []
  for (const word of text.trim().split(/[\s,]+/).filter(Boolean)) {
    const m = /^(\d+(?:\.\d+)?)(s|m|h)$/i.exec(word)
    if (!m) errors.push(`"${word}" is no length: use 90s, 10m or 2h`)
    else gaps.push(Number(m[1]) * (m[2]?.toLowerCase() === 'h' ? HOUR : m[2]?.toLowerCase() === 'm' ? MINUTE : 1_000))
  }

  return { gaps: gaps.slice(0, 200), errors }
}

// ------------------------------------------------------------ the person's own metrics and rules

export const VARIABLES = ['session_usd', 'today_usd', 'month_usd', 'context_tokens', 'context_percent', 'limit_5h', 'limit_7d', 'turn_usd', 'turn_requests', 'cache_hit', 'requests'] as const

export type Scope = Record<string, number>

type Node = { kind: 'num'; value: number } | { kind: 'var'; name: string } | { kind: 'op'; op: string; a: Node; b: Node } | { kind: 'neg'; a: Node }

/**
 * Reads an arithmetic expression: numbers, names, + - * / and brackets. No
 * call, no property, no string: there is nothing in it that could run code.
 */
export function parseExpr(text: string, names: readonly string[]): { node?: Node; error?: string } {
  if (text.length > 200) return { error: 'the expression is over 200 characters' }
  const tokens = text.match(/\d+(?:\.\d+)?|[A-Za-z_][A-Za-z0-9_]*|[-+*/()]|\S/g) ?? []
  let at = 0
  let depth = 0
  const fail = (why: string): never => {
    throw new Error(why)
  }
  const primary = (): Node => {
    const t = tokens[at++]
    if (t === undefined) return fail('the expression ends early')
    if (/^\d/.test(t)) return { kind: 'num', value: Number(t) }
    if (t === '-') return { kind: 'neg', a: primary() }
    if (t === '(') {
      if (++depth > 20) fail('brackets are nested too deep')
      const inner = sum()
      if (tokens[at++] !== ')') fail('a bracket is not closed')
      depth -= 1

      return inner
    }
    if (/^[A-Za-z_]/.test(t)) return names.includes(t) ? { kind: 'var', name: t } : fail(`"${t}" is no figure: ${names.join(', ')} are`)

    return fail(`"${t}" is not part of an expression`)
  }
  const product = (): Node => {
    let a = primary()
    while (tokens[at] === '*' || tokens[at] === '/') a = { kind: 'op', op: tokens[at++] ?? '*', a, b: primary() }

    return a
  }
  const sum = (): Node => {
    let a = product()
    while (tokens[at] === '+' || tokens[at] === '-') a = { kind: 'op', op: tokens[at++] ?? '+', a, b: product() }

    return a
  }
  try {
    const node = sum()
    if (at < tokens.length) return { error: `"${tokens[at] ?? ''}" is left over` }

    return { node }
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'not an expression' }
  }
}

export function evalExpr(node: Node, scope: Scope): number {
  if (node.kind === 'num') return node.value
  if (node.kind === 'var') return scope[node.name] ?? 0
  if (node.kind === 'neg') return -evalExpr(node.a, scope)
  const a = evalExpr(node.a, scope)
  const b = evalExpr(node.b, scope)
  if (node.op === '+') return a + b
  if (node.op === '-') return a - b
  if (node.op === '*') return a * b

  // A division by nothing gives nothing, not an error or infinity.
  return b === 0 ? 0 : a / b
}

export type Metric = { name: string; text: string; node: Node }

/** The person's own figures: `name = expression; name2 = …`. A later one may use an earlier one. */
export function parseMetrics(text: string): { metrics: Metric[]; errors: string[] } {
  const metrics: Metric[] = []
  const errors: string[] = []
  for (const part of text.split(/[;\n]+/).map(s => s.trim()).filter(Boolean).slice(0, 12)) {
    const at = part.indexOf('=')
    const name = part.slice(0, Math.max(0, at)).trim()
    if (at < 1 || !/^[a-z][a-z0-9_]{0,30}$/.test(name)) {
      errors.push(`"${part.slice(0, 40)}" is not name = expression (a name is lowercase letters, digits and _)`)
      continue
    }
    if ((VARIABLES as readonly string[]).includes(name) || metrics.some(m => m.name === name)) {
      errors.push(`"${name}" is taken already`)
      continue
    }
    const got = parseExpr(part.slice(at + 1).trim(), [...VARIABLES, ...metrics.map(m => m.name)])
    if (!got.node) errors.push(`${name}: ${got.error ?? 'not an expression'}`)
    else metrics.push({ name, text: part.slice(at + 1).trim(), node: got.node })
  }

  return { metrics, errors }
}

/** The built-in figures with the person's own worked out on top, in the order they were written. */
export function withMetrics(scope: Scope, metrics: readonly Metric[]): Scope {
  const out = { ...scope }
  for (const m of metrics) {
    const value = evalExpr(m.node, out)
    out[m.name] = Number.isFinite(value) ? value : 0
  }

  return out
}

export type Rule = { text: string; left: Node; op: string; right: Node; say: string }

const OPS = ['>=', '<=', '>', '<'] as const

/**
 * The person's own rules: `when <expression> >= <expression> say <text>`. A
 * rule can only say something: it changes no setting and sends nothing.
 */
export function parseRules(text: string, metrics: readonly Metric[]): { rules: Rule[]; errors: string[] } {
  const rules: Rule[] = []
  const errors: string[] = []
  const names = [...VARIABLES, ...metrics.map(m => m.name)]
  for (const part of text.split(/[;\n]+/).map(s => s.trim()).filter(Boolean).slice(0, 12)) {
    const m = /^when\s+(.+?)\s+say\s+(.+)$/i.exec(part)
    const op = m ? OPS.find(o => (m[1] ?? '').includes(o)) : undefined
    if (!m || !op) {
      errors.push(`"${part.slice(0, 50)}" is not: when <figure> >= <number> say <text>`)
      continue
    }
    const [l = '', r = ''] = (m[1] ?? '').split(op)
    const left = parseExpr(l.trim(), names)
    const right = parseExpr(r.trim(), names)
    if (!left.node || !right.node) errors.push(`"${part.slice(0, 50)}": ${left.error ?? right.error ?? 'not an expression'}`)
    else rules.push({ text: (m[1] ?? '').trim(), left: left.node, op, right: right.node, say: (m[2] ?? '').replace(/[\u0000-\u001f]/g, ' ').slice(0, 160) })
  }

  return { rules, errors }
}

export function ruleHolds(rule: Rule, scope: Scope): boolean {
  const a = evalExpr(rule.left, scope)
  const b = evalExpr(rule.right, scope)

  return rule.op === '>=' ? a >= b : rule.op === '<=' ? a <= b : rule.op === '>' ? a > b : a < b
}

const shown = (n: number): string => (Number.isInteger(n) ? String(n) : n.toFixed(Math.abs(n) < 10 ? 3 : 1))

export function ruleLines(rules: readonly Rule[], metrics: readonly Metric[], scope: Scope, errors: readonly string[]): string[] {
  const full = withMetrics(scope, metrics)
  const lines: string[] = []
  for (const m of metrics) lines.push(`${m.name} = ${m.text} → ${shown(full[m.name] ?? 0)}`)
  for (const r of rules) lines.push(`when ${r.text}: ${ruleHolds(r, full) ? 'holds now' : 'does not hold now'} (${shown(evalExpr(r.left, full))} ${r.op} ${shown(evalExpr(r.right, full))}) · says "${r.say}"`)
  for (const e of errors) lines.push(`Not understood and left out: ${e}.`)
  if (lines.length === 0) return ['No rule or metric of your own is set. The settings "Own metrics" (name = expression) and "Own rules" (when <figure> >= <number> say <text>) take them.', `Figures to use: ${VARIABLES.join(', ')}.`]
  lines.push(`Figures to use: ${VARIABLES.join(', ')}. A rule can only say something, once a chat while it holds; it changes nothing.`)

  return lines
}

// ------------------------------------------------------------ notes, a task list, duplicates

export type Note = { at: number; text: string; src?: string }

export function asNotes(held: unknown): Note[] {
  return Array.isArray(held) ? (held as Note[]).filter(n => n && Number.isFinite(n.at) && typeof n.text === 'string' && n.text).slice(-40) : []
}

export function noteLines(notes: readonly Note[], project: string, now: number): string[] {
  if (notes.length === 0) return [`No note is kept for ${project}. /usage-pro note add <text> keeps one on this computer; nothing is kept unless you add it.`]

  return [
    ...notes.map((n, i) => `${i + 1}. ${n.text}${n.src ? ` (source: ${n.src})` : ''} · ${dayKey(n.at)}${now - n.at > 90 * DAY ? ', over 90 days old: check it still holds' : ''}`),
    `Kept for ${project} on this computer only, with likely credentials taken out. /usage-pro note use puts them in the prompt; /usage-pro note delete <number> removes one; /usage-pro note clear removes all.`,
  ]
}

export type Task = { at: number; text: string; priority: number }

export function asTasks(held: unknown): Task[] {
  return Array.isArray(held) ? (held as Task[]).filter(t => t && Number.isFinite(t.at) && typeof t.text === 'string' && t.text).slice(0, 30) : []
}

/** The list in the order it would be worked: higher priority first, then older first. */
export const ordered = (tasks: readonly Task[]): Task[] => [...tasks].sort((a, b) => b.priority - a.priority || a.at - b.at)

export function queueLines(tasks: readonly Task[]): string[] {
  if (tasks.length === 0) return ['The task list is empty. /usage-pro queue add <text> adds one; add !! in front for a higher priority.']

  return [
    ...ordered(tasks).map((t, i) => `${i + 1}. ${t.priority > 0 ? `${'!'.repeat(Math.min(3, t.priority))} ` : ''}${t.text} · added ${dayKey(t.at)}`),
    'Your own list, kept on this computer. /usage-pro queue next puts the first into the prompt and takes it off the list; /usage-pro queue done <number> drops one. Nothing is sent by itself.',
  ]
}

/**
 * A fingerprint of a text: 32 bits from its word triples, alike for texts
 * that are alike. The text cannot be read back from it, and it is all that
 * is kept of a prompt for spotting the same task again.
 */
export function fingerprint(text: string): number {
  const words = text.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean)
  if (words.length < 3) return 0
  const votes = new Array<number>(32).fill(0)
  for (let i = 0; i + 2 < words.length; i++) {
    const h = Number.parseInt(hash(`${words[i]} ${words[i + 1]} ${words[i + 2]}`).slice(0, 8), 16)
    for (let bit = 0; bit < 32; bit++) votes[bit] = (votes[bit] ?? 0) + ((h >>> bit) & 1 ? 1 : -1)
  }
  let out = 0
  for (let bit = 0; bit < 32; bit++) if ((votes[bit] ?? 0) > 0) out |= 1 << bit

  return out >>> 0
}

export const distance = (a: number, b: number): number => {
  let x = (a ^ b) >>> 0
  let n = 0
  while (x) {
    n += x & 1
    x >>>= 1
  }

  return n
}

export type Seen = { at: number; fp: number; chars: number; usd?: number }

export function asSeen(held: unknown): Seen[] {
  return Array.isArray(held) ? (held as Seen[]).filter(s => s && Number.isFinite(s.at) && Number.isFinite(s.fp)).slice(-100) : []
}

/** An earlier prompt that looks like this one: nearly the same fingerprint and length, within two weeks. */
export function duplicateOf(seen: readonly Seen[], fp: number, chars: number, now: number): Seen | undefined {
  if (fp === 0) return undefined

  return [...seen].reverse().find(s => now - s.at <= 14 * DAY && now - s.at > 30_000 && distance(s.fp, fp) <= 3 && Math.abs(s.chars - chars) <= Math.max(20, chars * 0.2))
}

// ------------------------------------------------------------ progress and forecast

export type Progress = { total: number; done: number; startedAt: number; usdAtStart: number }

export function progressLines(p: Progress | undefined, spentUsd: number, now: number): string[] {
  if (!p) return ['No milestones are set for this task. /usage-pro progress set <number> says how many it has; /usage-pro progress done [number] marks them off.']
  const share = p.total > 0 ? p.done / p.total : 0
  const spent = Math.max(0, spentUsd - p.usdAtStart)
  const lines = [`${p.done} of ${p.total} milestones done (${Math.round(share * 100)}%), ${usd(spent)} and ${dur(now - p.startedAt)} so far.`]
  if (p.done === 0) lines.push('No milestone is done yet, so there is nothing to project from.')
  else if (p.done >= p.total) lines.push('All milestones are done.')
  else {
    const each = spent / p.done
    const left = p.total - p.done
    // Milestones are rarely alike: the range is half to double the pace so far, and wider with less done.
    const spread = p.done >= 3 ? 1.5 : 2
    lines.push(`At the pace so far the rest costs about ${usd(each * left)} (between ${usd((each * left) / spread)} and ${usd(each * left * spread)}), and takes about ${dur(((now - p.startedAt) / p.done) * left)}.`)
  }
  lines.push('The milestones are your own count; the projection assumes the rest are like the ones done.')

  return lines
}

/** A project's next thirty days from its own recent days, with a range. */
export function forecastLines(days: ReadonlyMap<string, { usd: number }>, project: string, now: number, budget: number): string[] {
  const recent: number[] = []
  // Calendar days, not 24-hour steps: a change of clock never skips or repeats a day.
  for (let i = 1; i <= 30; i++) recent.push(days.get(dayKey(daysBefore(now, i)))?.usd ?? 0)
  const active = recent.filter(x => x > 0)
  if (active.length < 5) return [`${project}: ${active.length} day${active.length === 1 ? '' : 's'} with usage in the last 30. A forecast needs five.`]
  const total = recent.reduce((s, x) => s + x, 0)
  const sorted = [...active].sort((a, b) => a - b)
  const q = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? 0
  // A few heavy days can put the total outside what usual days add up to: the range always holds it.
  const lines = [
    `${project}: ${usd(total)} over the last 30 days, on ${active.length} of them (${usd(q(0.5))} on a usual day of work, half of the days between ${usd(q(0.25))} and ${usd(q(0.75))}).`,
    `The next 30 days at that pace: about ${usd(total)} (between ${usd(Math.min(total, q(0.25) * active.length))} and ${usd(Math.max(total, q(0.75) * active.length))}).`,
  ]
  if (budget > 0) lines.push(total > budget ? `That is over the project's budget of ${usd(budget)} a month.` : `That is ${Math.round((total / budget) * 100)}% of the project's budget of ${usd(budget)} a month.`)
  lines.push('A forecast from this project\'s own days on this computer, in API prices: it knows nothing of what you plan.')

  return lines
}

// ------------------------------------------------------------ what is learned, what the app can do, the log

export type Learned = { name: string; key: string; count: number; what: string }

export function learningLines(items: readonly Learned[]): string[] {
  return [
    ...items.map(x => `${x.name}: ${x.count} ${x.what}${x.count === 0 ? '' : ` · /usage-pro learning reset ${x.key}`}`),
    'Each is numbers kept on this computer; none holds a prompt. A reset drops what was learned and nothing else: your usage history and your settings stay. /usage-pro learning reset all drops all of it.',
  ]
}

export type Capability = { name: string; state: 'yes' | 'no' | 'unknown'; note: string }

export function capabilityLines(list: readonly Capability[]): string[] {
  return [
    ...list.map(c => `${c.name}: ${c.state === 'yes' ? 'available' : c.state === 'no' ? 'not available here' : 'not seen yet'} · ${c.note}`),
    'Found out by use in this chat, not assumed. Where something is not available the plugin falls back as each line says.',
  ]
}

/** One line of the local log: when, how bad, which part, which kind of failure, and a message with nothing private in it. */
export type LogEntry = { at: number; level: 'info' | 'warn' | 'error'; area: string; code: string; msg: string; s: string }

export function asLog(held: unknown): LogEntry[] {
  return Array.isArray(held) ? (held as LogEntry[]).filter(e => e && Number.isFinite(e.at) && typeof e.msg === 'string').slice(-100) : []
}

/** The kind of a failure, from its text: what decides whether trying again can help. */
export function classify(message: string): { code: string; isTransient: boolean } {
  const m = message.toLowerCase()
  // A status counts only as a number of its own ("at position 512" is no server error), and a parser's
  // "unexpected token" is a damaged file, not a refused credential.
  if (/not reachable|timed? ?out|econnreset|network|(?<!position |line |column |offset )\b(?:5\d\d|429)\b|rate limit|ebusy|elocked|changed by another session/.test(m)) return { code: 'transient', isTransient: true }
  if (/json|parse|unexpected token|damaged/.test(m)) return { code: 'format', isTransient: false }
  if (/\b(?:401|403)\b|permission|eacces|eperm|denied|token|bad credentials/.test(m)) return { code: 'permission', isTransient: false }
  if (/enoent|not found|\b404\b|gone/.test(m)) return { code: 'missing', isTransient: false }
  if (/full|quota|enospc|too large|over 4/.test(m)) return { code: 'full', isTransient: false }
  if (/not a |format|version/.test(m)) return { code: 'format', isTransient: false }

  return { code: 'unknown', isTransient: false }
}

export function logLines(log: readonly LogEntry[]): string[] {
  if (log.length === 0) return ['The log is empty: nothing has failed.']

  return [
    ...log.slice(-25).reverse().map(e => `${dayKey(e.at)} ${new Date(e.at).toTimeString().slice(0, 8)} · ${e.level} · ${e.area}/${e.code} · ${e.msg} · chat ${e.s || '?'}`),
    `The newest ${Math.min(25, log.length)} of ${log.length} kept (100 at most), on this computer only. Paths, names and likely credentials are taken out before a line is kept. /usage-diagnostics log clear empties it.`,
  ]
}

/** The context as a two-level map: each kind of content with the items that make it up. Sizes, not text. */
export function contextMapLines(bloat: Bloat | null): string[] {
  if (!bloat) return ['The context has not been measured yet: open the Context tab and press Measure.']
  const lines = [`The context of ${tok(bloat.total)} tokens, measured ${dayKey(bloat.at)}:`]
  for (const k of [...bloat.kinds].sort((a, b) => b.tokens - a.tokens)) {
    lines.push(`${k.kind}: ${tok(k.tokens)} tokens in ${k.count} part${k.count === 1 ? '' : 's'} (${bloat.total > 0 ? Math.round((k.tokens / bloat.total) * 100) : 0}%)`)
    for (const item of bloat.items.filter(i => i.kind === k.kind).slice(0, 4)) lines.push(`  └ ${item.label.slice(0, 70)}: ${tok(item.tokens)}`)
  }
  lines.push('What depends on what is not recorded by the app, so this shows what the context is made of, not why each part is there.')

  return lines.slice(0, 40)
}
