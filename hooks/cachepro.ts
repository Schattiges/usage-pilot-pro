// What Usage Pilot Pro says about the prompt cache beyond the timer: a time axis of
// what happened to it, how much of each prompt was reused, what it saved net
// of the pings that kept it, how sure each statement is, what a model switch
// would cost, and one score that sums it up. Arithmetic only.

import type { CacheEvent, History, Live } from '../types'
import { clock, dur, tok, usd } from './fmt'
import { contextCost, modelLabel } from './pricing'

/**
 * How much of a prompt came from the cache, by the provider's own counters:
 * `full` (read, nothing written), `partial` (a prefix read, the rest written),
 * `cold` (nothing read, the prompt written) or `none` (no cache counter at
 * all: a prompt too small to cache, or a source that reports none).
 */
export function reuseOf(read: number, write: number): CacheEvent['kind'] {
  if (read > 0) return write > Math.max(2_000, read * 0.05) ? 'partial' : 'full'

  return write > 0 ? 'cold' : 'none'
}

export function withEvent(log: readonly CacheEvent[] | undefined, event: CacheEvent): CacheEvent[] {
  return [...(log ?? []), event].slice(-40)
}

const NAMES: Record<string, string> = {
  full: 'read from the cache',
  partial: 'part read, part written',
  cold: 'cold: written anew',
  none: 'no cache used',
  ping: 'keep-warm ping',
  model: 'model changed',
}

/** The latest cache events on one time axis, oldest first, ending with when it runs out. */
export function timelineLines(live: Live, now: number): string[] {
  const log = live.cacheLog ?? []
  if (log.length === 0) return ['No request in this chat has been seen yet.']
  const lines = log.slice(-16).map(ev => {
    const what =
      ev.kind === 'model'
        ? `model changed to ${modelLabel(ev.model ?? '')}`
        : `${NAMES[ev.kind] ?? ev.kind}${ev.read + ev.write > 0 ? ` (read ${tok(ev.read)}, wrote ${tok(ev.write)})` : ''}`

    return `${clock(ev.at)} · ${what}`
  })
  if (live.lastRefreshAt > 0) {
    const ends = live.lastRefreshAt + live.ttlMs
    const how = live.refreshSource === 'host' ? 'reported by the app' : 'inferred from the last request that used it'
    lines.push(ends > now ? `${clock(ends)} · the cache runs out, in ${dur(ends - now)} (${how})` : `${clock(ends)} · the cache ran out, ${dur(now - ends)} ago (${how})`)
  }

  return lines
}

/** How often a prompt was reused in full, in part, or not at all. */
export function reuseLines(log: readonly CacheEvent[] | undefined): string[] {
  const steps = (log ?? []).filter(ev => ev.kind !== 'ping' && ev.kind !== 'model')
  if (steps.length === 0) return ['Reuse: no request seen yet.']
  const n = (kind: string) => steps.filter(ev => ev.kind === kind).length
  const read = steps.reduce((s, ev) => s + ev.read, 0)
  const write = steps.reduce((s, ev) => s + ev.write, 0)

  return [
    `Of the last ${steps.length} requests: ${n('full')} read the prompt from the cache in full, ${n('partial')} in part, ${n('cold')} wrote it anew, ${n('none')} used no cache.`,
    `Together they read ${tok(read)} from the cache and wrote ${tok(write)} to it. Counted from the provider's own token figures.`,
  ]
}

/** What the cache saved, less what keeping it warm cost. */
export function netSavings(live: Live): { gross: number; pings: number; cold: number; net: number } {
  const cold = live.misses?.usd ?? 0

  return { gross: live.savedUsd, pings: live.warm.usd, cold, net: live.savedUsd - live.warm.usd }
}

export function netLines(live: Live): string[] {
  const n = netSavings(live)

  return [
    `Gross: cache reads cost ${usd(n.gross)} less than the same tokens as fresh input (the counterfactual: every request sends its whole prompt uncached).`,
    `Keep-warm pings cost ${usd(n.pings)}, so the net is ${n.net < 0 ? '−' : ''}${usd(Math.abs(n.net))}. Cold starts cost ${usd(n.cold)} extra on top (${live.misses?.count ?? 0} of them).`,
    'The saving is measured from token counts at list prices. Whether a ping avoided a cold start cannot be measured, only that it was sent while the policy expected it to pay.',
  ]
}

