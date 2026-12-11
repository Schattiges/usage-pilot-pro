import { expect, test } from 'claude-code/testing'

import {
  asCalibration,
  bloatDiff,
  breakEven,
  calibrate,
  calibrationLines,
  clarifyLines,
  compactionLines,
  efficiencyLines,
  growth,
  growthLines,
  handoffAdvice,
  handoffQuality,
  preflightWorth,
  promptDiff,
  promptSize,
  qualityLines,
  redactSecrets,
  splitLines,
  wasteLines,
  ways,
  waysLines,
  withTemplate,
} from '../hooks/context'
import type { ContextFacts } from '../hooks/context'
import type { Bloat, TurnTag } from '../types'

const NOW = Date.parse('2026-11-18T12:00:00Z')
const GH = `ghp_${'a1B2c3D4e5'.repeat(4)}`

test('likely credentials are taken out of a text, and what they were for stays readable', () => {
  const text = [
    `Push with ${GH} to the repo.`,
    'api_key = sk-ant-REDACTME0123456789abcdefghij',
    'Authorization: Bearer abcdefghijklmnopqrstuvwxyz012345',
    'clone https://ann:hunter2pass@example.test/repo.git',
    'password: hunter-two',
    'AWS AKIAABCDEFGHIJKLMNOP',
    '-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n-----END RSA PRIVATE KEY-----',
  ].join('\n')
  const out = redactSecrets(text)
  for (const secret of [GH, 'sk-ant-REDACTME0123456789abcdefghij', 'abcdefghijklmnopqrstuvwxyz012345', 'hunter2pass', 'hunter-two', 'AKIAABCDEFGHIJKLMNOP', 'MIIabc']) {
    expect(out.text.includes(secret)).toBe(false)
  }
  expect(out.count).toBe(7)
  expect(out.text.includes('Push with [redacted GitHub token] to the repo.')).toBe(true)
  expect(out.text.includes('api_key = [redacted API key]')).toBe(true)
  expect(out.text.includes('Authorization: Bearer [redacted bearer token]')).toBe(true)
  expect(out.text.includes('https://ann:[redacted password in a URL]@example.test/repo.git')).toBe(true)
  expect(out.text.includes('password: [redacted secret value]')).toBe(true)
  expect(out.kinds.includes('private key') && out.kinds.includes('AWS key')).toBe(true)
})

test('ordinary writing about tokens and passwords is left alone', () => {
  const text = 'The token: handling in sync.ts needs work. tokens: 400k. The password: required field is missing. See src/a.ts.'
  expect(redactSecrets(text)).toEqual({ text, count: 0, kinds: [] })
  // A key already taken out is not counted a second time by the name before it.
  expect(redactSecrets(`token: ${GH}`)).toEqual({ text: 'token: [redacted GitHub token]', count: 1, kinds: ['GitHub token'] })
})

const GOOD = [
  '# Handoff: sync version check',
  '## Goal',
  'Make the device file in the sync folder safe against two writers. ' + 'The work is in hooks/sync.ts and its test. '.repeat(8),
  '## Decisions',
  'Use the version the app gives for a file; never write without it.',
  '## Current state',
  'The read path returns the version. The write path still ignores it.',
  '## Files changed',
  'hooks/sync.ts, tests/sync.test.ts',
  '## Open questions',
  'What to do after three refused writes in a row.',
  '## Next steps',
  'Pass the version to the write, re-read on a refusal, add the test.',
].join('\n')

