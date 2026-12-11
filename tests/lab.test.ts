import { expect, test } from 'claude-code/testing'

import {
  adviceLines,
  asLog,
  asNotes,
  asSeen,
  asTasks,
  capabilityLines,
  classify,
  contextMapLines,
  distance,
  duplicateOf,
  evalExpr,
  fingerprint,
  forecastLines,
  learningLines,
  logLines,
  noteLines,
  ordered,
  parseExpr,
  parseGaps,
  parseMetrics,
  parseRules,
  progressLines,
  queueLines,
  ruleHolds,
  ruleLines,
  simulateLines,
  simulateWarm,
  VARIABLES,
  whenLines,
  whereLines,
  withMetrics,
} from '../hooks/lab'
import { EMPTY_LIVE } from '../hooks/state'
import type { History, Live, TurnTag } from '../types'

const NOW = new Date(2026, 10, 18, 12).getTime()
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const live = (more: Partial<Live>): Live => ({ ...EMPTY_LIVE, model: 'claude-opus-5-5', ...more })
const tag = (steps: number, usd = 0.5): TurnTag => ({ at: NOW, ms: 60_000, usd, steps, hit: 0.9 })
const FACTS = { hist: null as History | null, turns: [tag(4), tag(4)], now: NOW, ttl: '5m' as const, isKeepWarmOn: false, autopilot: 'off', monthlyBudget: 0, repeats: 0, toolCalls: 0, gaps: [] as number[] }

test('advice names what stands out with its arithmetic, the largest saving first, and says so when nothing does', () => {
  expect(adviceLines({ ...FACTS, live: live({ contextTokens: 30_000 }) })).toEqual(['Nothing stands out: no cold starts to speak of, a context of ordinary size, and budgets and limits with room. /usage-pro score has the figures.'])
  const lines = adviceLines({
    ...FACTS,
    live: live({ contextTokens: 400_000, misses: { count: 3, usd: 5.4 }, steps: 20, tokens: { input: 1_000, output: 1_000, cacheRead: 100_000, cacheWrite: 300_000 }, rateLimits: [{ kind: 'five_hour', percentUsed: 85, resetsAt: new Date(NOW + HOUR).toISOString() }] }),
    repeats: 4,
    toolCalls: 12,
    turns: [tag(30), tag(30), tag(4)],
    gaps: [10 * MINUTE, 20 * MINUTE, 2 * MINUTE],
  })
  // The handoff saves most (30 + 30 + 4 requests over three turns: 21.3 a turn), so it comes first.
  expect(lines[0]).toBe('1. The context is 400k tokens: each request re-reads it for $0.08. A handoff to a fresh chat would save about $0.08 a request, $16.1 over the next ten turns at your 21.3 requests a turn. /usage-pro context compares the ways.')
  // Opus reads 400k for $0.08 and writes it for $2.00: a cold start is $1.92 more than a warm one.
  expect(lines[1]).toBe(
    '2. 3 cold starts in this chat cost about $5.40 extra. Keep-warm in smart mode pings only while a ping ($0.08 here) is cheaper than the cold start it avoids ($1.92 here); 2 of your recorded breaks were longer than the cache lives. /keepwarm on, or /usage-pro chat keepwarm on for this chat alone.',
  )
  expect(lines.some(l => l.includes("Only 25% of this chat's prompt tokens came from the cache."))).toBe(true)
  expect(lines.some(l => l.includes('4 of 12 tool calls repeated an earlier one with the same input.'))).toBe(true)
  expect(lines.some(l => l.includes('2 turns made 25 or more requests.'))).toBe(true)
  expect(lines.some(l => l.includes('5-hour limit is at 85%.'))).toBe(true)
  expect(lines.at(-1)).toBe('Suggestions from numbers on this computer, in API prices; the savings are estimates. Nothing here is turned on for you.')
  // With keep-warm on already it is not suggested again.
  expect(adviceLines({ ...FACTS, isKeepWarmOn: true, live: live({ contextTokens: 30_000, misses: { count: 3, usd: 5 } }) }).length).toBe(1)
})

