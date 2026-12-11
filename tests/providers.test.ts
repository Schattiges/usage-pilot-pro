import { expect, test } from 'claude-code/testing'

import { asForeign, codexLines, dayFolders, fileKey, parseCodex } from '../hooks/providers'
import type { ForeignCache } from '../hooks/providers'

const NOW = new Date(2026, 10, 18, 12).getTime()
const HOUR = 3_600_000

// The lines are shaped as Codex writes them (checked against a real log's field names); the values are made up.
const usage = (id: string, at: number, model: string, u: { in: number; cached: number; out: number; reasoning: number }) =>
  JSON.stringify({
    timestamp: new Date(at).toISOString(),
    ordinal: 1,
    type: 'token_usage_record',
    payload: { thread_id: 't', turn_id: 'u', session_id: 's', response_id: id, model, usage: { input_tokens: u.in, cached_input_tokens: u.cached, cache_write_input_tokens: 0, output_tokens: u.out, reasoning_output_tokens: u.reasoning, total_tokens: u.in + u.out } },
  })
const limits = (at: number, primary: number, secondary: number) =>
  JSON.stringify({
    timestamp: new Date(at).toISOString(),
    type: 'event_msg',
    payload: { type: 'token_count', info: {}, rate_limits: { primary: { used_percent: primary, window_minutes: 300, resets_at: Math.round((NOW + HOUR) / 1000) }, secondary: { used_percent: secondary, window_minutes: 10_080, resets_at: Math.round((NOW - HOUR) / 1000) } } },
  })
const message = JSON.stringify({ timestamp: new Date(NOW).toISOString(), type: 'response_item', payload: { type: 'message', content: 'a secret the user typed, with "token_usage_record" quoted in it' } })

test('only the token lines of a Codex log are read, each response once, with cached and reasoning tokens split out', () => {
  const text = [usage('r1', NOW - HOUR, 'gpt-x', { in: 1_000, cached: 900, out: 500, reasoning: 100 }), message, 'not json at all', usage('r1', NOW - HOUR, 'gpt-x', { in: 1_000, cached: 900, out: 500, reasoning: 100 }), usage('r2', NOW, 'gpt-x', { in: 2_000, cached: 0, out: 300, reasoning: 0 }), ''].join('\n')
  const { agg, taken } = parseCodex(text)
  expect(taken).toBe(text.length)
  expect(agg.models).toEqual(['gpt-x'])
  // An hour ago: 1 request, 100 fresh input, 400 plain output, 900 cached, 100 reasoning. Now: 1 request, 2,000 in, 300 out.
  expect(agg.rows).toEqual([
    [Math.floor((NOW - HOUR) / HOUR), 0, 1, 100, 400, 900, 0, 100],
    [Math.floor(NOW / HOUR), 0, 1, 2_000, 300, 0, 0, 0],
  ])
  expect(agg.ids).toEqual(['r1', 'r2'])
  // Nothing of a message is kept.
  expect(JSON.stringify(agg).includes('secret')).toBe(false)
})

test('a log is read in pieces: a line cut in two is taken once it is whole, and reading on adds only what is new', () => {
  const first = usage('r1', NOW, 'gpt-x', { in: 100, cached: 0, out: 10, reasoning: 0 })
  const second = usage('r2', NOW, 'gpt-x', { in: 200, cached: 0, out: 20, reasoning: 0 })
  const whole = `${first}\n${second}\n`
  const cut = first.length + 40
  const a = parseCodex(whole.slice(0, cut))
  expect(a.taken).toBe(first.length + 1)
  expect(a.agg.rows[0]?.slice(2, 5)).toEqual([1, 100, 10])
  const b = parseCodex(whole.slice(a.taken), a.agg)
  expect(b.agg.rows[0]?.slice(2, 5)).toEqual([2, 300, 30])
  // The piece read before is not counted again if it is read again, and the first reading is left as it was.
  expect(parseCodex(whole, b.agg).agg.rows[0]?.slice(2, 5)).toEqual([2, 300, 30])
  expect(a.agg.rows[0]?.slice(2, 5)).toEqual([1, 100, 10])
  expect(parseCodex('no newline yet').taken).toBe(0)
})

test('the limits Codex last reported are kept with their age, and a window that has reset is not shown at its old figure', () => {
  const text = [limits(NOW - 2 * HOUR, 10, 20), limits(NOW - 10 * 60_000, 34, 80), usage('r1', NOW, 'gpt-x', { in: 1_000_000, cached: 0, out: 1_000_000, reasoning: 0 }), ''].join('\n')
  const cache: ForeignCache = { v: 1, files: { a: { ...parseCodex(text).agg, size: text.length } } }
  const plain = codexLines(cache, NOW, () => undefined, '')
  expect(plain[0]).toBe('**Codex** (read from its own logs on this computer; last used 2026-11-18)')
  expect(plain[1]).toBe('Today: 1 request · in 1.00M + 0 cached · out 1.00M + 0 reasoning')
  expect(plain[4]).toBe('gpt-x: 1 request · in 1.00M + 0 cached · out 1.00M + 0 reasoning')
  expect(plain[5]).toBe('Its first limit (5-hour): 34% used, resets in 1h 00m · as Codex last reported it, 10m 00s ago')
  expect(plain[6]).toBe('Its second limit (7-day): has reset since it was last read; it stood at 80% · as Codex last reported it, 10m 00s ago')
  // No price is guessed: tokens are shown, and a price is only what the person set.
  expect(plain[7]?.startsWith('No price is set for gpt-x, so tokens are shown and no cost')).toBe(true)
  expect(plain.join('\n').includes('$')).toBe(false)
  const priced = codexLines(cache, NOW, () => ({ input: 2, output: 8, read: 0.2, write5m: 2.5, write1h: 4 }), '')
  expect(priced[1]).toBe('Today: 1 request · in 1.00M + 0 cached · out 1.00M + 0 reasoning · $10.0')
  expect(priced.some(l => l.startsWith('No price is set'))).toBe(false)
  expect(priced.at(-1)).toBe('Reasoning tokens are reported by Codex itself and shown apart from the other output. Counted apart from Claude: none of this is added to your Claude limits, budgets or totals.')
  expect(codexLines({ v: 1, files: {} }, NOW, () => undefined, 'No Codex log was found under your home folder.')).toEqual(['Codex: no usage found in its logs of the last 35 days. No Codex log was found under your home folder.'])
})

test('what is kept of a log is checked when read back, and its place is a hash, not a path', () => {
  expect(asForeign(undefined)).toEqual({ v: 1, files: {} })
  expect(asForeign({ v: 2, files: {} })).toEqual({ v: 1, files: {} })
  const good = { size: 10, at: 10, ids: ['r'], models: ['m'], rows: [[1, 0, 1, 2, 3, 4, 5, 6], [1, 0, 'x'], [1, 2]] }
  expect(asForeign({ v: 1, files: { a: good, b: { rows: 'x' }, c: null } })).toEqual({ v: 1, files: { a: { ...good, rows: [[1, 0, 1, 2, 3, 4, 5, 6]] } } })
  expect(fileKey('/home/ann/.codex/sessions/2026/11/18/a.jsonl').includes('ann')).toBe(false)
  expect(dayFolders(NOW, 3)).toEqual(['2026/11/18', '2026/11/17', '2026/11/16'])
  expect(dayFolders(new Date(2026, 2, 1, 12).getTime(), 2)).toEqual(['2026/03/01', '2026/02/28'])
})
