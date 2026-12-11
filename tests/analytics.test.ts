import { expect, test } from 'claude-code/testing'

import {
  activity,
  activityLines,
  agentLines,
  asReqs,
  callKey,
  dashboardTopics,
  dayStart,
  effortLines,
  explorerLines,
  exportText,
  latencyLines,
  matches,
  mcpLines,
  parseExport,
  parseFilter,
  parseMetrics,
  periodDue,
  rangeLines,
  replayLines,
  reportText,
  retryLines,
  scoreLines,
  successLines,
  sumRange,
  systemLines,
  toolLines,
  treeLines,
} from '../hooks/analytics'
import type { AgentNode, Req, ToolUse } from '../hooks/analytics'
import type { Decision } from '../hooks/routing'
import type { ScanCache } from '../hooks/scan'
import type { TurnTag } from '../types'

const local = (y: number, m: number, d: number, h = 0) => new Date(y, m - 1, d, h).getTime()
// Noon on a Wednesday, in whatever zone the test runs in.
const NOW = local(2026, 11, 18, 12)
const HOUR = 3_600_000

const req = (at: number, more: Partial<Req> = {}): Req => ({ at, ms: 2_000, model: 'claude-opus-5-5', in: 100, out: 400, read: 50_000, write: 0, usd: 0.02, s: 'aaaaaa', ...more })

test('a range holds both days named, starts at local midnight, and a day of 23 hours is still one day', () => {
  expect(parseFilter('range=today', NOW)).toEqual({ from: local(2026, 11, 18), to: local(2026, 11, 19), label: '2026-11-18', errors: [] })
  expect(parseFilter('range=yesterday', NOW).from).toBe(local(2026, 11, 17))
  const week = parseFilter('range=7d', NOW)
  expect([week.from, week.to]).toEqual([local(2026, 11, 12), local(2026, 11, 19)])
  expect(week.label).toBe('2026-11-12 to 2026-11-18')
  // The week starts on Monday; the month on its first; last month ends where this one starts.
  expect(parseFilter('range=week', NOW).from).toBe(local(2026, 11, 16))
  expect(parseFilter('range=month', NOW).from).toBe(local(2026, 11, 1))
  const last = parseFilter('range=last-month', NOW)
  expect([last.from, last.to]).toEqual([local(2026, 10, 1), local(2026, 11, 1)])
  // The last Sunday of March and of October are the days the clocks change where they do: each is one whole day.
  for (const [m, d] of [[3, 29], [10, 25]] as const) {
    const one = parseFilter(`range=2026-0${m}-${d}`.replace('-010', '-10'), NOW)
    expect([one.from, one.to]).toEqual([local(2026, m, d), local(2026, m, d + 1)])
  }
  const span = parseFilter('range=2026-03-28..2026-03-30', NOW)
  expect([span.from, span.to]).toEqual([local(2026, 3, 28), local(2026, 3, 31)])
  expect(dayStart(local(2026, 3, 29, 15))).toBe(local(2026, 3, 29))
  expect(parseFilter('range=all', NOW)).toEqual({ from: undefined, to: undefined, label: 'no filter', errors: [] })
  // What is not understood is said, never guessed.
  expect(parseFilter('range=2026-03-30..2026-03-28', NOW).errors.length).toBe(1)
  expect(parseFilter('range=soon colour=red opus min=x', NOW).errors).toEqual([
    '"soon" is no range: use today, yesterday, 7d, week, month, last-month, all, a day or first..last (YYYY-MM-DD)',
    '"colour" is no filter: range, model, project, agent, tool and min are',
    '"opus" is not a filter: use name=value',
    '"x" is no amount',
  ])
})