test('a handoff is checked for the parts the next chat needs', () => {
  expect(handoffQuality(GOOD)).toEqual({ score: 100, missing: [], notes: [] })
  expect(qualityLines(handoffQuality(GOOD))[0]).toBe('Handoff check: 100 of 100. It has every part the next chat needs.')
  const thin = handoffQuality('# Handoff\n\n## Goal\nFix it as discussed. TODO')
  expect(thin.missing).toEqual(['decisions made', 'the current state', 'files changed', 'open questions', 'next steps'])
  expect(thin.notes.length).toBe(4)
  expect(thin.score).toBe(0)
  const lines = qualityLines(thin)
  expect(lines[1]).toBe('Missing: decisions made, the current state, files changed, open questions, next steps.')
  expect(lines.includes('Watch out: it points at this conversation, which the next chat cannot see.')).toBe(true)
  expect(lines.at(-1)).toBe('Checked by rules on headings and wording: it cannot tell whether what is written is right.')
  // German headings count too.
  expect(handoffQuality('## Ziel\n## Entscheidungen\n## Stand\n## Dateien\n## Offen\n## Nächste Schritte').missing).toEqual([])
})

test("a person's own sections replace the built-in ones in the handoff request", () => {
  expect(withTemplate('Write a handoff.', '')).toBe('Write a handoff.')
  expect(withTemplate('Write a handoff.', 'Goal, ## State; Next')).toBe(
    'Write a handoff.\n\nUse exactly these sections, in this order, instead of the ones above:\n## Goal\n## State\n## Next',
  )
})

const FACTS: ContextFacts = { contextTokens: 400_000, model: 'claude-opus-5-5', ttl: '5m', isWarm: true, growth: 4_000, steps: 4, turns: 20, baseTokens: 20_000 }

test('carrying on, compacting and handing off are priced from the same facts', () => {
  const [carry, compact, hand] = ways(FACTS)
  expect(carry?.first).toBe(0)
  // A large warm context: both ways out cost something up front and less over the run.
  expect((compact?.first ?? 0) > 0 && (hand?.first ?? 0) > 0).toBe(true)
  expect((hand?.usd ?? 0) < (compact?.usd ?? 0) && (compact?.usd ?? 0) < (carry?.usd ?? 0)).toBe(true)
  const even = breakEven(FACTS)
  // Opus reads 400k for $0.08 and 23k for $0.0046: each request after a handoff saves the difference.
  expect(Math.abs((even?.perRequest ?? 0) - 0.0754) < 1e-6).toBe(true)
  expect(even?.requests).toBe(Math.ceil((even?.transition ?? 0) / (even?.perRequest ?? 1)))
  const lines = waysLines(FACTS)
  expect(lines[0]).toBe('The next 20 turns (4 requests each, the context growing 4.0k a turn), from 400k tokens now:')
  expect(lines.filter(l => l.startsWith('**')).length).toBe(1)
  expect(lines.some(l => l.startsWith('**hand off**: about $'))).toBe(true)
  expect(lines.at(-1)?.startsWith('Estimates at list prices.')).toBe(true)
  expect(handoffAdvice(FACTS)?.startsWith('A handoff would pay for itself after about ')).toBe(true)
  // A small context is left alone, and a chat with few turns left is not told to move.
  expect(waysLines({ ...FACTS, contextTokens: 12_000 })).toEqual(['The context is 12k tokens: small enough that carrying on is the cheapest way.'])
  expect(handoffAdvice({ ...FACTS, contextTokens: 50_000 })).toBe(undefined)
  expect(handoffAdvice({ ...FACTS, turns: 1, steps: 1 })).toBe(undefined)
  // A cold context pays its re-write whichever way: carrying on has it up front too.
  expect((ways({ ...FACTS, isWarm: false })[0]?.first ?? 0) > 0).toBe(true)
})

const tag = (ctx: number | undefined, hit = 0.9): TurnTag => ({ at: NOW, ms: 1_000, usd: 0.1, steps: 3, hit, ...(ctx === undefined ? {} : { ctx }) })

