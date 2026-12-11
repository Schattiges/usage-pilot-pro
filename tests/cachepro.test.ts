import { expect, test } from 'claude-code/testing'

import { confidenceLines, health, netSavings, reuseOf, switchLines, withEvent } from '../hooks/cachepro'
import { projectBudgetLines, projectBudgets, resetLines, untrackedLines, withRatio } from '../hooks/money'
import { costOf, parseCustomRates, ratesFor, setCustomRates } from '../hooks/pricing'
import { EMPTY_LIVE } from '../hooks/state'
import type { Bucket, History, Live } from '../types'

const HOUR = 3_600_000
const NOW = new Date(2026, 11, 10, 12).getTime()
const live = (more: Partial<Live> = {}): Live => ({ ...EMPTY_LIVE, model: 'claude-opus-5-5', ...more })

test('reuse is read from the provider counters: full, partial, cold or none (02.07)', async () => {
  expect([reuseOf(100_000, 0), reuseOf(100_000, 1_500), reuseOf(100_000, 30_000), reuseOf(0, 80_000), reuseOf(0, 0)]).toEqual(['full', 'full', 'partial', 'cold', 'none'])
  // The log keeps the latest forty.
  let log = withEvent(undefined, { at: 1, kind: 'cold', read: 0, write: 5 })
  for (let i = 0; i < 50; i++) log = withEvent(log, { at: i + 2, kind: 'full', read: 5, write: 0 })
  expect([log.length, log[0]?.at]).toEqual([40, 12])
})

test('net savings take the ping costs off, and the health score says what it is made of (02.08, 02.14)', async () => {
  const l = live({
    steps: 4,
    savedUsd: 10,
    tokens: { input: 0, output: 400, cacheRead: 800_000, cacheWrite: 200_000 },
    warm: { pings: 3, usd: 1, lastAt: 0 },
    misses: { count: 1, usd: 0.5 },
    refreshSource: 'observed',
    cacheLog: [
      { at: 1, kind: 'cold', read: 0, write: 200_000 },
      { at: 2, kind: 'full', read: 200_000, write: 0 },
      { at: 3, kind: 'ping', read: 200_000, write: 0 },
      { at: 4, kind: 'full', read: 200_000, write: 0 },
      { at: 5, kind: 'full', read: 200_000, write: 0 },
    ],
  })
  expect(netSavings(l)).toEqual({ gross: 10, pings: 1, cold: 0.5, net: 9 })
  const h = health(l, null)
  // 80% hit rate → 40 of 50; 1 cold of 4 → 18.75 of 25; net keeps 90% → 13.5 of 15; observed → 7 of 10: 79.25.
  expect(h?.score).toBe(79)
  expect(h?.parts[0]).toBe('Hit rate 80% of prompt tokens read from the cache: 40 of 50.')
  expect(health(live({ steps: 1 }), null)).toBe(undefined)
  // Pings that cost more than the cache saved show as a loss, not as zero.
  expect(netSavings(live({ savedUsd: 1, warm: { pings: 9, usd: 3, lastAt: 0 } })).net).toBe(-2)
})

test('each cache statement says how strong its evidence is (02.10)', async () => {
  const inferred = confidenceLines(live({ refreshSource: 'observed', ttlLabel: '5m', ttlSource: 'from this chat' }))
  expect(inferred[0]).toBe('Timer: inferred: counted from the last request of this chat that read or wrote the cache.')
  expect(inferred[4]).toBe('Warm right now: inferred from the timer; the provider may drop a cache early.')
  const reported = confidenceLines(
    live({
      refreshSource: 'host',
      ttlLabel: '1h',
      ttlSource: 'reported by the app',
      lastMiss: { at: 1, tokens: 5, extraUsd: 1, idleMs: 0, cause: 'model' },
      hostCache: { isWarm: true, ttl: '1h', causes: ['ttl_expired_1h'], at: 1 },
    }),
  )
  expect([reported[0], reported[3], reported[4]]).toEqual([
    'Timer: reported: the app names the expiry.',
    'Cause of the last cold start: reported by the app: ttl_expired_1h.',
    'Warm right now: reported warm by the app.',
  ])
})

test('a model switch is priced with the cache: the new model writes the whole context anew (02.11, 04.03)', async () => {
  const l = live({ contextTokens: 200_000, ttlLabel: '5m' })
  const lines = switchLines(l, true, ['claude-opus-5-5', 'claude-haiku-5-5'])
  // Opus 5.5 reads 200k for $0.04. Haiku 5.5 writes 200k at $0.125 per million, five times dearer past 100k tokens: $0.125, $0.085 more.
  expect(lines[0]).toBe('Staying on Opus 5.5: the next request reads 200k tokens for about $0.04.')
  expect(lines[1]?.startsWith('Switching to Haiku 5.5: its cache is empty, so the context is written anew for about $0.13 (+$0.08 on the first request)')).toBe(true)
  expect(lines.length).toBe(3)
  expect(switchLines(live({ contextTokens: 10 }), true, ['claude-haiku-5-5'])).toEqual(['The context is too small for a model switch to matter for the cache.'])
})