test('filters narrow together: every one given has to hold', () => {
  const f = parseFilter('range=today model=opus agent=main min=0.01', NOW)
  expect(f.label).toBe('2026-11-18, model opus, agent main, at least $0.01')
  expect(matches(req(NOW), f)).toBe(true)
  expect(matches(req(NOW - 24 * HOUR), f)).toBe(false)
  expect(matches(req(NOW, { model: 'claude-sonnet-5-5' }), f)).toBe(false)
  expect(matches(req(NOW, { agent: 'a1' }), f)).toBe(false)
  expect(matches(req(NOW, { usd: 0.001 }), f)).toBe(false)
  // The end of a range is not in it; its start is.
  expect(matches(req(local(2026, 11, 19)), f)).toBe(false)
  expect(matches(req(local(2026, 11, 18)), f)).toBe(true)
  expect(matches(req(NOW, { agent: 'a1' }), parseFilter('agent=explore', NOW), () => 'Explore')).toBe(true)
})

const AGENTS = new Map<string, AgentNode>([
  ['a1', { id: 'a1', type: 'Explore', at: NOW, ms: 30_000, tokens: 9_000, thinking: 1_200, tools: 4, model: 'claude-haiku-5-5' }],
  ['a2', { id: 'a2', type: 'general-purpose', at: NOW + 1, parent: 'a1' }],
])

test('the explorer lists what is kept, says where it came from, and broken records are dropped', () => {
  const reqs = [req(NOW - 60_000), req(NOW, { agent: 'a1', model: 'claude-haiku-5-5', usd: 0.001, effort: 'low' })]
  const lines = explorerLines(reqs, parseFilter('', NOW), AGENTS, 300)
  expect(lines[0]).toBe('**2 requests** (no filter): $0.02, 800 tokens written, 100k read from the cache.')
  expect(lines[1]?.includes('· Haiku 5.5 · Explore · in 50k (cache 50k) · out 400 · <$0.01 · 2.0s · low')).toBe(true)
  expect(lines[2]?.includes('· Opus 5.5 · main ·')).toBe(true)
  expect(lines.at(-1)).toBe('Seen live by this plugin as each request finished; 2 kept (the newest 300 are kept across chats). No prompt or reply text is kept. Filters: range= model= agent= min=.')
  expect(explorerLines(reqs, parseFilter('model=fable', NOW), AGENTS, 0)).toEqual(['No kept request matches (model fable). 2 are kept.'])
  expect(explorerLines(reqs, parseFilter('nope', NOW), AGENTS, 0)).toEqual(['"nope" is not a filter: use name=value'])
  expect(asReqs([req(1), null, { at: 'x' }, { at: 2, model: 'm' }], 10).length).toBe(1)
  expect(asReqs('nope')).toEqual([])
  expect(asReqs([req(1), req(2), req(3)], 2).map(r => r.at)).toEqual([2, 3])
})

const tag = (at: number, more: Partial<TurnTag> = {}): TurnTag => ({ at, ms: 60_000, usd: 0.5, steps: 4, hit: 0.9, ...more })

test("a chat's events replay in order, and those before it began are left out", () => {
  const lines = replayLines([tag(NOW + 2_000, { effort: 'high', ctx: 120_000 })], [{ at: NOW + 1_000, text: 'model changed to Sonnet 5.5' }, { at: NOW - 5_000, text: 'earlier chat' }], NOW)
  expect(lines.length).toBe(3)
  expect(lines[0]?.endsWith('· model changed to Sonnet 5.5')).toBe(true)
  expect(lines[1]?.endsWith('· turn done: 4 requests, $0.50, 1m 00s, 90% from the cache, effort high, context 120k')).toBe(true)
  expect(replayLines([], [], NOW)).toEqual(['Nothing has happened in this chat yet.'])
})

