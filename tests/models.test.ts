// The current models, those still to come, and usage an earlier version counted at another model's price.
import { expect, test } from 'claude-code/testing'

import { costOf, CURRENT, FAMILIES, forgetModels, guessNote, modelLabel, newestOf, noteModel, parseCustomRates, ratesFor, setCustomRates } from '../hooks/pricing'
import { allowlist, classify, ladder, ladderFor, parseProfile, recommend } from '../hooks/routing'
import type { RouteInput } from '../hooks/routing'
import { asCache, asLedger, cleanRows } from '../hooks/scan'

const HOUR = 3_600_000
const HOUR_NO = Math.floor(Date.parse('2026-12-20T12:00:00Z') / HOUR)
const facts = (id: string) => {
  const { rates, label, isGuess } = ratesFor(id)

  return [label, rates.input, rates.output, rates.read, rates.write5m, rates.write1h, isGuess]
}

test('Opus 5.6 and Sonnet 5.6 have their own names and list prices, and the older versions keep theirs', () => {
  expect(facts('claude-opus-5-6')).toEqual(['Opus 5.6', 4, 20, 0.2, 5, 8, false])
  expect(facts('claude-sonnet-5-6')).toEqual(['Sonnet 5.6', 2, 10, 0.1, 2.5, 4, false])
  expect(facts('claude-opus-5-5')).toEqual(['Opus 5.5', 4, 20, 0.2, 5, 8, false])
  expect(facts('claude-opus-5')).toEqual(['Opus 5', 5, 25, 0.5, 6.25, 10, false])
  expect(facts('claude-opus-5-20260301')).toEqual(['Opus 5', 5, 25, 0.5, 6.25, 10, false])
  expect(facts('claude-sonnet-5')).toEqual(['Sonnet 5', 2, 10, 0.2, 2.5, 4, false])
  expect(['us.anthropic.claude-opus-5-6-v1:0', 'claude-opus-5-6[1m]', 'claude-opus-5-6-20261201'].map(modelLabel)).toEqual(['Opus 5.6', 'Opus 5.6', 'Opus 5.6'])
  for (const family of FAMILIES) expect(ratesFor(CURRENT[family]).isGuess).toBe(false)
})

