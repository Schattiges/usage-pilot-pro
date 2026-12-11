import { expect, test } from 'claude-code/testing'

import { asGaps, decideWarm, returnChance, withGap } from '../hooks/warm'
import type { WarmInput } from '../hooks/warm'

const MIN = 60_000
const HOUR = 60 * MIN

/** A 300k-token Opus 5.5 chat with an hour's cache, three minutes from running out, the person away ten minutes. */
const due = (more: Partial<WarmInput> = {}): WarmInput => ({
  mode: 'smart',
  leftMs: 3 * MIN,
  marginMs: 4 * MIN,
  contextTokens: 300_000,
  model: 'claude-opus-5-5',
  ttl: '1h',
  ttlMs: HOUR,
  idleMs: 57 * MIN,
  maxIdleMs: 2 * HOUR,
  pingsThisIdle: 0,
  limits: [{ kind: 'five_hour', percentUsed: 40 }],
  stopPercent: 85,
  reservePercent: 0,
  readingAgeMs: MIN,
  dayUsd: 0,
  dailyCapUsd: 2,
  gaps: [],
  tickGapMs: 15_000,
  ...more,
})

test('a ping is sent when it is due and cheaper than the cold start it avoids (02.01)', async () => {
  const d = decideWarm(due())
  // Reading 300k tokens costs $0.06; writing them for an hour $2.40: the cold start is $2.34 more.
  expect([d.ping, d.pingUsd.toFixed(2), d.coldUsd.toFixed(2)]).toEqual([true, '0.06', '2.34'])
  // Not yet due, a context too small to matter, or a cache that already ran out: no ping, and nothing to say.
  expect([decideWarm(due({ leftMs: 20 * MIN })).ping, decideWarm(due({ leftMs: 20 * MIN })).reason]).toEqual([false, ''])
  expect(decideWarm(due({ contextTokens: 5_000 })).ping).toBe(false)
  expect([decideWarm(due({ leftMs: -1 })).ping, decideWarm(due({ leftMs: -1 })).isStopped]).toEqual([false, false])
})

test('pings stop at break-even: once they would cost more than one cold start (02.03)', async () => {
  // A five-minute cache on a small context: a ping is $0.004, a cold start $0.096 more. Twenty-four pings pay, more do not.
  const small = { contextTokens: 20_000, ttl: '5m' as const, ttlMs: 5 * MIN, marginMs: 75_000, leftMs: MIN, idleMs: 4 * MIN, maxIdleMs: HOUR }
  expect(decideWarm(due({ ...small, pingsThisIdle: 10 })).ping).toBe(true)
  const fourth = decideWarm(due({ ...small, pingsThisIdle: 30 }))
  expect([fourth.ping, fourth.isStopped, fourth.reason]).toEqual([false, true, 'stopped: more pings would cost more than one cold start'])
  // "always" pings regardless of break-even, but not past the other limits.
  expect(decideWarm(due({ ...small, pingsThisIdle: 30, mode: 'always' })).ping).toBe(true)
})

test('no ping near a usage limit, past the daily cap, on an old reading near the stop, or past the idle time (02.04)', async () => {
  const at = (limits: WarmInput['limits'], more: Partial<WarmInput> = {}) => decideWarm(due({ limits, ...more }))
  expect(at([{ kind: 'seven_day', percentUsed: 85 }]).reason).toBe('stopped: a usage limit is at 85%, at or above your 85% stop')
  // A reserve of 10% moves the stop to 75%.
  expect(at([{ kind: 'seven_day', percentUsed: 76 }], { reservePercent: 10 }).isStopped).toBe(true)
  expect(at([{ kind: 'seven_day', percentUsed: 76 }]).ping).toBe(true)
  // A window that has reset says nothing against a ping; the same limits hold for "always".
  expect(at([{ kind: 'five_hour', percentUsed: 0, isAwaiting: true, lastPercent: 99 }]).ping).toBe(true)
  expect(at([{ kind: 'seven_day', percentUsed: 90 }], { mode: 'always' }).ping).toBe(false)
  expect(at([{ kind: 'seven_day', percentUsed: 75 }], { readingAgeMs: 45 * MIN }).reason).toBe('paused: the limit reading is old and was near your stop')
  expect(at([{ kind: 'seven_day', percentUsed: 40 }], { readingAgeMs: 45 * MIN }).ping).toBe(true)
  expect(decideWarm(due({ dayUsd: 1.98 })).reason).toBe("stopped: today's keep-warm budget is used up")
  expect(decideWarm(due({ dayUsd: 50, dailyCapUsd: 0 })).ping).toBe(true)
  expect(decideWarm(due({ idleMs: 3 * HOUR })).reason).toBe('stopped: idle past the keep-warm time')
})

test('after the computer slept nothing is sent on the first check (02.12)', async () => {
  const d = decideWarm(due({ tickGapMs: 40 * MIN }))
  expect([d.ping, d.isStopped, d.reason]).toEqual([false, false, 'paused: the computer was asleep, checking again'])
})

test('how long your own breaks last decides whether a return in time is likely (02.02, 10.03)', async () => {
  // Too few breaks to tell: an even chance.
  expect(returnChance([5 * MIN, 9 * MIN], 10 * MIN, HOUR)).toEqual({ chance: 0.5, isLearned: false })
  // Ten breaks: once away an hour, this person was back within the next hour two times of eight.
  const gaps = [3, 5, 70, 80, 200, 240, 300, 400, 500, 600].map(m => m * MIN)
  expect(returnChance(gaps, 60 * MIN, HOUR)).toEqual({ chance: 0.25, isLearned: true })
  // A ping costs a twenty-fourth of the cold start here: at one chance in four it pays, at none it does not.
  const cheap = { contextTokens: 20_000, ttl: '5m' as const, ttlMs: 5 * MIN, marginMs: 75_000, leftMs: MIN, maxIdleMs: 20 * HOUR }
  expect(decideWarm(due({ ...cheap, idleMs: 60 * MIN, gaps: gaps.map(g => g / 12) })).ping).toBe(true)
  const never = decideWarm(due({ ...cheap, idleMs: 60 * MIN, gaps: [1, 2, 3, 4, 5, 6, 7, 300, 400, 500].map(m => m * MIN) }))
  expect([never.ping, never.isStopped, never.reason]).toEqual([false, true, 'stopped: a return in time is unlikely (0%, from your own breaks)'])

  // Only real breaks are remembered: between two minutes and half a day, the latest sixty, read back as numbers only.
  expect(withGap([], 30_000)).toEqual([])
  expect(withGap([], 20 * HOUR)).toEqual([])
  expect(withGap([MIN * 4], 7 * MIN + 20_000)).toEqual([4 * MIN, 7 * MIN])
  expect(withGap(Array.from({ length: 60 }, () => 5 * MIN), 9 * MIN).length).toBe(60)
  expect(asGaps([5 * MIN, 'x', -1, Number.NaN, 99 * HOUR, 6 * MIN])).toEqual([5 * MIN, 6 * MIN])
  expect(asGaps('nope')).toEqual([])
})
