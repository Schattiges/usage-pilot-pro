// What the third review found (11 December 2026): one case for each defect a plain function shows.

import { expect, test } from 'claude-code/testing'

import { parseFilter } from '../hooks/analytics'
import { redactSecrets } from '../hooks/context'
import { windowHolds } from '../hooks/fmt'
import { projectBudgets } from '../hooks/money'
import { priceOf, ratesFor } from '../hooks/pricing'
import { profileSettings, redact } from '../hooks/pro'
import { allowlist, escalationLines, savingsLines } from '../hooks/routing'
import type { Decision } from '../hooks/routing'

const NOW = new Date(2026, 10, 18, 12).getTime()

test('credentials in the shapes people paste are taken out: empty user, quoted words, flags, basic auth, German names', () => {
  const gone = (text: string, secret: string) => expect(redactSecrets(text).text.includes(secret)).toBe(false)
  gone('redis://:p4ssw0rd@cache:6379/0', 'p4ssw0rd')
  gone('postgres://app:p#ss?w0rd@db:5432/x', 'w0rd')
  gone('Sync passphrase: "correct horse battery staple amber violin"', 'horse battery')
  gone('DB_PASSWORD="my secret pass 99"', 'secret pass')
  gone('Authorization: Basic YWRtaW46U3VwM3JTM2NyZXQ=', 'YWRtaW46U3VwM3JTM2NyZXQ')
  gone('curl -u admin:Sup3rS3cret https://x.example', 'Sup3rS3cret')
  gone('mysql --password Sup3rS3cret! -h db', 'Sup3rS3cret')
  gone('Passwort: Geheim123!', 'Geheim123')
  gone('Kennwort = Geheim123!', 'Geheim123')
  // What only looks like one stays.
  for (const text of ['http://localhost:3000?next=a@b', 'PWD=/home/me/my-app', 'ls -u /tmp', 'the password is described in the "Setup" section', 'basic rules apply here']) expect(redactSecrets(text).text).toBe(text)
})

test('the log\'s redaction is quick on a long run without an address in it', () => {
  const t0 = Date.now()
  expect(redact(`${'a'.repeat(100_000)} me@example.com`, '')).toBe(`${'a'.repeat(100_000)} [mail]`)
  expect(Date.now() - t0 < 1_000).toBe(true)
})

test('a weekly limit of one model family holds that family only; every other window holds all', () => {
  expect([windowHolds('seven_day_opus', 'claude-opus-5-5'), windowHolds('seven_day_opus', 'claude-sonnet-5-5'), windowHolds('seven_day', 'claude-sonnet-5-5'), windowHolds('five_hour', 'x'), windowHolds('seven_day_oauth_apps', 'x')]).toEqual([true, false, true, true, true])
})

test('Claude 3 Haiku has its own price, not Haiku 3.5\'s', () => {
  expect(ratesFor('claude-3-haiku-20240307').label).toBe('Haiku 3')
  expect(priceOf({ input: 1e6, output: 1e6 }, 'claude-3-haiku-20240307')).toBe(1.5)
  expect(ratesFor('claude-3-5-haiku-20241022').label).toBe('Haiku 3.5')
  expect(priceOf({ input: 1e6, output: 1e6 }, 'claude-3-5-haiku-20241022')).toBe(4.8)
})

test('the last range= holds and is the one named; a budget may be written with a dollar sign', () => {
  expect(parseFilter('range=today range=all model=x', NOW).label).toBe('model x')
  expect(parseFilter('range=all range=today', NOW).label).toBe('2026-11-18')
  expect(parseFilter('model=x range=today', NOW).label).toBe('2026-11-18, model x')
  expect(projectBudgets('app=$50, site = 20 usd; =5, zero=0, my app=7.5')).toEqual({ app: 50, site: 20, 'my app': 7.5 })
})

test('an effort below the one in use is no raise, and a turn of many requests is not priced as one long prompt', () => {
  const low = escalationLines(['a tool failed'], 'claude-opus-5-5', 'high', allowlist('opus'), 'low')
  expect(low.some(l => l.startsWith('Or raise the effort'))).toBe(false)
  expect(low.some(l => l.startsWith('You are already on the strongest allowed model and effort'))).toBe(true)
  expect(escalationLines(['a tool failed'], 'claude-opus-5-5', 'medium', allowlist('opus')).some(l => l.startsWith('Or raise the effort to high'))).toBe(true)
  // A turn of eight requests, none of them a long prompt: Haiku's price is the ordinary one, not the long-prompt one.
  const outcome = { usd: 1, steps: 8, ms: 1, model: 'claude-opus-5-5', input: 2_000, output: 3_000, read: 240_000, write: 20_000 }
  const d = { id: 'a', at: NOW, kind: 'edit', complexity: 2, confidence: 1, chars: 10, from: 'claude-opus-5-5', to: 'claude-haiku-5-5', effort: 'low', applied: true, reasons: [], outcome } as unknown as Decision
  const parts = { input: 2_000, output: 3_000, read: 240_000, write5m: 20_000 }
  const saved = priceOf(parts, 'claude-opus-5-5', undefined, 0) - priceOf(parts, 'claude-haiku-5-5', undefined, 0)
  expect(savingsLines([d])[0]?.includes(`would have cost $${saved.toFixed(2)} more`)).toBe(true)
})

test('the development build shares its edition; the setting is of a known kind only', () => {
  expect(profileSettings({ edition: 'pro', keepWarm: true, nonsense: 1 })).toEqual({ edition: 'pro', keepWarm: true })
})
