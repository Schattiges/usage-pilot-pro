import { expect, test } from 'claude-code/testing'

import {
  allowlist,
  asDecisions,
  boundEffort,
  classify,
  escalationLines,
  failureSignals,
  historyLines,
  LADDER,
  parallelLines,
  parseProfile,
  perf,
  perfLines,
  profileLines,
  recommend,
  routeLines,
  savingsLines,
  weights,
} from '../hooks/routing'
import type { Decision, RouteInput } from '../hooks/routing'

const input = (more: Partial<RouteInput> = {}): RouteInput => ({
  task: classify('rename the function foo to bar'),
  model: 'claude-opus-5-5',
  allowed: [...LADDER],
  contextTokens: 5_000,
  isWarm: true,
  ttl: '5m',
  limitPercent: 20,
  stopPercent: 100,
  weights: { quality: 1, cost: 1, speed: 1 },
  decisions: [],
  ...more,
})

const decision = (more: Partial<Decision> = {}): Decision => ({
  id: Math.random().toString(36),
  at: 1,
  kind: 'edit',
  complexity: 2,
  confidence: 0.7,
  chars: 30,
  from: 'claude-opus-5-5',
  to: 'claude-sonnet-5-5',
  effort: 'medium',
  mode: 'apply',
  applied: true,
  reasons: [],
  ...more,
})

test('a prompt is classified by rules, in English and German, with what the verdict rests on (04.08, 04.09)', async () => {
  expect([classify('hi').kind, classify('hi').complexity]).toEqual(['chat', 1])
  expect(classify('Why is the sky blue?').kind).toBe('question')
  expect([classify('fix the crash in src/a.ts').kind, classify('fix the crash in src/a.ts').complexity]).toEqual(['debug', 3])
  expect(classify('Der Import geht nicht, bitte Fehler finden').kind).toBe('debug')
  expect(classify('Baue eine neue Seite für die Einstellungen').kind).toBe('build')
  // A whole-codebase job across named files is as hard as it gets; a typo fix is as easy.
  const big = classify('migrate all handlers in src/a.ts, src/b.ts and src/c.ts to the new API and implement tests')
  expect([big.complexity, big.why.includes('3 files named or attached'), big.why.includes('asks for the whole of something')]).toEqual([5, true, true])
  expect(classify('quick: rename this variable').complexity).toBe(1)
  // No task word at all: a question, and it says it is unsure.
  const vague = classify('the thing from yesterday with the weird colours in it')
  expect([vague.kind, vague.confidence, vague.why[0]]).toEqual(['question', 0.4, 'no task word found: taken as a question'])
})

test('the weakest allowed model that fits is picked, and a warm cache can make staying cheaper (04.01, 04.03, 04.16, 04.17)', async () => {
  // A small edit on Opus with a small context: Sonnet is enough.
  const down = recommend(input())
  expect([down.model, down.isChange, down.effort]).toEqual(['claude-sonnet-5-5', true, 'medium'])
  // The same edit with 600k tokens warm on Opus: writing them anew on Sonnet does not pay back within three turns.
  const stay = recommend(input({ contextTokens: 600_000, usual: { steps: 2, output: 500 } }))
  expect([stay.model, stay.isChange]).toEqual(['claude-opus-5-5', false])
  expect(stay.reasons.some(r => r.startsWith('switching to Sonnet 5.5 would write the warm context anew'))).toBe(true)
  // A cold cache has nothing to lose: the cheaper model is taken.
  expect(recommend(input({ contextTokens: 600_000, isWarm: false })).model).toBe('claude-sonnet-5-5')
  // Only allowed models are ever named; with none allowed the model stays and says why.
  const hard = input({ task: classify('migrate all handlers in src/a.ts, src/b.ts and src/c.ts and implement tests'), model: 'claude-sonnet-5-5' })
  expect(recommend(hard).model).toBe('claude-fable-5-2')
  expect(recommend({ ...hard, allowed: allowlist('haiku sonnet opus') }).model).toBe('claude-opus-5-5')
  const none = recommend({ ...hard, allowed: [] })
  expect([none.model, none.reasons.some(r => r.startsWith('no model is allowed for routing'))]).toEqual(['claude-sonnet-5-5', true])
  expect(routeLines(down, 'claude-opus-5-5')[0]).toBe('Suggested: **Sonnet 5.5** at medium effort, instead of Opus 5.5.')
})