test('subagents are counted by kind, unknown ones stay unknown, and thinking tokens are not added on top', () => {
  const reqs = [req(NOW, { usd: 0.6 }), req(NOW, { agent: 'a1', usd: 0.3 }), req(NOW, { agent: 'a2', usd: 0.05 }), req(NOW, { agent: 'zz', usd: 0.05 })]
  const lines = agentLines(reqs, AGENTS)
  expect(lines[0]).toBe('Main chat: 1 requests, $0.60 (60%).')
  expect(lines[1]).toBe('Explore: 1 agent, 1 requests, $0.30 (30%), 2s of model time.')
  expect(lines.some(l => l.startsWith('unknown (spawn not seen): 1 agent, 1 requests, $0.05 (5%)'))).toBe(true)
  expect(lines.some(l => l.startsWith('Thinking tokens, as the app reports them for finished subagents: 1.2k over 1 agent. They are part of the output tokens above, not on top.'))).toBe(true)
  expect(agentLines([req(NOW)], new Map())).toEqual(['No subagent has run in this chat.'])
  const tree = treeLines(reqs, AGENTS)
  expect(tree[0]).toBe('main chat')
  expect(tree[1]).toBe('  └ Explore (Haiku 5.5): 1 requests, $0.30, 30s, 4 tool calls')
  expect(tree[2]).toBe('    └ general-purpose: 1 requests, $0.05, still running or not reported')
  expect(tree.at(-1)).toBe("Each line is that agent's own requests: a parent's figure does not include its children's.")
})

const use = (tool: string, input: unknown, more: Partial<ToolUse> = {}): ToolUse => ({ at: NOW, tool, ms: 1_000, ok: true, size: 4_000, key: callKey(tool, input), ...more })

test('tools are counted by what their results cost to carry, repeats by tool and input, MCP by server', () => {
  expect(callKey('Read', { file: 'a.ts' })).toBe(callKey('Read', { file: 'a.ts' }))
  expect(callKey('Read', { file: 'a.ts' }) === callKey('Read', { file: 'b.ts' })).toBe(false)
  expect(callKey('Read', { file: 'a.ts' }).includes('a.ts')).toBe(false)
  const tools = [
    use('Read', { file: 'a.ts' }, { size: 40_000 }),
    use('Read', { file: 'a.ts' }, { size: 40_000, at: NOW + 1_000 }),
    use('Bash', { command: 'npm test' }, { ok: false, at: NOW + 2_000 }),
    use('Bash', { command: 'npm test -- -u' }, { at: NOW + 30_000 }),
    use('mcp__drive__search_files', { q: 'x' }, { at: NOW + 40_000 }),
  ]
  const lines = toolLines(tools, 'claude-opus-5-5', '5m', 10)
  expect(lines[0]).toBe('5 tool calls, 1 failed, 5s of tool time.')
  // 80,000 characters are about 20k tokens: Opus takes them in for $0.10 and re-reads them for $0.004.
  expect(lines[1]).toBe('Read: 2 calls, 1 repeated · 2s · results ≈ 20k tokens: $0.10 to take in, <$0.01 on each later request')
  expect(lines.some(l => l.startsWith('Bash: 2 calls, 1 failed · 2s'))).toBe(true)
  expect(lines.some(l => l.startsWith('Carried for 10 more requests, all of these results would cost about $'))).toBe(true)
  expect(toolLines(tools, 'claude-opus-5-5', '5m', 0, parseFilter('tool=bash', NOW))[0]).toBe('2 tool calls, 1 failed, 2s of tool time.')
  expect(toolLines([], 'claude-opus-5-5', '5m', 0)).toEqual(['No tool call has been seen in this chat.'])
  expect(mcpLines(tools)[0]).toBe('1 MCP calls to 1 server; 20% of all tool calls.')
  expect(mcpLines(tools)[1]).toBe('drive: 1 call · 1s · results ≈ 1.0k tokens')
  expect(mcpLines(tools.slice(0, 2))).toEqual(['No MCP tool has been called in this chat.'])
  const again = retryLines(tools, [tag(NOW, { steps: 30 })])
  expect(again[0]).toBe('1 calls repeated an earlier call with the same input (1 distinct): about 10k tokens of results that were already in the context.')
  expect(again[1]).toBe('Read: the same input 2 times')
  expect(again[2]).toBe('1 failed call was followed by the same tool again within two minutes (1s spent on the failed ones).')
  expect(again[3]).toBe('1 turn made 25 or more requests.')
  expect(again.at(-1)?.startsWith('Confidence: a repeat is certain (the same tool and input); that it was avoidable is not. 1 of 5 calls failed in all.')).toBe(true)
  expect(retryLines([use('Read', 1)], [])).toEqual(['Nothing in this chat looks repeated or retried.'])
})