test('context growth is read from the sizes at the end of each turn, and a compaction is no growth', () => {
  expect(growth([tag(10_000), tag(12_000), tag(14_000)])).toBe(undefined)
  const turns = [tag(100_000), tag(104_000), tag(110_000), tag(30_000), tag(32_000), tag(40_000), tag(undefined)]
  expect(growth(turns)).toEqual({ perTurn: 5_000, low: 4_000, high: 8_000, turns: 4 })
  const lines = growthLines(turns, 40_000, 200_000, 60_000)
  expect(lines[0]).toBe('The context grows by about 5.0k tokens a turn (half of the turns between 4.0k and 8.0k; from 4 turns of this chat).')
  expect(lines[1]).toBe('At that pace the window of 200k is full in about 32 turns (between 20 and 40).')
  expect(lines[2]).toBe('Your context budget of 60k is reached in about 4 turns.')
  expect(growthLines(turns, 70_000, 0, 60_000)[1]).toBe('Your context budget of 60k is passed: the chat is at 70k.')
  expect(growthLines([], 0, 0, 0)).toEqual(['Context growth: needs four finished turns in this chat first.'])
})

const bloat = (at: number, total: number, kinds: [string, number][], items: [string, number][] = []): Bloat => ({
  at,
  total,
  messages: 10,
  kinds: kinds.map(([kind, tokens]) => ({ kind, tokens, count: 1 })),
  items: items.map(([label, tokens]) => ({ label, tokens, kind: 'tool' })),
})

test('efficiency, what changed and what looks avoidable come from sizes alone', () => {
  expect(efficiencyLines([], 100_000, 500, 2, null)).toEqual(['Context efficiency: needs three requests in this chat first.'])
  const eff = efficiencyLines([tag(1), tag(2)], 100_000, 5_000, 10, null)
  expect(/^Context efficiency: \*\*\d+ of 100\*\*\.$/.test(eff[0] ?? '')).toBe(true)
  expect(eff[1]).toBe('Each request re-reads 100k tokens and writes about 500: 200 tokens read for each one written.')
  expect(eff[2]).toBe('90% of prompt tokens came from the cache over the last turns. Measure the context (Context tab) to see what fills it.')

  const before = bloat(NOW - 600_000, 50_000, [['tool results', 30_000], ['messages', 20_000]])
  const after = bloat(NOW, 81_200, [['tool results', 61_000], ['messages', 20_200]], [['Read a.ts', 3_000], ['Read a.ts', 3_000], ['Read big.json', 40_000]])
  expect(bloatDiff(null, null)[0]?.startsWith('The context has not been measured yet')).toBe(true)
  expect(bloatDiff(null, after)).toEqual(['Measured once, at 81k tokens. Measure again later to see what changed.'])
  const diff = bloatDiff(before, after)
  expect(diff[0]).toBe('Between the last two measurements (10m 00s apart) the context went from 50k to 81k tokens (+31k).')
  expect(diff.slice(1)).toEqual(['tool results: +31k', 'Sizes by kind only: no message text is kept for this.'])

  const waste = wasteLines(after)
  expect(waste[0]).toBe('"Read a.ts" is in the context 2 times (6.0k tokens): the same thing read again. [again:Read a.ts]')
  expect(waste[1]).toBe('"Read big.json" alone is 40k tokens (49% of the context). [big:Read big.json]')
  expect(waste.at(-1)).toBe('These are hints: the work may have needed each of them. Nothing is removed for you. /usage-pro contextdiff dismiss <the tag in brackets> stops one showing in this chat.')
  expect(wasteLines(after, ['again:Read a.ts', 'big:Read big.json'])).toEqual(['Nothing in the measured context looks avoidable.'])
  expect(compactionLines([], 'claude-opus-5-5', '5m')).toEqual(['No compaction has happened in this chat.'])
  expect(compactionLines([{ at: NOW, before: 400_000, after: 80_000 }], 'claude-opus-5-5', '5m')[0]).toBe(
    'Compacted from 400k to 80k tokens (20% kept): each request after it reads $0.06 less, and the first one wrote the summary to the cache anew.',
  )
})

