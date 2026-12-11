// What the second review pass found, each held by a case here.
import { expect, test } from 'claude-code/testing'

import { parseFilter, sumRange } from '../hooks/analytics'
import { redactSecrets } from '../hooks/context'
import { keyRing, KDF_MIN, toBase64 } from '../hooks/crypt'
import { setupLines } from '../hooks/face'
import { featureLines } from '../hooks/help'
import { beyondByMonth } from '../hooks/importer'
import { simulateWarm } from '../hooks/lab'
import { modelLabel, parseCustomRates, ratesFor, setCustomRates } from '../hooks/pricing'
import { classify, LADDER, recommend } from '../hooks/routing'
import type { RouteInput } from '../hooks/routing'
import type { ScanCache } from '../hooks/scan'

const MINUTE = 60_000

test('a model id is matched to its own price row, and an unknown one is marked as a guess', () => {
  // A date after "fable-5" is no minor version.
  expect(ratesFor('claude-fable-5-20260115').label).toBe('Fable 5')
  expect(ratesFor('claude-fable-5-2').label).toBe('Fable 5.2')
  expect(ratesFor('claude-mythos-5-1').rates.input).toBe(10)
  // A Haiku the table does not know is priced as the current one and said to be a guess, as Opus and Sonnet are.
  const haiku = ratesFor('claude-haiku-6')
  expect([haiku.isGuess, haiku.rates.input]).toEqual([true, 0.1])
  expect([ratesFor('claude-3-5-haiku-20241022').label, ratesFor('claude-3-5-haiku-20241022').isGuess]).toEqual(['Haiku 3.5', false])
  expect([ratesFor('claude-haiku-5-5').label, ratesFor('claude-haiku-4-5').label]).toEqual(['Haiku 5.5', 'Haiku 4.5'])
  // Opus 4.5 to 4.8 cost what Opus 5 costs and keep their own name.
  expect([modelLabel('claude-opus-4-6'), ratesFor('claude-opus-4-6').rates.input, modelLabel('claude-opus-5')]).toEqual(['Opus 4.5 to 4.8', 5, 'Opus 5'])
})

test('of two custom prices the more specific name wins, whatever their order or date', () => {
  const at = new Date(2026, 11, 5).getTime()
  try {
    setCustomRates(parseCustomRates('sonnet-5-5=2/10/0.1; sonnet=3/15/0.3@2026-12-01').revisions)
    expect(ratesFor('claude-sonnet-5-5', at).rates.input).toBe(2)
    expect(ratesFor('claude-sonnet-4-6', at).rates.input).toBe(3)
    setCustomRates(parseCustomRates('sonnet=3/15/0.3; sonnet-5-5=2/10/0.1').revisions)
    expect(ratesFor('claude-sonnet-5-5', at).rates.input).toBe(2)
    // Of two prices for the same name the newer one in force counts.
    setCustomRates(parseCustomRates('opus=1/2/0.1@2026-01-01; opus=4/8/0.1@2026-12-01').revisions)
    expect([ratesFor('claude-opus-5-5', at).rates.input, ratesFor('claude-opus-5-5', new Date(2026, 5, 1).getTime()).rates.input]).toEqual([4, 1])
  } finally {
    setCustomRates([])
  }
})

test('a credential whose name runs into the keyword is taken out too', () => {
  for (const [text, secret] of [
    ['PGPASSWORD=s3cret!x psql -h db', 's3cret!x'],
    ['"accessToken": "ya29.a0AfB_x99"', 'ya29.a0AfB_x99'],
    ['authToken: abc123def', 'abc123def'],
    ['dbPassword=hunter2!', 'hunter2!'],
  ] as const) {
    expect(redactSecrets(text).text.includes(secret)).toBe(false)
  }
  // Prose about tokens is left alone: the value has to look like a credential.
  expect(redactSecrets('the token: please rotate it, and tokens=many').count).toBe(0)
})

test("a project's profile cannot route to a model outside the allowed ones", () => {
  const input: RouteInput = {
    task: classify('rename the function foo to bar'),
    model: 'claude-opus-5-5',
    allowed: ['claude-haiku-5-5', 'claude-sonnet-5-5'],
    contextTokens: 5_000,
    isWarm: true,
    ttl: '5m',
    limitPercent: 20,
    stopPercent: 100,
    weights: { quality: 1, cost: 1, speed: 1 },
    decisions: [],
    profile: { model: 'fable' },
  }
  const held = recommend(input)
  expect(held.model).toBe('claude-opus-5-5')
  expect(held.reasons.some(r => r.includes('not among your allowed models'))).toBe(true)
  expect(recommend({ ...input, allowed: [...LADDER] }).model).toBe('claude-fable-5-2')
  expect(recommend({ ...input, allowed: [] }).model).toBe('claude-opus-5-5')
})

test('a what-if counts the pings a policy sends during a short break as well', () => {
  // Four and a half minutes: the cache would have lived, but a ping went out at 3:45 all the same.
  const [off, always, smart] = simulateWarm([4.5 * MINUTE], 400_000, 'claude-opus-5-5', '5m', 30 * MINUTE)
  expect([off?.pings, off?.colds, always?.pings, always?.colds, smart?.pings]).toEqual([0, 0, 1, 0, 1])
  expect(Math.round((always?.usd ?? 0) * 100)).toBe(8)
  // Eight minutes: pings at 3:45 and 7:30, where one would have bridged it.
  expect(simulateWarm([8 * MINUTE], 400_000, 'claude-opus-5-5', '5m', 30 * MINUTE)[1]?.pings).toBe(2)
})

