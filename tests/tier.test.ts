import { expect, test } from 'claude-code/testing'

import { asProfile, budget, shouldStepDown, tierFor, tierLine, TIERS } from '../hooks/tier'

test('auto follows the edition: Light runs minimal for a weak laptop, Pro runs full for a strong computer (09.07, 10.30)', () => {
  expect(asProfile(undefined)).toBe('auto')
  expect(asProfile('nonsense')).toBe('auto')
  expect(asProfile(' Full ')).toBe('full')
  expect(asProfile('lite')).toBe('minimal')
  expect(asProfile('strong')).toBe('full')
  expect(tierFor('auto', 'light')).toBe('minimal')
  expect(tierFor('auto', 'pro')).toBe('full')
  // A profile set by hand wins over the edition, both ways.
  expect(tierFor('full', 'light')).toBe('full')
  expect(tierFor('minimal', 'pro')).toBe('minimal')
})

test('each step up looks more often, reads more and keeps more; minimal keeps no detail log', () => {
  const [low, mid, high] = [budget(TIERS[0]), budget(TIERS[1]), budget(TIERS[2])]
  expect(low.tickMs > mid.tickMs && mid.tickMs > high.tickMs).toBe(true)
  expect(low.rescanMs > mid.rescanMs && mid.rescanMs > high.rescanMs).toBe(true)
  expect(low.afterTurnMs > mid.afterTurnMs && mid.afterTurnMs > high.afterTurnMs).toBe(true)
  expect(low.tailBytes < mid.tailBytes && mid.tailBytes < high.tailBytes).toBe(true)
  expect(low.keepsLogs).toBe(false)
  expect(high.requestCap > mid.requestCap).toBe(true)
  // Only minimal pauses often; full never pauses.
  expect(low.pauseEvery > 0 && high.pauseEvery === 0).toBe(true)
  // The bar's clock still moves at least twice a minute on the smallest profile.
  expect(low.tickMs <= 30_000).toBe(true)
})

test('auto steps down from full only after a slow scan of many files, never when set by hand', () => {
  expect(shouldStepDown('auto', 'full', 9_000, 10)).toBe(true)
  // One big file read slowly is a first import, not a slow computer.
  expect(shouldStepDown('auto', 'full', 9_000, 40)).toBe(false)
  expect(shouldStepDown('auto', 'full', 2_000, 2)).toBe(false)
  expect(shouldStepDown('full', 'full', 9_000, 10)).toBe(false)
  expect(shouldStepDown('auto', 'minimal', 9_000, 10)).toBe(false)
  expect(shouldStepDown('auto', 'full', Number.NaN, 10)).toBe(false)
  expect(shouldStepDown('auto', 'full', 9_000, 0)).toBe(false)
})

test('the status line says which profile runs and why', () => {
  expect(tierLine('auto', 'minimal', false)).toBe('Resource profile: minimal (auto, from the edition). Looks every 30 s, rescans every 30 min, no request or tool log.')
  expect(tierLine('auto', 'efficient', true).includes('stepped down from full')).toBe(true)
  expect(tierLine('full', 'full', false).includes('set by hand') && tierLine('full', 'full', false).includes('2000')).toBe(true)
})