const decision = (more: Partial<Decision>): Decision => ({ id: 'd', at: NOW, kind: 'code', complexity: 3, confidence: 0.7, chars: 40, from: 'claude-opus-5-5', to: 'claude-opus-5-5', effort: 'high', mode: 'shadow', applied: false, reasons: [], ...more } as Decision)
const OUT = { usd: 0.4, steps: 3, ms: 9_000, model: 'claude-opus-5-5', input: 1, output: 1, read: 1, write: 1 }

test('efforts, latency, activity and success are reported with what they rest on', () => {
  expect(effortLines([tag(1), tag(2)], [])).toEqual(['Effort comparison: needs three finished turns with a known effort first.'])
  const turns = [tag(1, { effort: 'high', usd: 1 }), tag(2, { effort: 'high', usd: 3 }), tag(3, { effort: 'low', usd: 0.1, ms: 5_000, steps: 1 })]
  const efforts = effortLines(turns, [decision({ rating: 'good' }), decision({ rating: 'bad' })])
  expect(efforts[0]).toBe('high: 2 turns · median $3.00 and 1m 00s · 4 requests a turn · rated good 1 of 2')
  expect(efforts[1]).toBe('low: 1 turn · median $0.10 and 5s · 1 requests a turn')

  expect(latencyLines([req(1)], [])).toEqual(['Latency needs five timed requests: 1 so far.'])
  const timed = [1_000, 2_000, 3_000, 4_000, 20_000].map((ms, i) => req(NOW + i, { ms, out: 400 }))
  const lat = latencyLines(timed, turns)
  expect(lat[0]).toBe('A request takes 3.0s at the median and 20.0s at the slowest tenth (5 requests).')
  expect(lat[1]?.startsWith('Output arrives at about 133 tokens a second')).toBe(true)
  expect(lat[2]).toBe('A turn takes 1m 00s at the median and 1m 00s at the slowest tenth, tools included.')
  // A request too short or too small to time is left out of the speed, not counted as fast.
  expect(latencyLines(timed.map(r => ({ ...r, out: 10 })), [])[1]).toBe('Output speed: not enough requests with at least 50 output tokens and half a second to say.')

  // Three requests a minute apart, then one after a long break: two stretches, two minutes of work.
  const times = [0, 60_000, 120_000, 2 * HOUR].map(x => local(2026, 11, 18, 9) + x)
  expect(activity(times)).toEqual({ spans: [{ from: times[0], to: times[2] }, { from: times[3], to: times[3] }], activeMs: 120_000 })
  const act = activityLines(times.map(t => req(t)), NOW)
  expect(act[0]).toBe('2026-11-18: active 2m 00s in 2 stretches (09:00 to 11:00), 4 requests')
  expect(activityLines([], NOW)).toEqual(['No request is kept yet to measure activity from.'])

  expect(successLines([], [tag(1), tag(2)])).toEqual([
    'Tasks you rated: 0 good, 0 bad. Not rated: 2 (unknown, counted as neither).',
    'Cost per successful task: no task is rated good yet, so there is nothing to divide by. /usage-pro rate good|bad rates the last turn.',
    '0 routed turns have a known cost. A rating is your own word; nothing here judges a result for you.',
  ])
  const done = successLines([decision({ rating: 'good', outcome: OUT }), decision({ rating: 'bad', outcome: OUT }), decision({})], [])
  expect(done[0]).toBe('Tasks you rated: 1 good, 1 bad. Not rated: 1 (unknown, counted as neither).')
  expect(done[1]).toBe('Cost per successful task: $0.80 ($0.80 spent on the 2 rated tasks, bad ones included, over 1 good ones).')
})