test('where to go on is decided by cost, and a small context stays where it is', () => {
  const small = whereLines(30_000, 'claude-opus-5-5', '5m', true, undefined, 10, 4)
  expect(small.at(-2)).toBe('Suggestion: stay here. The context is small, so a fresh chat saves little and loses what this one knows.')
  const big = whereLines(400_000, 'claude-opus-5-5', '5m', false, 2 * HOUR, 10, 4)
  expect(big[0]).toBe('Going on here: about $5.12 for the next 10 turns (400k tokens re-read 40 times, and the cache is cold: $1.92 to write it again).')
  expect(big[1]).toBe('A fresh chat: about $0.30 for the same turns, starting from about 23k tokens. It knows only what you tell it or a handoff carries.')
  expect(big[2]).toBe("The last chat in this folder left a handoff 2h 00m ago: /handoff-load puts it into a fresh chat's prompt.")
  expect(big[3]).toBe('Suggestion: a fresh chat. It costs about $4.82 less over these turns, and the cold cache has to be paid either way.')
  expect(whereLines(60_000, 'claude-opus-5-5', '5m', true, undefined, 2, 1).at(-2)).toBe('Suggestion: stay here. The difference is small against what a fresh chat would have to be told again.')
})

test('when to start a task follows the limits and your reserve, and nothing is scheduled', () => {
  const limits = [
    { kind: 'five_hour', percentUsed: 85, resetsAt: new Date(NOW + 40 * MINUTE).toISOString() },
    { kind: 'seven_day', percentUsed: 30, resetsAt: new Date(NOW + 3 * DAY).toISOString() },
  ]
  const wait = whenLines(limits, NOW, 0, 20)
  expect(wait[0]).toBe('5-hour limit: 85% used, 15% room, resets in 40m 00s: a task of about 20% does not fit.')
  expect(wait[1]).toBe('Weekly limit: 30% used, 70% room, resets in 3d 0h.')
  expect(wait[2]).toBe('Suggestion: wait for the 5-hour limit to reset, in 40m 00s (2026-11-18). Started now, the task would likely stop part way.')
  expect(whenLines(limits, NOW, 0, 10)[2]).toBe('Suggestion: start now. A task of about 10% of a window fits every limit.')
  // A reserve of 10% leaves 5% room in the 5-hour window: a task of 10% no longer fits.
  expect(whenLines(limits, NOW, 10, 10)[0]).toBe('5-hour limit: 85% used, 5% room (with your 10% reserve), resets in 40m 00s: a task of about 10% does not fit.')
  expect(whenLines([{ kind: 'five_hour', percentUsed: 0, isAwaiting: true }], NOW, 0, 20)).toEqual(['The app reports no limit with a reset time, so there is nothing to time a task by. Start whenever you like.'])
})

test('breaks are simulated under each keep-warm policy with nothing sent, and smart never pays more for pings than a cold start costs', () => {
  expect(parseGaps('90s, 10m 2h')).toEqual({ gaps: [90_000, 10 * MINUTE, 2 * HOUR], errors: [] })
  expect(parseGaps('soon 5').errors).toEqual(['"soon" is no length: use 90s, 10m or 2h', '"5" is no length: use 90s, 10m or 2h'])
  // 400k tokens on Opus: a ping is $0.08, a cold start $1.92 more than a warm one. A 10-minute break needs two pings.
  const [off, always, smart] = simulateWarm([2 * MINUTE, 10 * MINUTE, 10 * MINUTE], 400_000, 'claude-opus-5-5', '5m', 30 * MINUTE)
  expect([off?.colds, off?.pings, Math.round((off?.usd ?? 0) * 100)]).toEqual([2, 0, 384])
  expect([always?.colds, always?.pings, Math.round((always?.usd ?? 0) * 100)]).toEqual([0, 4, 32])
  expect(smart).toEqual({ ...always, name: 'smart' })
  // A break of six hours: always pings until it is told to stop and still ends cold; smart stops at what a cold start costs.
  const [, long, wise] = simulateWarm([6 * HOUR], 400_000, 'claude-opus-5-5', '5m', 24 * HOUR)
  expect((long?.pings ?? 0) > 90 && (long?.usd ?? 0) > 7).toBe(true)
  expect(wise?.pings).toBe(24)
  expect((wise?.usd ?? 0) <= 2 * 1.92 + 0.001).toBe(true)
  const lines = simulateLines([10 * MINUTE, 10 * MINUTE], 400_000, 'claude-opus-5-5', '5m', 30 * MINUTE, 'as you named them')
  expect(lines[0]).toBe('2 breaks (as you named them), 2 of them longer than the cache lives (5m), with a context of 400k tokens:')
  expect(lines[1]).toBe('off: $3.84 · 0 pings · 2 cold starts')
  expect(lines[2]).toBe('**always**: $0.32 · 4 pings · 0 cold starts')
  expect(simulateLines([], 400_000, 'claude-opus-5-5', '5m', HOUR, 'x')[0]?.startsWith('No breaks to run')).toBe(true)
  expect(simulateLines([HOUR], 5_000, 'claude-opus-5-5', '5m', HOUR, 'x')[0]?.startsWith('The context is 5.0k tokens: too small')).toBe(true)
})