/** How strong the evidence is behind each thing said of the cache. */
export function confidenceLines(live: Live): string[] {
  const clockOf =
    live.refreshSource === 'host'
      ? 'reported: the app names the expiry'
      : live.refreshSource === 'observed'
        ? 'inferred: counted from the last request of this chat that read or wrote the cache'
        : live.refreshSource === 'resumed'
          ? 'inferred, weaker: taken from the transcript of a chat picked up again'
          : 'unknown: no request has touched the cache yet'
  const miss = live.lastMiss
  const cause = !miss
    ? 'no cold start seen'
    : live.hostCache?.causes && live.hostCache.causes.length > 0
      ? `reported by the app: ${live.hostCache.causes.join(', ')}`
      : `inferred from what changed before it: ${miss.cause ?? 'unknown'}`

  return [
    `Timer: ${clockOf}.`,
    `Lifetime (${live.ttlLabel}): ${live.ttlSource}.`,
    `Hits and misses: measured, from each request's cache-read and cache-write token counts.`,
    `Cause of the last cold start: ${cause}.`,
    `Warm right now: ${live.hostCache ? (live.hostCache.isWarm ? 'reported warm by the app' : 'reported cold by the app') : 'inferred from the timer; the provider may drop a cache early'}.`,
  ]
}

/** What changing the model now would cost: the new model has no cache of this chat. */
export function switchLines(live: Live, isWarm: boolean, models: readonly string[]): string[] {
  const ctx = live.contextTokens ?? 0
  if (ctx < 1_000) return ['The context is too small for a model switch to matter for the cache.']
  const ttl = live.ttlLabel === '1h' ? '1h' : '5m'
  const here = contextCost(ctx, live.model, ttl)
  const stay = isWarm ? here.warm : here.cold
  const lines = [`Staying on ${modelLabel(live.model)}: the next request ${isWarm ? 'reads' : 're-writes'} ${tok(ctx)} tokens for about ${usd(stay)}.`]
  for (const model of models) {
    if (modelLabel(model) === modelLabel(live.model)) continue
    const there = contextCost(ctx, model, ttl)
    const diff = there.cold - stay
    lines.push(
      `Switching to ${modelLabel(model)}: its cache is empty, so the context is written anew for about ${usd(there.cold)} (${diff >= 0 ? '+' : '−'}${usd(Math.abs(diff))} on the first request), then ${usd(there.warm)} a request while warm.`,
    )
  }
  lines.push('A switch pays only if the cheaper requests after it make up for the first one. Estimates at list prices.')

  return lines
}

export type Health = { score: number; parts: string[] }

/** One number from 0 to 100, and what it is made of. */
export function health(live: Live, hist: History | null): Health | undefined {
  const t = live.tokens
  const prompt = t.cacheRead + t.cacheWrite + t.input
  if (live.steps < 3 || prompt <= 0) return undefined
  const hit = t.cacheRead / prompt
  const steps = (live.cacheLog ?? []).filter(ev => ev.kind !== 'ping' && ev.kind !== 'model')
  const cold = steps.length > 0 ? steps.filter(ev => ev.kind === 'cold').length / steps.length : 0
  const n = netSavings(live)
  const sure = live.refreshSource === 'host' ? 1 : live.refreshSource === 'observed' ? 0.7 : 0.4
  const pay = n.gross <= 0 ? 0 : Math.max(0, Math.min(1, n.net / n.gross))
  const score = Math.round(50 * hit + 25 * (1 - cold) + 15 * pay + 10 * sure)
  const month = hist && hist.month.cacheRead + hist.month.write5m + hist.month.write1h + hist.month.input > 0 ? hist.month.cacheRead / (hist.month.cacheRead + hist.month.write5m + hist.month.write1h + hist.month.input) : undefined

  return {
    score,
    parts: [
      `Hit rate ${Math.round(hit * 100)}% of prompt tokens read from the cache: ${Math.round(50 * hit)} of 50.` + (month !== undefined ? ` (This month overall: ${Math.round(month * 100)}%.)` : ''),
      `Cold starts on ${Math.round(cold * 100)}% of recent requests: ${Math.round(25 * (1 - cold))} of 25.`,
      `Net of ping costs the cache keeps ${Math.round(pay * 100)}% of what it saves: ${Math.round(15 * pay)} of 15.`,
      `Evidence for the timer (${live.refreshSource ?? 'none'}): ${Math.round(10 * sure)} of 10.`,
    ],
  }
}

export function healthLines(live: Live, hist: History | null): string[] {
  const h = health(live, hist)
  if (!h) return ['Cache health: needs three requests in this chat first.']

  return [`Cache health in this chat: **${h.score} of 100**.`, ...h.parts]
}