test('a version still to come is named after its id and priced as the current one of its family, as a guess', () => {
  expect(facts('claude-opus-5-7')).toEqual(['Opus 5.7', 4, 20, 0.2, 5, 8, true])
  expect(facts('claude-opus-6-20270301')).toEqual(['Opus 6', 4, 20, 0.2, 5, 8, true])
  expect(facts('claude-sonnet-5-10')).toEqual(['Sonnet 5.10', 2, 10, 0.1, 2.5, 4, true])
  expect(facts('claude-fable-5-3')).toEqual(['Fable 5.3', 8, 40, 0.2, 10, 16, true])
  expect(modelLabel('claude-saga-1-2')).toBe('Saga 1.2')
  expect([modelLabel('opus'), modelLabel('<synthetic>'), modelLabel('')]).toEqual(['opus', '<synthetic>', ''])
  // The long-prompt price of the current Haiku goes with its rates.
  const usage = { input_tokens: 200_000, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
  expect(costOf(usage, 'claude-haiku-6')).toBe(costOf(usage, 'claude-haiku-5-5'))
  expect(costOf(usage, 'claude-haiku-4-5')).toBe(0.2)
})

test('the guess is said for Claude models without a price, and ends with a price of your own', () => {
  expect(guessNote(['claude-opus-5-6', '<synthetic>', 'opus', '', 'gpt-6'])).toBe(undefined)
  expect(guessNote(['claude-opus-6', 'claude-haiku-6'])?.startsWith('No list price is known yet for Opus 6 (counted at Opus 5.6 prices), Haiku 6 (counted at Haiku 5.5 prices), so that cost is a guess.')).toBe(true)
  try {
    setCustomRates(parseCustomRates('opus-6=3/15/0.3').revisions)
    expect(guessNote(['claude-opus-6'])).toBe(undefined)
    expect(facts('claude-opus-6').slice(0, 3)).toEqual(['Opus 6', 3, 15])
  } finally {
    setCustomRates([])
  }
})

test('a newer model stands for its family once it was used, an older or foreign one never', () => {
  try {
    for (const id of ['claude-opus-5-5', 'claude-opus-4-8', 'gpt-9', 'claude-saga-9', 'claude-mythos-9', 'us.anthropic.claude-opus-9-v1:0']) noteModel(id)
    expect(ladder()).toEqual(['claude-haiku-5-5', 'claude-sonnet-5-6', 'claude-opus-5-6', 'claude-fable-5-2'])
    noteModel('claude-opus-6[1m]')
    noteModel('claude-opus-5-9')
    expect(newestOf('opus')).toBe('claude-opus-6')
    expect(allowlist('opus, sonnet')).toEqual(['claude-sonnet-5-6', 'claude-opus-6'])
  } finally {
    forgetModels()
  }
  expect(newestOf('opus')).toBe('claude-opus-5-6')
})

test('a whole id holds routing to that version, and a profile that names a family keeps the version in use', () => {
  expect(allowlist('claude-opus-5-5, sonnet')).toEqual(['claude-sonnet-5-6', 'claude-opus-5-5'])
  expect([ladderFor('claude'), ladderFor('5'), ladderFor('opus-5'), ladderFor('claude-opus')]).toEqual([undefined, undefined, undefined, undefined])
  expect(parseProfile('model=claude-sonnet-5-5').profile).toEqual({ model: 'claude-sonnet-5-5' })
  const input: RouteInput = {
    task: classify('rename the function foo to bar'),
    model: 'claude-opus-5-5',
    allowed: allowlist('sonnet, opus'),
    contextTokens: 5_000,
    isWarm: true,
    ttl: '5m',
    limitPercent: 20,
    stopPercent: 100,
    weights: { quality: 1, cost: 1, speed: 1 },
    decisions: [],
    profile: { model: 'opus' },
  }
  expect([recommend(input).model, recommend(input).isChange]).toEqual(['claude-opus-5-5', false])
  expect(recommend({ ...input, model: 'claude-sonnet-5-6' }).model).toBe('claude-opus-5-6')
  // The list decides which version: a profile never leads past it.
  expect(recommend({ ...input, model: 'claude-sonnet-5-6', allowed: allowlist('sonnet, claude-opus-5-5'), profile: { model: 'claude-opus-5-6' } }).model).toBe('claude-opus-5-5')
})

test('usage counted at the wrong price by an earlier version is set right once, and no other', () => {
  // 3 requests: 1M in, 100k out, 2M read, 400k written for 5 minutes, 100k for an hour. At Opus 5 rates $12.00, at Opus 5.6 rates $9.20.
  const row = (hour: number, model: number, micros: number) => [hour, model, 3, 1_000_000, 100_000, 2_000_000, 400_000, 100_000, micros]
  const models = ['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-opus-5']
  // Sonnet: 2 + 1 + 0.4 + 1 + 0.4 = $4.80 at Sonnet 5 rates, $4.60 at its own. The last row holds a price of the person's own.
  const rows = [row(HOUR_NO, 0, 12_000_001), row(HOUR_NO, 1, 4_800_000), row(HOUR_NO, 2, 12_000_000), row(HOUR_NO + 1, 0, 7_000_000)]
  const right = [9_200_000, 4_600_000, 12_000_000, 7_000_000]
  const file = { size: 1, mtimeMs: 1, sessionId: 's', cwd: '/w', last: 1, models, rows, fine: rows.map(r => [(r[0] ?? 0) * 12, ...r.slice(1)]) }
  const other = { ...file, models: ['claude-opus-5-5'], rows: [row(HOUR_NO, 0, 1)] }
  const cache = asCache({ v: 2, files: { a: file, b: other } })
  const costs = (list?: number[][]) => list?.map(r => r[8])
  expect(costs(cache.files.a?.rows)).toEqual(right)
  expect(costs(cache.files.a?.fine)).toEqual(right)
  expect(cache.files.b).toBe(other)
  // The stored value is left as it was, and a second read changes nothing more.
  expect(rows[0]?.[8]).toBe(12_000_001)
  expect(costs(asCache(cache).files.a?.rows)).toEqual(right)
  expect(costs(asLedger({ models, rows }).rows)).toEqual(right)
  expect(costs(cleanRows({ models, rows })?.rows)).toEqual(right)
  expect(asLedger(undefined)).toEqual({ models: [], rows: [] })
})