test('the efficiency score shows every part it is made of', () => {
  expect(scoreLines({ hit: 0, requests: 2, repeats: 0, toolCalls: 0, fails: 0, turnUsd: 0, baselineTurnUsd: 0, coldUsd: 0, spentUsd: 0 })).toEqual(['An efficiency score needs five requests in this chat: 2 so far.'])
  const best = scoreLines({ hit: 0.95, requests: 20, repeats: 0, toolCalls: 30, fails: 0, turnUsd: 0.5, baselineTurnUsd: 0.5, coldUsd: 0, spentUsd: 10 })
  expect(best[0]).toBe('Efficiency in this chat: **100 of 100**.')
  const poor = scoreLines({ hit: 0.45, requests: 20, repeats: 5, toolCalls: 30, fails: 5, turnUsd: 3, baselineTurnUsd: 1, coldUsd: 5, spentUsd: 10 })
  expect(poor.slice(0, 5)).toEqual([
    'Efficiency in this chat: **20 of 100**.',
    'Cache reuse: 20 of 40 · 45% of prompt tokens read from the cache (90% earns all points)',
    'Cold starts: 0 of 20 · $5.00 of $10.0 went on re-writing a cold cache (a quarter loses all points)',
    'Repeats and failures: 0 of 20 · 5 repeated and 5 failed of 30 tool calls (a third loses all points)',
    'Cost per turn: 0 of 20 · $3.00 a turn against your usual $1.00',
  ])
  expect(scoreLines({ hit: 0.9, requests: 9, repeats: 0, toolCalls: 0, fails: 0, turnUsd: 1, baselineTurnUsd: 0, coldUsd: 0, spentUsd: 1 })[4]).toBe('Cost per turn: 10 of 20 · no baseline of your own yet: half the points')
})

test('the system prompt is shown by section name and size, never by text', () => {
  expect(systemLines([], 'claude-opus-5-5', '5m')[0]?.startsWith('The system prompt has not been composed')).toBe(true)
  const lines = systemLines([{ id: 'tools', tokens: 30_000, scope: 'shared' }, { id: 'memory', tokens: 10_000, scope: 'session' }], 'claude-opus-5-5', '5m')
  expect(lines[0]).toBe('The system prompt is about 40k tokens in 2 sections: <$0.01 on every request while the cache is warm, $0.20 when it is cold.')
  expect(lines[1]).toBe('tools: ≈ 30k tokens (75%) · shared')
  expect(lines[2]).toBe('memory: ≈ 10k tokens (25%) · session')
})

const H = (y: number, m: number, d: number, h: number) => Math.floor(local(y, m, d, h) / HOUR)
// One request of 1M output tokens: $20 on Opus 5.5, $10 on Sonnet 5.5.
const row = (hour: number, model: number) => [hour, model, 1, 0, 1_000_000, 0, 0, 0, model === 0 ? 20_000_000 : 10_000_000]
const CACHE: ScanCache = {
  v: 2,
  files: {
    a: { size: 1, mtimeMs: 1, sessionId: 's1', cwd: '/work/app', last: NOW, models: ['claude-opus-5-5', 'claude-sonnet-5-5'], rows: [row(H(2026, 11, 18, 9), 0), row(H(2026, 11, 17, 23), 1), row(H(2026, 11, 10, 9), 0)] },
    b: { size: 1, mtimeMs: 1, sessionId: 's2', cwd: '/work/=secret', last: NOW, models: ['claude-opus-5-5'], rows: [row(H(2026, 11, 18, 0), 0)] },
  },
}
const name = (cwd: string) => cwd.split('/').pop() ?? ''

test('a range of the transcripts is summed by day, model and project, with the edges where they belong', () => {
  const today = sumRange(CACHE, parseFilter('range=today', NOW), name)
  // Midnight belongs to today; 23:00 the evening before does not.
  expect([today.total.req, today.total.usd, today.files]).toEqual([2, 40, 2])
  expect([...today.days.keys()]).toEqual(['2026-11-18'])
  const week = sumRange(CACHE, parseFilter('range=7d', NOW), name)
  expect([week.total.req, week.total.usd]).toEqual([3, 50])
  const narrowed = sumRange(CACHE, parseFilter('range=all model=opus project=app', NOW), name)
  expect([narrowed.total.req, narrowed.total.usd, narrowed.files]).toEqual([2, 40, 1])
  const lines = rangeLines(week, parseFilter('range=7d', NOW))
  expect(lines[0]).toBe('**2026-11-12 to 2026-11-18**: $50.0 · 3 requests · 3.00M tokens written · 0% of prompt tokens from the cache · 2 chats · 2 days with usage.')
  expect(lines[1]).toBe('Model Opus 5.5: $40.0 · 2 requests')
  expect(rangeLines(sumRange(CACHE, parseFilter('model=fable', NOW), name), parseFilter('model=fable', NOW))).toEqual(['No usage matches (model fable).'])
})

