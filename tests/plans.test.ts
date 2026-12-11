// Plans by provider with offers on them, and what the devices share of other providers' usage.

import { expect, test } from 'claude-code/testing'

import { roiLines } from '../hooks/money'
import { endingOffers, parsePlans, planLine, planLines, priceAt, providerOf } from '../hooks/plans'
import { asShared, providerLines, shareOf, withShared } from '../hooks/providers'
import type { ForeignCache } from '../hooks/providers'
import { asExtra } from '../hooks/sync'
import type { History } from '../types'

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime()
const NOW = at(2026, 12, 11)
const HOUR = 3_600_000

test('a plan is a name, its usual price and the offers on it; what cannot be read is said', () => {
  const { plans, errors } = parsePlans('Claude Pro=20, free until 2026-12-18; ChatGPT Plus = $20, 10 until 2027-03-01, free until 2026-12-31\nGemini=free; nonsense; Codex=5; x=1, soon; y=2, free until 2026-02-31')
  expect(plans.map(p => [p.provider, p.name, p.price, p.phases.length])).toEqual([['claude', 'Claude Pro', 20, 1], ['chatgpt', 'ChatGPT Plus', 20, 2], ['gemini', 'Gemini', 0, 0], ['x', 'x', 1, 0], ['y', 'y', 2, 0]])
  expect(errors.length).toBe(4)
  expect(errors[0]?.startsWith('"nonsense" is no plan')).toBe(true)
  expect(errors[1]).toBe('"Codex" is a second plan for chatgpt: the first one counts')
  expect(errors[2]?.startsWith('"soon" is no offer')).toBe(true)
  expect(errors[3]?.startsWith('"free until 2026-02-31" is no offer')).toBe(true)
  expect([providerOf('Claude Max'), providerOf('OpenAI'), providerOf('Google AI Pro'), providerOf('Mistral  Le Chat')]).toEqual(['claude', 'chatgpt', 'gemini', 'mistral le chat'])
  expect(parsePlans('')).toEqual({ plans: [], errors: [] })
})

test('an offer holds through its last day, then the next one, then the usual price', () => {
  const [claude, chatgpt] = parsePlans('Claude Pro=20, free until 2026-12-18; ChatGPT=20, 10 until 2027-03-01, free until 2026-12-31').plans
  if (!claude || !chatgpt) throw new Error('no plans')
  expect(priceAt(claude, NOW)).toEqual({ price: 0, until: at(2026, 12, 19, 0), then: 20 })
  expect(priceAt(claude, at(2026, 12, 18, 23)).price).toBe(0)
  expect(priceAt(claude, at(2026, 12, 19, 0))).toEqual({ price: 20 })
  // Free first, then the cheaper months, then the usual price.
  expect([priceAt(chatgpt, NOW).price, priceAt(chatgpt, NOW).then, priceAt(chatgpt, at(2027, 1, 15)).price, priceAt(chatgpt, at(2027, 3, 2)).price]).toEqual([0, 10, 10, 20])
  expect(planLine(claude, NOW)).toBe('**Claude Pro**: free until 2026-12-18 (8 days left), then $20 a period.')
  expect(planLine(claude, at(2027, 1, 1))).toBe('**Claude Pro**: $20 a period.')
})

test('the plans report sums what holds now and what holds later, and an ending offer is said twice', () => {
  const { plans, errors } = parsePlans('Claude Pro=20, free until 2026-12-13; Gemini=free')
  const lines = planLines(plans, errors, NOW)
  expect(lines[2]).toBe('Together: free now, $20 a period once every offer has ended.')
  expect(planLines([], [], NOW)[0]?.startsWith('No plan is set.')).toBe(true)
  const soon = endingOffers(plans, NOW)
  expect(soon.length).toBe(1)
  expect(soon[0]?.text).toBe('Claude Pro is free for 3 more days (until 2026-12-13): after that it is $20 a period. Cancel before then if you do not want that.')
  const last = endingOffers(plans, at(2026, 12, 13, 9))
  expect(last[0]?.text.startsWith('Claude Pro is free for the last day today')).toBe(true)
  expect(last[0]?.key === soon[0]?.key).toBe(false)
  // Far off, over, or an offer that changes nothing: nothing to say.
  expect(endingOffers(plans, at(2026, 12, 1))).toEqual([])
  expect(endingOffers(plans, at(2026, 12, 20))).toEqual([])
  expect(endingOffers(parsePlans('a=5, 5 until 2026-12-12').plans, NOW)).toEqual([])
})

