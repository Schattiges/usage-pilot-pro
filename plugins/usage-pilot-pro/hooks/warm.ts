// The one policy every keep-warm ping goes through. A ping is a real request:
// it is sent only where it is expected to cost less than the cold start it
// avoids, and never past a limit threshold, a daily cap or a stretch of sleep.
// Worked out locally, from numbers the plugin already holds.

import type { LimitWindow } from '../types'
import { contextCost } from './pricing'

export type WarmMode = 'smart' | 'always'

export type WarmInput = {
  mode: WarmMode
  /** Cache time left, and how close to the end a ping is due. */
  leftMs: number
  marginMs: number
  contextTokens: number
  model: string
  ttl: '5m' | '1h'
  ttlMs: number
  /** How long the person has been away, and the longest that is kept warm. */
  idleMs: number
  maxIdleMs: number
  /** Pings sent since the person's last turn. */
  pingsThisIdle: number
  limits: readonly LimitWindow[]
  /** No ping at or above this percentage of any limit window, after the reserve. */
  stopPercent: number
  reservePercent: number
  /** How old the limit reading is. */
  readingAgeMs: number
  /** What pings cost today on this account's device, all sessions together, and the cap. 0: no cap. */
  dayUsd: number
  dailyCapUsd: number
  /** How long the person stayed away before coming back, the latest stretches, in milliseconds. */
  gaps: readonly number[]
  /** The time since the last check. A long one means the computer slept. */
  tickGapMs: number
}

export type WarmDecision = {
  ping: boolean
  /** Why, in words a person reads in the pane. Empty while a ping is simply not due yet. */
  reason: string
  /** No further ping this idle stretch: the reason stays shown. */
  isStopped: boolean
  /** What this ping costs and what a cold start would, for the pane. */
  pingUsd: number
  coldUsd: number
  /** The chance the person is back before the cache would run out again, where it was worked out. */
  returnChance?: number
}

const MIN_GAPS = 8
const STALE_MS = 30 * 60_000
const SLEEP_MS = 3 * 60_000

/**
 * The chance of a return within `withinMs`, given `idleMs` away already: of
 * the earlier stretches that lasted at least this long, the share that ended
 * in time. With too few to tell, an even chance.
 */
export function returnChance(gaps: readonly number[], idleMs: number, withinMs: number): { chance: number; isLearned: boolean } {
  const longer = gaps.filter(g => g >= idleMs)
  if (gaps.length < MIN_GAPS || longer.length < 3) return { chance: 0.5, isLearned: false }

  return { chance: longer.filter(g => g <= idleMs + withinMs).length / longer.length, isLearned: true }
}

/** Whether to send a keep-warm ping now. Changes nothing and sends nothing itself. */
export function decideWarm(x: WarmInput): WarmDecision {
  const cost = contextCost(x.contextTokens, x.model, x.ttl)
  const pingUsd = cost.warm
  const coldUsd = Math.max(0, cost.cold - cost.warm)
  const no = (reason: string, isStopped = false, returns?: number): WarmDecision => ({ ping: false, reason, isStopped, pingUsd, coldUsd, returnChance: returns })

  // A long gap between checks is a computer that slept: the next check decides on fresh numbers.
  if (x.tickGapMs > SLEEP_MS) return no('paused: the computer was asleep, checking again')
  // Run out already: a ping would only pay to write it all again.
  if (x.leftMs <= 0) return no('')
  if (x.idleMs > x.maxIdleMs) return no('stopped: idle past the keep-warm time', true)

  const ceiling = Math.max(0, x.stopPercent - x.reservePercent)
  if (ceiling <= 0) return no('stopped: your reserve is as large as the keep-warm stop, which leaves no room for a ping', true)
  const known = x.limits.filter(w => !w.isAwaiting)
  const full = known.find(w => w.percentUsed >= ceiling)
  if (full) return no(`stopped: a usage limit is at ${Math.round(full.percentUsed)}%, at or above your ${ceiling}% stop`, true)
  // An old reading near the stop may be past it by now: not sent on a guess.
  if (x.readingAgeMs > STALE_MS && known.some(w => w.percentUsed >= ceiling - 15)) {
    return no('paused: the limit reading is old and was near your stop')
  }
  if (x.dailyCapUsd > 0 && x.dayUsd + pingUsd > x.dailyCapUsd) return no("stopped: today's keep-warm budget is used up", true)

  if (x.leftMs > x.marginMs || x.contextTokens < 8_000) return no('')
  if (x.mode === 'always') return { ping: true, reason: '', isStopped: false, pingUsd, coldUsd }

  // Break-even: once the pings of this stretch cost more than the cold start they avoid, the cold start is the cheaper way.
  if ((x.pingsThisIdle + 1) * pingUsd > coldUsd) return no('stopped: more pings would cost more than one cold start', true)
  const { chance, isLearned } = returnChance(x.gaps, x.idleMs, x.ttlMs)
  if (chance * coldUsd <= pingUsd) {
    return no(`stopped: a return in time is unlikely (${Math.round(chance * 100)}%${isLearned ? ', from your own breaks' : ''})`, true, chance)
  }

  return { ping: true, reason: '', isStopped: false, pingUsd, coldUsd, returnChance: chance }
}

/** Adds a finished break to the ones remembered: between two minutes and half a day, the latest sixty. */
export function withGap(gaps: readonly number[], gapMs: number): number[] {
  if (!(gapMs >= 2 * 60_000 && gapMs <= 12 * 3_600_000)) return [...gaps]

  return [...gaps, Math.round(gapMs / 60_000) * 60_000].slice(-60)
}

/** Reads stored breaks: numbers in range, nothing else. */
export function asGaps(stored: unknown): number[] {
  if (!Array.isArray(stored)) return []

  return stored.filter((g): g is number => typeof g === 'number' && Number.isFinite(g) && g >= 60_000 && g <= 12 * 3_600_000).slice(-60)
}