test('an expression is arithmetic over the named figures and nothing else', () => {
  const calc = (text: string, scope: Record<string, number> = {}) => {
    const got = parseExpr(text, ['a', 'b'])

    return got.node ? evalExpr(got.node, scope) : got.error
  }
  expect(calc('1 + 2 * 3')).toBe(7)
  expect(calc('(1 + 2) * 3')).toBe(9)
  expect(calc('-a + b / 4', { a: 2, b: 10 })).toBe(0.5)
  expect(calc('10 - 4 - 3')).toBe(3)
  expect(calc('a / 0', { a: 5 })).toBe(0)
  expect(calc('a / b', { a: 5 })).toBe(0)
  expect(calc('1 +')).toBe('the expression ends early')
  expect(calc('(1 + 2')).toBe('a bracket is not closed')
  expect(calc('1 2')).toBe('"2" is left over')
  expect(calc('c + 1')).toBe('"c" is no figure: a, b are')
  // Nothing that could run code is part of the language.
  for (const bad of ['a.b', 'a()', 'process.exit(1)', '"x"', 'a ? 1 : 2', 'a = 1', '1; 2', 'a[0]', '`x`']) expect(typeof calc(bad)).toBe('string')
  expect(calc('1'.repeat(201))).toBe('the expression is over 200 characters')
  expect(calc('('.repeat(25) + '1' + ')'.repeat(25))).toBe('brackets are nested too deep')
})

test('your own metrics and rules are read, checked, and say what they come to now', () => {
  const own = parseMetrics('per_request = session_usd / requests; double = per_request * 2; Bad = 1; session_usd = 1; broken = nope + 1; double = 3')
  expect(own.metrics.map(m => m.name)).toEqual(['per_request', 'double'])
  expect(own.errors).toEqual([
    '"Bad = 1" is not name = expression (a name is lowercase letters, digits and _)',
    '"session_usd" is taken already',
    `broken: "nope" is no figure: ${[...VARIABLES, 'per_request', 'double'].join(', ')} are`,
    '"double" is taken already',
  ])
  const scope = withMetrics({ session_usd: 6, requests: 12, turn_usd: 3 }, own.metrics)
  expect([scope.per_request, scope.double]).toEqual([0.5, 1])
  const rules = parseRules('when turn_usd > 2 say That turn was expensive; when double >= 1 say Requests are getting dear\nwhen nothing say x; when turn_usd > oops say y; say z', own.metrics)
  expect(rules.rules.map(r => [r.text, r.op, r.say])).toEqual([
    ['turn_usd > 2', '>', 'That turn was expensive'],
    ['double >= 1', '>=', 'Requests are getting dear'],
  ])
  expect(rules.errors.length).toBe(3)
  expect(rules.rules.map(r => ruleHolds(r, scope))).toEqual([true, true])
  expect(ruleHolds(rules.rules[0]!, { turn_usd: 2 })).toBe(false)
  const lines = ruleLines(rules.rules, own.metrics, { session_usd: 6, requests: 12, turn_usd: 3 }, rules.errors)
  expect(lines[0]).toBe('per_request = session_usd / requests → 0.500')
  expect(lines[2]).toBe('when turn_usd > 2: holds now (3 > 2) · says "That turn was expensive"')
  expect(lines.at(-1)?.endsWith('A rule can only say something, once a chat while it holds; it changes nothing.')).toBe(true)
  expect(ruleLines([], [], {}, [])[0]?.startsWith('No rule or metric of your own is set.')).toBe(true)
})