test('a prompt is sized, questioned and split by rules before it is sent', () => {
  expect(promptSize('')).toEqual({ tokens: 0, chars: 0, words: 0 })
  expect(promptSize('rename foo to bar in the parser')).toEqual({ tokens: 8, chars: 31, words: 7 })
  // Dense text (code, digits) runs shorter per token.
  expect(promptSize('{"a":1,"b":[2,3]}').tokens).toBe(6)
  expect(clarifyLines('fix it')).toEqual(['What exactly is "it"? Name the file, function or behaviour.', 'What happens, and what should happen instead? An error text or the steps help.'])
  expect(clarifyLines('make the parser faster')).toEqual(['Better by what measure? Say what done looks like.'])
  expect(clarifyLines('Rename `foo` to `bar` in src/a.ts and run the tests.')).toEqual([])
  expect(splitLines('rename foo to bar')).toEqual(['This prompt reads as one task: nothing to split.'])
  const apart = splitLines('Please do these:\n- update the README wording\n- bump the version number\n- tidy the changelog entries')
  expect(apart[0]).toBe('This prompt holds 3 tasks.')
  expect(apart[1]?.startsWith('They read as independent')).toBe(true)
  const chain = splitLines('Read the parser module and then write the missing tests for it, after that refactor the tokenizer using the tests')
  expect(chain[1]?.startsWith('They read as steps that build on each other')).toBe(true)
})

test('a rewritten prompt is shown word by word against the one typed', () => {
  expect(promptDiff('rename foo', 'rename  foo ')).toEqual(['No change.'])
  expect(promptDiff('rename foo to bar', 'Rename foo to bar in src/a.ts')).toEqual(['4 words before, 6 after.', '− rename', '+ Rename', '+ in src/a.ts'])
})

test('preflight learns how far its estimates were off, and says how sure it is', () => {
  const made = (n: number, ratio: number) => Array.from({ length: n }, (_, i) => ({ at: NOW + i, predicted: 0.1, actual: 0.1 * ratio, steps: 3 }))
  expect(calibrate(made(2, 2))).toEqual({ factor: 1, n: 2, spread: 0, confidence: 'none' })
  expect(calibrationLines(made(2, 2))[0]).toBe('Preflight has 2 estimates with a known outcome: three are needed before it corrects itself. Until then its figures are uncalibrated guesses.')
  expect(calibrate(made(3, 2)).confidence).toBe('low')
  const good = calibrate(made(10, 2))
  expect(good.confidence).toBe('good')
  expect(Math.abs(good.factor - 2) < 1e-9).toBe(true)
  expect(calibrationLines(made(10, 2))[0]).toBe("Preflight's estimates run low: turns cost 2.0× what was estimated (median of 10 turns).")
  expect(calibrationLines(made(10, 0.5))[0]).toBe("Preflight's estimates run high: turns cost 2.0× less than estimated (median of 10 turns).")
  expect(calibrationLines(made(10, 1))[0]).toBe("Preflight's estimates are about right (median of 10 turns).")
  // How often a turn landed in the range an estimate is shown with, and the last few as they were.
  expect(calibrationLines(made(10, 2))[2]).toBe("0 of 10 turns cost what the estimate's range said, before any correction.")
  expect(calibrationLines(made(10, 1))[2]).toBe("10 of 10 turns cost what the estimate's range said, before any correction.")
  expect(calibrationLines(made(10, 1))[3]).toBe('2026-11-18: estimated $0.10, cost $0.10 over 3 requests')
  expect(calibrationLines(made(10, 1)).length).toBe(9)
  // Outcomes that vary widely lower the confidence, and broken entries are dropped.
  expect(calibrate([...made(5, 0.2), ...made(5, 5)]).confidence).toBe('low')
  expect(asCalibration([{ predicted: 0, actual: 1 }, { predicted: 1, actual: Number.NaN }, null, { at: 1, predicted: 1, actual: 2, steps: 1 }]).length).toBe(1)
  expect(asCalibration('nope')).toEqual([])
  expect(preflightWorth(1, 0.01, 1).isWorth).toBe(false)
  expect(preflightWorth(0.03, 0.01, 3).isWorth).toBe(false)
  expect(preflightWorth(1, 0.01, 3)).toEqual({ isWorth: true, why: 'the turn is estimated at $1.00, the check at about $0.01: a better effort or prompt can save more than that' })
})