test('a free plan is no missing price: the period is what the offer is worth', () => {
  const hist = { month: { usd: 80 }, period: undefined } as unknown as History
  const free = roiLines(hist, NOW, 0, 1, [], false, 'Plan: **Claude Pro**: free until 2026-12-18 (8 days left), then $20 a period.')
  expect(free[1]).toBe('Your plan costs nothing now: that usage is what the offer is worth to you so far.')
  expect(free[2]?.startsWith('Plan: **Claude Pro**: free until 2026-12-18')).toBe(true)
  expect(roiLines(hist, NOW, 0, 1, [], false)[1]).toBe('Set "Subscription price" or "Plans" in the plugin settings to see what your plan is worth against this.')
})

test('what a device shares of another provider is its hour rows added up, and is read back as untrusted', () => {
  const H = Math.floor(NOW / HOUR)
  const cache: ForeignCache = { v: 1, files: {
    a: { size: 1, at: 1, ids: ['PRIVATE-ID'], models: ['gpt-x'], rows: [[H - 1, 0, 1, 100, 10, 50, 0, 5], [H - 40 * 24, 0, 9, 9, 9, 9, 9, 9]], limits: { at: NOW - HOUR, primary: { used: 12, minutes: 300, resetsAt: NOW + HOUR } } },
    b: { size: 1, at: 1, ids: [], models: ['gpt-y', 'gpt-x'], rows: [[H - 1, 1, 2, 200, 20, 0, 0, 0, 7], [H, 0, 1, 1, 1, 1, 1, 1]] },
  } }
  const shared = shareOf(cache, NOW)
  // The same hour and model from two logs is one row; a row older than 31 days stays here.
  expect(shared?.models).toEqual(['gpt-x', 'gpt-y'])
  expect(shared?.rows).toEqual([[H - 1, 0, 3, 300, 30, 50, 0, 5, 7], [H, 1, 1, 1, 1, 1, 1, 1, 0]])
  expect(shared?.limits?.primary?.used).toBe(12)
  expect(JSON.stringify(shared).includes('PRIVATE')).toBe(false)
  expect(shareOf({ v: 1, files: {} }, NOW)).toBe(undefined)

  const extra = asExtra({ providers: { codex: shared, gemini: { models: ['../../etc', 'ok-1'], rows: [[H, 0, 1, 2, 3, 4, 5, 6], [H, 9, 1, 2, 3, 4, 5, 6], [H, 1, 'x', 2, 3, 4, 5, 6], 'junk'] }, evil: shared } })
  expect(Object.keys(extra?.providers ?? {})).toEqual(['codex', 'gemini'])
  expect(extra?.providers?.gemini?.models).toEqual(['unknown', 'ok-1'])
  expect(extra?.providers?.gemini?.rows).toEqual([[H, 0, 1, 2, 3, 4, 5, 6]])
  expect(asShared({ models: [], rows: [] })).toBe(undefined)
  expect(asShared('x')).toBe(undefined)

  // In the report the other device's rows are summed with this computer's, and named.
  const both = providerLines('codex', withShared(cache, [shared as NonNullable<typeof shared>]), NOW, () => undefined, '', ['Laptop'])
  expect(both[0]).toBe('**Codex** (read from its own logs on this computer and shared by Laptop; last used 2026-12-11)')
  expect(both[1]?.startsWith('Today: 8 requests')).toBe(true)
  const theirs = providerLines('codex', withShared({ v: 1, files: {} }, [shared as NonNullable<typeof shared>]), NOW, () => undefined, '', ['Laptop'], false)
  expect(theirs[0]).toBe('**Codex** (shared by Laptop; this computer reads no Codex logs; last used 2026-12-11)')
  expect(theirs[1]?.startsWith('Today: 4 requests')).toBe(true)
})