test('notes and the task list are your own text, kept in order, and broken entries are dropped', () => {
  expect(asNotes([{ at: 1, text: 'a' }, { at: 2 }, null, 'x']).length).toBe(1)
  const notes = [{ at: NOW - 100 * DAY, text: 'Deploys go through the staging branch', src: 'README' }, { at: NOW, text: 'Tests need the fixture server' }]
  const lines = noteLines(notes, 'shop', NOW)
  expect(lines[0]).toBe('1. Deploys go through the staging branch (source: README) · 2026-08-10, over 90 days old: check it still holds')
  expect(lines[1]).toBe('2. Tests need the fixture server · 2026-11-18')
  expect(noteLines([], 'shop', NOW)[0]).toBe('No note is kept for shop. /usage-pro note add <text> keeps one on this computer; nothing is kept unless you add it.')
  const tasks = asTasks([{ at: 3, text: 'later', priority: 0 }, { at: 2, text: 'urgent', priority: 2 }, { at: 1, text: 'first', priority: 0 }, { text: 'broken' }])
  expect(ordered(tasks).map(t => t.text)).toEqual(['urgent', 'first', 'later'])
  expect(queueLines(tasks)[0]).toBe('1. !! urgent · added 1970-01-01')
  expect(queueLines([])[0]?.startsWith('The task list is empty.')).toBe(true)
})

test('a prompt leaves a fingerprint that is alike for alike prompts and tells nothing of the text', () => {
  const a = fingerprint('Please rename the function parseRows to readRows in the scan module and update every caller of it')
  const b = fingerprint('please rename the function parseRows to readRows in the scan module, and update every caller of it!')
  const c = fingerprint('Write a changelog entry for the new encryption of device files and mention the passphrase setting')
  expect(a).toBe(b)
  expect(distance(a, c) > 3).toBe(true)
  expect(fingerprint('too short')).toBe(0)
  expect(distance(0b1011, 0b0001)).toBe(2)
  const seen = [{ at: NOW - 2 * DAY, fp: a, chars: 95, usd: 1.5 }, { at: NOW - 20 * DAY, fp: c, chars: 97 }]
  expect(duplicateOf(seen, b, 97, NOW)?.usd).toBe(1.5)
  // Older than two weeks, far in length, sent a moment ago, or too short to tell: no match.
  expect(duplicateOf(seen, c, 97, NOW)).toBe(undefined)
  expect(duplicateOf(seen, a, 400, NOW)).toBe(undefined)
  expect(duplicateOf([{ at: NOW - 5_000, fp: a, chars: 95 }], a, 95, NOW)).toBe(undefined)
  expect(duplicateOf(seen, 0, 95, NOW)).toBe(undefined)
  expect(asSeen([{ at: 1, fp: 2, chars: 3 }, { at: 'x' }, null]).length).toBe(1)
})

test('progress is your own count of milestones, projected with a range that says what it assumes', () => {
  expect(progressLines(undefined, 0, NOW)[0]?.startsWith('No milestones are set for this task.')).toBe(true)
  const p = { total: 5, done: 2, startedAt: NOW - HOUR, usdAtStart: 1 }
  const lines = progressLines(p, 5, NOW)
  expect(lines[0]).toBe('2 of 5 milestones done (40%), $4.00 and 1h 00m so far.')
  expect(lines[1]).toBe('At the pace so far the rest costs about $6.00 (between $3.00 and $12.0), and takes about 1h 30m.')
  expect(progressLines({ ...p, done: 0 }, 5, NOW)[1]).toBe('No milestone is done yet, so there is nothing to project from.')
  expect(progressLines({ ...p, done: 5 }, 5, NOW)[1]).toBe('All milestones are done.')
})

