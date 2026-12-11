import { expect, test } from 'claude-code/testing'

import type { History, HistoryRow } from '../types'
import { parseFilter } from '../hooks/analytics'
import { mapRows } from '../hooks/fleet'
import { dayKey, tok, usd } from '../hooks/fmt'
import { budgetKey, projectBudgetLines } from '../hooks/money'
import { allowlist, ladderFor, parseProfile } from '../hooks/routing'
import { coarsen } from '../hooks/scan'

const HOUR = 3_600_000
const DAY = 24 * HOUR
const NOW = new Date(2026, 11, 11, 12).getTime()

test('a rolled-up day is never dated later than the cut, so old usage does not enter a recent window or the future', () => {
  // 36 days ago: past a 30-day cut, but the 15th of its month is not.
  const hour = Math.floor((NOW - 36 * DAY) / HOUR)
  const rows = { models: ['m'], rows: [[hour, 0, 1, 10, 10, 0, 0, 0, 1_000]] }
  const out = coarsen(rows, NOW, 7, 30)
  for (const r of out.rows) expect((r[0] ?? 0) * HOUR < NOW - 30 * DAY + DAY).toBe(true)
  expect(out.rows.reduce((n, r) => n + (r[8] ?? 0), 0)).toBe(1_000)
  // Nothing ends up after now, even when everything is rolled up.
  const recent = { models: ['m'], rows: [[Math.floor((NOW - 2 * DAY) / HOUR), 0, 1, 1, 1, 0, 0, 0, 5]] }
  for (const r of coarsen(recent, NOW, 0, 0).rows) expect((r[0] ?? 0) * HOUR <= NOW).toBe(true)
  // Still the same after a second pass.
  expect(coarsen(out, NOW, 7, 30)).toEqual(out)
})

test('money and token figures pick their form by the rounded value, and negatives keep their sign', () => {
  expect(usd(9.999)).toBe('$10.0')
  expect(usd(999.97)).toBe('$1.0k')
  expect(usd(9.99)).toBe('$9.99')
  expect(usd(-5)).toBe('-$5.00')
  expect(tok(999_950)).toBe('1.00M')
  expect(tok(9_960)).toBe('10k')
  expect(tok(999.6)).toBe('1.0k')
  expect(tok(-1_500)).toBe('-1.5k')
})

test('range=0d is refused, not taken as an empty day tomorrow', () => {
  expect(parseFilter('range=0d', NOW).errors.length).toBe(1)
  const week = parseFilter('range=7d', NOW)
  expect(week.errors.length).toBe(0)
  expect(dayKey(week.from ?? 0)).toBe('2026-12-05')
})

test('routing names models by whole family, so "claude" or "5" allows nothing', () => {
  expect(allowlist('claude, 5')).toEqual([])
  expect(allowlist('sonnet, opus')).toEqual(['claude-sonnet-5-5', 'claude-opus-5-5'])
  expect(ladderFor('Haiku')).toBe('claude-haiku-5-5')
  expect(parseProfile('model=claude').errors).toEqual(['model=claude'])
  expect(parseProfile('model=opus').profile.model).toBe('opus')
})

test('a budget or a map by folder name holds for a folder shown with its parent', () => {
  const row = (label: string, value: number): HistoryRow => ({ key: label, label, usd: value, req: 1, input: 0, output: 0, cacheRead: 0, write5m: 0, write1h: 0 }) as HistoryRow
  const hist = { monthProjects: [row('backend (api)', 30), row('site', 5)] } as unknown as History
  const lines = projectBudgetLines(hist, { backend: 50 })
  expect(lines[0]?.startsWith('backend (api): $30.0 of $50.0')).toBe(true)
  expect(lines.some(l => l.startsWith('No usage this month'))).toBe(false)
  expect(budgetKey('site', { site: 1 })).toBe('site')
  expect(budgetKey('other (x)', { site: 1 })).toBe(undefined)
  expect(mapRows([row('backend (api)', 30)], new Map([['backend', 'Work']]))[0]?.label).toBe('Work')
})