test('a published plugin does not offer an edition switch it does not have', () => {
  expect(setupLines('', 'light', 0).some(line => line.includes('edition=pro'))).toBe(true)
  expect(setupLines('', 'light', 0, true).some(line => line.includes('edition='))).toBe(false)
  const shut = [{ name: 'Insights', edition: 'pro' as const, state: 'on', how: '/usage-pro' }]
  expect(featureLines('light', shut)[1]).toBe('Insights: Usage Pilot Pro only · /edition pro')
  expect(featureLines('light', shut, 'install usage-pilot-pro')[1]).toBe('Insights: Usage Pilot Pro only · install usage-pilot-pro')
})

// Key derivation is slow where the engine interprets it: three keys, and room for a slow runner.
test(
  'the key ring forgets the keys of files that are gone, so it does not fill for good',
  { timeoutMs: 60_000 },
  async () => {
    const ring = keyRing('correct horse battery staple')
    const salt = (i: number) => toBase64(new Uint8Array(16).fill(i))
    const id = (i: number) => `${KDF_MIN}:${salt(i)}`
    const first = await ring.for(salt(1), KDF_MIN)
    // A key that is held is handed out again, not made again.
    expect((await ring.for(salt(1), KDF_MIN)) === first).toBe(true)
    await ring.for(salt(2), KDF_MIN)
    // The file of the second key is gone from the sync place: its key goes, the first stays.
    ring.keep(new Set([id(1)]))
    expect((await ring.for(salt(1), KDF_MIN)) === first).toBe(true)
    ring.keep(new Set())
    const again = await ring.for(salt(1), KDF_MIN)
    expect(again !== first && again?.join() === first?.join()).toBe(true)
  },
)

test('an import that overlaps keeps the days of what is left, and every count sums to what the months left', () => {
  const now = new Date(2026, 11, 11, 12).getTime()
  const hour = (month: number, day: number, h = 9) => Math.floor(new Date(2026, month, day, h).getTime() / 3_600_000)
  const row = (at: number, req: number, micros: number) => [at, 0, req, req * 10, req * 100, 0, 0, 0, micros]
  // Three days of November in the old archive; this plugin's own archive already holds a third of that month, rolled up.
  const from = { models: ['claude-opus-5-5'], rows: [row(hour(10, 1), 3, 3_000_000), row(hour(10, 2), 3, 3_000_000), row(hour(10, 20), 3, 3_000_000), row(hour(9, 5), 2, 1_000_000)] }
  const own = { models: ['claude-opus-5-5'], rows: [row(hour(10, 15, 12), 3, 3_000_000)] }
  const rest = beyondByMonth(from, own, now)
  expect(rest.overlap).toBe(1)
  // The days stay the days they were: nothing moved to the 15th.
  expect(rest.rows.rows.map(r => r[0])).toEqual([hour(9, 5), hour(10, 1), hour(10, 2), hour(10, 20)])
  const sum = (i: number) => rest.rows.rows.reduce((n, r) => n + (r[i] ?? 0), 0)
  expect([sum(2), sum(3), sum(4), sum(8)]).toEqual([8, 80, 800, 7_000_000])
  // October had no overlap and is as it was.
  expect(rest.rows.rows[0]).toEqual(row(hour(9, 5), 2, 1_000_000))
  // Nothing in common: every row comes back as it was.
  expect(beyondByMonth(from, { models: ['claude-sonnet-5-5'], rows: [row(hour(10, 3), 1, 1)] }, now).rows.rows).toEqual(from.rows)
  // All of a month already held: nothing of it is left.
  expect(beyondByMonth({ models: from.models, rows: from.rows.slice(0, 3) }, { models: own.models, rows: [row(hour(10, 15, 12), 9, 9_000_000)] }, now).rows.rows).toEqual([])
})

test('a range report tells two folders of one name apart, as the tabs do', () => {
  const at = Math.floor(new Date(2026, 10, 18, 9).getTime() / 3_600_000)
  const file = (cwd: string) => ({ size: 1, mtimeMs: 1, sessionId: cwd, cwd, last: 0, models: ['claude-opus-5-5'], rows: [[at, 0, 1, 0, 1_000_000, 0, 0, 0, 20_000_000]] })
  const cache: ScanCache = { v: 2, files: { a: file('/work/api/backend'), b: file('/work/shop/backend'), c: file('/work/app') } }
  const sum = sumRange(cache, parseFilter('range=all', new Date(2026, 10, 18, 12).getTime()))
  expect([...sum.projects.keys()].sort()).toEqual(['app', 'backend (api)', 'backend (shop)'])
  // A naming of the caller's own still counts where one is given (a forecast by folder name).
  expect([...sumRange(cache, parseFilter('range=all', new Date(2026, 10, 18, 12).getTime()), cwd => cwd.split('/').pop() ?? '').projects.keys()].sort()).toEqual(['app', 'backend'])
})