test("a project's forecast comes from its own recent days and needs five of them", () => {
  const days = new Map<string, { usd: number }>()
  const key = (back: number) => {
    const d = new Date(NOW - back * DAY)

    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  }
  for (const back of [1, 2, 3]) days.set(key(back), { usd: 2 })
  expect(forecastLines(days, 'shop', NOW, 0)).toEqual(['shop: 3 days with usage in the last 30. A forecast needs five.'])
  for (const back of [4, 5, 6, 7, 8, 9, 10]) days.set(key(back), { usd: 4 })
  const lines = forecastLines(days, 'shop', NOW, 50)
  expect(lines[0]).toBe('shop: $34.0 over the last 30 days, on 10 of them ($4.00 on a usual day of work, half of the days between $2.00 and $4.00).')
  expect(lines[1]).toBe('The next 30 days at that pace: about $34.0 (between $20.0 and $40.0).')
  expect(lines[2]).toBe("That is 68% of the project's budget of $50.0 a month.")
  expect(forecastLines(days, 'shop', NOW, 20)[2]).toBe("That is over the project's budget of $20.0 a month.")
})

test('a failure is sorted by whether trying again can help, and the log keeps no more than a hundred lines', () => {
  expect(classify('GitHub is not reachable from here')).toEqual({ code: 'transient', isTransient: true })
  expect(classify('GitHub answered 503')).toEqual({ code: 'transient', isTransient: true })
  expect(classify('GitHub did not accept the token (401)')).toEqual({ code: 'permission', isTransient: false })
  expect(classify('fs.read failed: ENOENT')).toEqual({ code: 'missing', isTransient: false })
  expect(classify('the store is full')).toEqual({ code: 'full', isTransient: false })
  expect(classify('that file is not JSON')).toEqual({ code: 'format', isTransient: false })
  expect(classify('something odd')).toEqual({ code: 'unknown', isTransient: false })
  expect(logLines([])).toEqual(['The log is empty: nothing has failed.'])
  const many = Array.from({ length: 130 }, (_, i) => ({ at: NOW + i, level: 'error' as const, area: 'sync', code: 'transient', msg: `try ${i}`, s: 'abc123' }))
  expect(asLog(many).length).toBe(100)
  const lines = logLines(asLog(many))
  expect(lines.length).toBe(26)
  expect(lines[0]?.endsWith('· error · sync/transient · try 129 · chat abc123')).toBe(true)
  expect(asLog([{ at: 1 }, null, 'x'])).toEqual([])
})

test('what was learned, what the app offers and what the context is made of are each listed plainly', () => {
  expect(learningLines([{ name: 'Your breaks', key: 'breaks', count: 12, what: 'break lengths' }, { name: 'Routing', key: 'routing', count: 0, what: 'decisions' }]).slice(0, 2)).toEqual(['Your breaks: 12 break lengths · /usage-pro learning reset breaks', 'Routing: 0 decisions'])
  expect(capabilityLines([{ name: 'Panes', state: 'no', note: 'numbers come as text' }, { name: 'The clipboard', state: 'unknown', note: 'x' }]).slice(0, 2)).toEqual(['Panes: not available here · numbers come as text', 'The clipboard: not seen yet · x'])
  expect(contextMapLines(null)[0]?.startsWith('The context has not been measured yet')).toBe(true)
  const map = contextMapLines({ at: NOW, total: 100_000, messages: 5, kinds: [{ kind: 'messages', tokens: 20_000, count: 4 }, { kind: 'tool results', tokens: 80_000, count: 2 }], items: [{ label: 'Read big.json', tokens: 70_000, kind: 'tool results' }, { label: 'hello', tokens: 100, kind: 'messages' }] })
  expect(map.slice(0, 5)).toEqual(['The context of 100k tokens, measured 2026-11-18:', 'tool results: 80k tokens in 2 parts (80%)', '  └ Read big.json: 70k', 'messages: 20k tokens in 4 parts (20%)', '  └ hello: 100'])
})