test('limits, weights, bounds, a project profile and your own ratings all move the pick (04.02, 04.04–04.07, 04.18, 04.26)', async () => {
  const plan = input({ task: classify('design the architecture for the sync service'), model: 'claude-sonnet-5-5' })
  expect(recommend(plan).model).toBe('claude-opus-5-5')
  // Near the limit, or with cost weighed above the rest, it stays one tier lower.
  expect(recommend({ ...plan, limitPercent: 92 }).model).toBe('claude-sonnet-5-5')
  expect(recommend({ ...plan, weights: weights('cost=5') }).model).toBe('claude-sonnet-5-5')
  expect(recommend({ ...plan, weights: weights('quality=9, cost=1') }).model).toBe('claude-fable-5-2')
  expect(weights('quality=2, speed=x, cost=99')).toEqual({ quality: 2, cost: 1, speed: 1 })
  // Effort stays inside the bounds, whatever the task asks for.
  expect([recommend(plan).effort, recommend({ ...plan, effortMax: 'medium' }).effort, recommend(input({ effortMin: 'high' })).effort]).toEqual(['high', 'medium', 'high'])
  expect([boundEffort('max', 'low', 'high'), boundEffort('nonsense'), boundEffort('low', 'xhigh', 'medium')]).toEqual(['high', 'medium', 'xhigh'])
  // A project's profile outranks the rules.
  const fixed = recommend({ ...plan, profile: { model: 'haiku', effort: 'low' } })
  expect([fixed.model, fixed.effort]).toEqual(['claude-haiku-5-5', 'low'])
  // Five rated edits on Sonnet, three of them bad: Sonnet is stepped over for edits.
  const rated = [1, 2, 3, 4, 5].map(i =>
    decision({ rating: i <= 3 ? 'bad' : 'good', outcome: { usd: 1, steps: 2, ms: 1000, model: 'claude-sonnet-5-5', input: 0, output: 0, read: 0, write: 0 } }),
  )
  const learned = recommend(input({ decisions: rated }))
  expect([learned.model, learned.reasons.includes('your own ratings count against Sonnet 5.5 for edit tasks')]).toEqual(['claude-opus-5-5', true])
})

test('after signs of failure it advises and switches nothing (04.10–04.12)', async () => {
  expect(failureSignals('thanks, next step please', undefined, [])).toEqual([])
  const signals = failureSignals('das geht immer noch nicht', { usd: 1, steps: 30, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, ms: 5 }, [
    decision({ rating: 'bad' }),
    decision({ rating: 'bad' }),
  ])
  expect(signals).toEqual(['the prompt says the last answer did not work', 'the last turn took 30 requests', 'you rated 2 of the last 3 turns as bad'])
  const lines = escalationLines(signals, 'claude-sonnet-5-5', 'medium', allowlist('sonnet opus'))
  expect(lines[1]).toBe('You could switch to Opus 5.5: about 2.0× the price per token, and the context is written anew once.')
  expect(lines[2]).toBe('Or raise the effort to high: more thinking per request, more output tokens.')
  expect(lines[lines.length - 1]).toBe('This is advice. Nothing is switched after a failure, in any mode.')
  expect(escalationLines(signals, 'claude-opus-5-5', 'max', allowlist('opus'))[1]?.startsWith('You are already on the strongest allowed model and effort')).toBe(true)
  expect(escalationLines([], 'claude-opus-5-5', 'max', [])).toEqual(['No sign that the last answers failed.'])
})

test('history keeps no prompt text; performance and savings say what they rest on (04.13, 04.21, 04.24)', async () => {
  const out = (model: string) => ({ usd: 2, steps: 4, ms: 60_000, model, input: 0, output: 1_000_000, read: 0, write: 0 })
  const list = [
    decision({ at: 1, outcome: out('claude-sonnet-5-5'), rating: 'good' }),
    decision({ at: 2, mode: 'shadow', applied: false, outcome: out('claude-opus-5-5') }),
    decision({ at: 3, to: 'claude-opus-5-5', outcome: out('claude-opus-5-5') }),
    decision({ at: 4 }),
  ]
  expect(Object.keys(list[0] ?? {}).some(k => /text|prompt/i.test(k))).toBe(false)
  expect(asDecisions([...list, null, { id: 5 }, 'x']).length).toBe(4)
  expect(asDecisions('junk')).toEqual([])
  const rows = perf(list)
  expect(rows.map(r => [r.model, r.kind, r.n, r.good])).toEqual([['Sonnet 5.5', 'edit', 1, 1], ['Opus 5.5', 'edit', 2, 0]])
  expect(perfLines(list)[0]?.endsWith('· too few to compare')).toBe(true)
  const saved = savingsLines(list)
  // 1M output tokens: $20 on Opus 5.5, $10 on Sonnet. One applied switch saved $10; one shadowed would have.
  expect(saved[0]).toBe('Routing changed the model on 1 of 3 recorded turns. Against the model each chat was on (the baseline), the same tokens would have cost $10.0 more.')
  expect(saved[1]).toBe('On 1 more turns it only suggested: following it would have changed the cost by about −$10.0.')
  expect(saved[3]).toBe('Coverage: 3 of 4 decisions have an outcome.')
  expect(historyLines(list, t => `t${t}`)[0]).toBe('t4 · edit 2/5, 30 characters · Opus 5.5 → Sonnet 5.5 at medium (applied)')
  expect(savingsLines([])).toEqual(['No routed turn has finished yet.'])
})

test('project profiles and the parallel advisor are plain text in, plain lines out (04.07, 04.20)', async () => {
  const parsed = parseProfile('model=Sonnet effort=high colour=red goal=ship the importer by Friday')
  expect(parsed).toEqual({ profile: { model: 'sonnet', effort: 'high', goal: 'ship the importer by Friday' }, errors: ['colour=red'] })
  expect(profileLines(parsed.profile, 'app')[0]).toBe('Profile of app: model sonnet, effort high. Goal: ship the importer by Friday')
  expect(profileLines(undefined, 'app')[0]?.startsWith('No profile for app.')).toBe(true)
  const lines = parallelLines(4, 100_000, 'claude-opus-5-5', '5m')
  // 100k tokens written for five minutes on Opus 5.5: $0.50 each.
  expect(lines[1]?.startsWith('Side by side: each writes its own context once ($0.50 × 4 = $2.00)')).toBe(true)
  expect(lines[1]?.endsWith('A usage limit fills about 4× as fast while they run.')).toBe(true)
})