test('an export hashes project names unless asked, and a cell a spreadsheet would run is made plain text', () => {
  expect(parseExport('csv by=project range=7d names=yes save')).toEqual({ options: { format: 'csv', by: 'project', names: true }, rest: 'range=7d', isSave: true })
  expect(parseExport('')).toEqual({ options: { format: 'json', by: 'day', names: false }, rest: '', isSave: false })
  const f = parseFilter('range=7d', NOW)
  const sum = sumRange(CACHE, f, name)
  const hashed = exportText(sum, f, { format: 'csv', by: 'project', names: false }, NOW)
  expect(hashed.includes('app') || hashed.includes('secret')).toBe(false)
  expect(hashed.split('\n')[0]).toBe('project,req,input,output,cacheRead,write5m,write1h,usd')
  const named = exportText(sum, f, { format: 'csv', by: 'project', names: true }, NOW)
  expect(named.split('\n').slice(1, 3)).toEqual(['app,2,0,2000000,0,0,0,30', "'=secret,1,0,1000000,0,0,0,20"])
  const json = JSON.parse(exportText(sum, f, { format: 'json', by: 'day', names: false }, NOW)) as { kind: string; filter: string; projectNames: string; rows: { day: string; usd: number }[] }
  expect([json.kind, json.filter, json.projectNames]).toEqual(['usage-pro-export', '2026-11-12 to 2026-11-18', 'not included'])
  expect(json.rows).toEqual([
    { day: '2026-11-17', req: 1, input: 0, output: 1_000_000, cacheRead: 0, write5m: 0, write1h: 0, usd: 10 },
    { day: '2026-11-18', req: 2, input: 0, output: 2_000_000, cacheRead: 0, write5m: 0, write1h: 0, usd: 40 },
  ])
})

test('a report holds only the parts chosen, and names no project unless asked', () => {
  expect(parseMetrics('')).toEqual({ metrics: ['total', 'models', 'cache'], unknown: [] })
  expect(parseMetrics('days, projects prompts')).toEqual({ metrics: ['projects', 'days'], unknown: ['prompts'] })
  const f = parseFilter('range=7d', NOW)
  const sum = sumRange(CACHE, f, name)
  const quiet = reportText(sum, f, ['total', 'projects'], false, NOW)
  expect(quiet.startsWith('# Usage report: 2026-11-12 to 2026-11-18\n\nMade 2026-11-18 on this computer.')).toBe(true)
  expect(quiet.includes('**Total:** $50.0 over 3 requests, 2 days with usage.')).toBe(true)
  expect(quiet.includes('| Project 1 | $30.0 | 2 | 2.00M |') && !quiet.includes('app') && !quiet.includes('Opus')).toBe(true)
  expect(reportText(sum, f, ['projects'], true, NOW).includes('| app | $30.0 | 2 | 2.00M |')).toBe(true)
})

test('a periodic summary is due once the week or month is over, and only once', () => {
  expect(periodDue('off', NOW, '')).toBe(undefined)
  expect(periodDue('weekly', NOW, '')).toEqual({ key: 'w-2026-11-09', filter: 'range=2026-11-09..2026-11-15' })
  expect(periodDue('weekly', NOW, 'w-2026-11-09')).toBe(undefined)
  expect(periodDue('monthly', NOW, '')).toEqual({ key: 'm-2026-10', filter: 'range=last-month' })
  expect(periodDue('monthly', local(2026, 1, 5), '')?.key).toBe('m-2025-12')
  expect(dashboardTopics('pace, Cache; nope score', ['pace', 'cache', 'score'])).toEqual({ topics: ['pace', 'cache', 'score'], unknown: ['nope'] })
})