test('custom prices are validated, dated, and never reprice what was counted on an earlier day (03.13, 03.14)', async () => {
  const parsed = parseCustomRates('opus-5-5=5/25/0.5@2026-12-01; sonnet=1/5/0.1/1.5/2.5; bad; haiku=1/2/3; fable=1/2/0.1/9')
  expect(parsed.revisions.map(r => [r.match, r.rates.input, r.rates.write5m, r.rates.write1h])).toEqual([
    ['opus-5-5', 5, 6.25, 10],
    ['sonnet', 1, 1.5, 2.5],
  ])
  expect(parsed.errors).toEqual([
    '"bad" is not model=input/output/read[@YYYY-MM-DD]',
    '"haiku=1/2/3": a cache read cannot cost more than fresh input',
    '"fable=1/2/0.1/9": give both cache-write prices or neither',
  ])
  const usage = { input_tokens: 1_000_000, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
  try {
    setCustomRates(parsed.revisions)
    // From 1 December Opus 5.5 is $5; a request of 20 November keeps the built-in $4.
    expect(costOf(usage, 'claude-opus-5-5', '5m', new Date(2026, 11, 5).getTime())).toBe(5)
    expect(costOf(usage, 'claude-opus-5-5', '5m', new Date(2026, 10, 20).getTime())).toBe(4)
    expect(ratesFor('claude-sonnet-5-5').isCustom).toBe(true)
    expect(ratesFor('claude-haiku-5-5').isCustom).toBe(undefined)
  } finally {
    setCustomRates([])
  }
  expect(costOf(usage, 'claude-opus-5-5', '5m', new Date(2026, 11, 5).getTime())).toBe(4)
})

test('the reset planner says when, how much room, and when its figures are old (03.16)', async () => {
  const limits = [
    { kind: 'seven_day', percentUsed: 97, resetsAt: new Date(NOW + 30 * HOUR).toISOString() },
    { kind: 'five_hour', percentUsed: 40, resetsAt: new Date(NOW + 2 * HOUR).toISOString() },
    { kind: 'spend_limit', percentUsed: 0, isAwaiting: true, lastPercent: 80 },
  ]
  const lines = resetLines(limits, NOW, 10, 45 * 60_000)
  expect(lines[0]?.startsWith('5-hour limit: 40% used, resets at ')).toBe(true)
  expect(lines[0]?.endsWith('(in 2h 00m). Room until then: 50% after your 10% reserve.')).toBe(true)
  expect(lines[1]?.endsWith('Room until then: 0% after your 10% reserve. Big tasks are better started after the reset.')).toBe(true)
  expect(lines[1]?.includes(' on 2026-12-11 ')).toBe(true)
  expect(lines[2]?.endsWith('has reset. A fresh figure comes with the next reply (it stood at 80% before).')).toBe(true)
  expect(lines[3]?.startsWith('These figures are 45m')).toBe(true)
  expect(resetLines([], NOW, 0, 0)[0]?.startsWith('The app has reported no usage limit')).toBe(true)
})

test('usage elsewhere shows as percent the cost seen here does not explain (03.17)', async () => {
  let ratios = withRatio('junk', 'five_hour', 1, 0, 0)
  // Three closed windows at about $1 per percentage point; one too small to count.
  for (const [i, [usd, percent]] of ([[50, 50], [38, 40], [66, 60], [1, 4]] as const).entries()) ratios = withRatio(ratios, 'five_hour', NOW + i * 5 * 3_600_000, usd, percent)
  expect(ratios.length).toBe(3)
  // The same window seen closing by a second open chat is one window.
  expect(withRatio(ratios, 'five_hour', NOW + 60_000, 50, 50).length).toBe(3)
  // The short window closes often: it is kept to its last twelve and never pushes the weekly ones out.
  let many = withRatio(withRatio([], 'seven_day', NOW, 700, 70), 'seven_day', NOW + 7 * 86_400_000, 600, 60)
  for (let i = 0; i < 60; i++) many = withRatio(many, 'five_hour', NOW + i * 5 * 3_600_000, 50 + i, 50)
  expect(many.filter(r => r.kind === 'seven_day').length).toBe(2)
  expect(many.filter(r => r.kind === 'five_hour').length).toBe(12)
  expect(many.at(-1)?.usdPerPoint).toBe(109 / 50)
  const windows = (usd: number) => ({ five_hour: { usd } as Bucket })
  const gap = untrackedLines(ratios, [{ kind: 'five_hour', percentUsed: 70 }], windows(20))
  expect(gap[0]?.includes('**Roughly 50 points were likely used elsewhere**')).toBe(true)
  expect(gap[1]).toBe('Inferred from your own earlier windows (median cost per percent), so it is a hint, not a measurement.')
  expect(untrackedLines(ratios, [{ kind: 'five_hour', percentUsed: 70 }], windows(66))[0]?.endsWith('no sign of usage elsewhere.')).toBe(true)
  expect(untrackedLines(ratios.slice(0, 2), [{ kind: 'five_hour', percentUsed: 70 }], windows(20))[0]).toBe(
    '5-hour limit: not enough closed windows yet to know your usual cost per percent (2 of 3).',
  )
  expect(untrackedLines(ratios, [{ kind: 'five_hour', percentUsed: 3 }], windows(1))).toEqual(['No limit window has enough usage in it to compare yet.'])
})

test('project budgets are matched by folder name (03.04)', async () => {
  const budgets = projectBudgets('App=50, site = 20; nonsense, zero=0')
  expect(budgets).toEqual({ app: 50, site: 20 })
  const hist = { monthProjects: [{ label: 'app', usd: 55 }, { label: 'other', usd: 9 }] } as unknown as History
  expect(projectBudgetLines(hist, budgets)).toEqual([
    'app: $55.0 of $50.0 this month (110%) · **reached**',
    'No usage this month for: site.',
    'At API list prices. A budget warns; it does not block.',
  ])
  expect(projectBudgetLines(hist, {})[0]?.startsWith('No project budget is set.')).toBe(true)
})
