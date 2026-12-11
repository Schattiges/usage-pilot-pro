import { expect, test } from 'claude-code/testing'

import type { DeviceDoc, LimitWindow } from '../types'
import { parseFilter, sumRange } from '../hooks/analytics'
import { growthLines, redactSecrets } from '../hooks/context'
import { fixedEdition, predecessors } from '../hooks/edition'
import { settingsOffer } from '../hooks/fleet'
import { adoptable, pickPredecessors } from '../hooks/importer'
import { classify as failureKind } from '../hooks/lab'
import { resetLines } from '../hooks/money'
import { spendPace } from '../hooks/pro'
import { classify } from '../hooks/routing'
import { parseTranscript } from '../hooks/scan'
import type { ScanCache } from '../hooks/scan'
import { asDoc, exportCsv } from '../hooks/sync'
import { decideWarm } from '../hooks/warm'

const HOUR = 3_600_000
const NOW = new Date(2026, 11, 11, 12).getTime()

test('credentials are taken out in the forms they are usually written in', () => {
  const gone = (text: string, secret: string) => expect(redactSecrets(text).text.includes(secret)).toBe(false)
  gone('DB_PASSWORD=hunter2pass99', 'hunter2pass99')
  gone('GITHUB_TOKEN=abc123def456ghi', 'abc123def456ghi')
  gone('secret_key: abc123def456', 'abc123def456')
  gone('{"password": "hunter2pass99"}', 'hunter2pass99')
  gone('key sk_live_4eC39HqLyjWDarjtT1zdp7dc here', '4eC39HqLyjWDarjtT1zdp7dc')
  gone('authorization: bearer abcdefghijklmnopqrstuvwxyz012345', 'abcdefghijklmnopqrstuvwxyz012345')
  gone('postgres://user:p@ssw0rd@host/db', 'p@ssw0rd')
  // What only looks like one is left: a port, an address in a query, a folder, a name in code.
  for (const text of ['http://localhost:3000?next=a@b', 'see https://user.example/path?email=a@b.com', 'PWD=/home/me/my-app', 'the index pk_user_accounts_tenant_id_idx']) expect(redactSecrets(text).text).toBe(text)
  expect(redactSecrets('https://user:pw12@host.example/path?email=a@b.com').text).toBe('https://user:[redacted password in a URL]@host.example/path?email=a@b.com')
  gone('glpat-abcdefghij0123456789', 'abcdefghij0123456789')
  // A private key whose end line was cut off is still a key.
  gone('-----BEGIN RSA PRIVATE KEY-----\nMIIEpAIBAAKCAQEA7f3k', 'MIIEpAIBAAKCAQEA7f3k')
  // Writing about them is left as it is.
  const plain = 'The token count went up and the password field is on the second page.'
  expect(redactSecrets(plain)).toEqual({ text: plain, count: 0, kinds: [] })
})

test('one long unbroken line is read in no time by the rules that look for paths', () => {
  const started = Date.now()
  classify('a'.repeat(60_000))
  redactSecrets('a.'.repeat(30_000))
  expect(Date.now() - started < 1_500).toBe(true)
})

test('a day the calendar does not have is refused, and a filter a report cannot apply is too', () => {
  expect(parseFilter('range=2026-02-31', NOW).errors.length).toBe(1)
  expect(parseFilter('range=2026-13-01', NOW).errors.length).toBe(1)
  expect(parseFilter('range=2026-02-30..2026-03-01', NOW).errors[0]?.includes('calendar')).toBe(true)
  expect(parseFilter('range=2026-02-28', NOW).errors).toEqual([])
  const f = parseFilter('range=7d agent=explore', NOW, ['range', 'model', 'project'])
  expect(f.errors).toEqual(['agent= does not apply to this report: range, model, project do'])
  expect(f.agent).toBe(undefined)
})

test('a project asked for by its whole name is not summed with the ones that contain it', () => {
  const hour = Math.floor(NOW / HOUR) - 2
  const file = (cwd: string, micros: number) => ({ size: 1, mtimeMs: 0, sessionId: cwd, cwd, last: NOW, models: ['claude-opus-5-5'], rows: [[hour, 0, 1, 10, 10, 0, 0, 0, micros]] })
  const cache = { v: 2, files: { a: file('/w/app', 1_000_000), b: file('/w/webapp', 5_000_000) } } as unknown as ScanCache
  const name = (cwd: string) => cwd.split('/').pop() ?? ''
  expect(sumRange(cache, { ...parseFilter('range=7d', NOW), projectExact: 'app' }, name).total.req).toBe(1)
  expect(sumRange(cache, parseFilter('range=7d project=app', NOW), name).total.req).toBe(2)
})

test('German task words that begin with an umlaut are found', () => {
  expect(classify('Ändere die Farbe im Header').kind).toBe('edit')
  expect(classify('überprüfe den Code').kind).toBe('review')
  expect(classify('rename foo').complexity < classify('rename foo überall').complexity).toBe(true)
  expect(classify('write a script that parses the log').kind).toBe('build')
})

test('a damaged file is no refused credential, and a number in a message is no server error', () => {
  expect(failureKind('Unexpected token < in JSON at position 0').code).toBe('format')
  expect(failureKind('could not read 5000 rows at position 512').code).toBe('unknown')
  expect(failureKind('GitHub answered 503').code).toBe('transient')
  expect(failureKind('GitHub answered 401').code).toBe('permission')
})

test('in the first hours of a month no day is named for the budget, and no growth is no end', () => {
  const hist = { month: { usd: 5 }, days: [] } as unknown as Parameters<typeof spendPace>[0]
  expect(spendPace(hist, new Date(2026, 11, 1, 0, 30).getTime(), 100).budgetDay).toBe(undefined)
  expect(spendPace(hist, new Date(2026, 11, 2, 0, 0).getTime(), 100).budgetDay).toBe(20)
  const flat = [0, 0, 0, 0, 0].map((_, i) => ({ at: i, usd: 0, steps: 1, contextTokens: 50_000 })) as unknown as Parameters<typeof growthLines>[0]
  expect(growthLines(flat, 50_000, 200_000, 0).join(' ').includes('in about 0 turns')).toBe(false)
})

test('limits are listed by when they reset, a window awaiting data last', () => {
  const at = (h: number) => new Date(NOW + h * HOUR).toISOString()
  const limits = [
    { kind: 'seven_day', percentUsed: 10, resetsAt: at(72) },
    { kind: 'five_hour', percentUsed: 0, isAwaiting: true },
    { kind: 'seven_day_opus', percentUsed: 10, resetsAt: at(24) },
  ] as unknown as LimitWindow[]
  const lines = resetLines(limits, NOW, 0, 0)
  expect(lines.findIndex(l => l.includes('has reset')) > 1).toBe(true)
})

test('a reserve as large as the keep-warm stop says so, and sends nothing', () => {
  const v = decideWarm({ mode: 'always', leftMs: 60_000, marginMs: 75_000, contextTokens: 100_000, model: 'claude-opus-5-5', ttl: '5m', ttlMs: 300_000, idleMs: 0, maxIdleMs: HOUR, pingsThisIdle: 0, limits: [{ kind: 'five_hour', percentUsed: 0 }] as unknown as LimitWindow[], stopPercent: 85, reservePercent: 85, readingAgeMs: 0, dayUsd: 0, dailyCapUsd: 0, gaps: [], tickGapMs: 0 })
  expect(v.ping).toBe(false)
  expect(v.reason.includes('reserve')).toBe(true)
})

test('a response written as several lines counts once, at the largest output a line of it reports', () => {
  const line = (id: string, out: number) =>
    JSON.stringify({ type: 'assistant', timestamp: new Date(NOW).toISOString(), requestId: `r_${id}`, sessionId: 's', cwd: '/w', message: { id, model: 'claude-opus-5-5', usage: { input_tokens: 10, output_tokens: out } } })
  const one = parseTranscript([line('m1', 1_850)].join('\n'), 1, 1)
  const many = parseTranscript([line('m1', 3), line('m1', 3), line('m1', 1_850)].join('\n'), 1, 1)
  expect(many.rows).toEqual(one.rows)
  expect(many.rows[0]?.[2]).toBe(1)
  expect(many.rows[0]?.[4]).toBe(1_850)
  // Also where the final line comes only with the next read of the file.
  const first = parseTranscript(line('m1', 3), 1, 1)
  expect(first.tail?.[0] !== undefined).toBe(true)
  // A line whose fields are not what they should be is left out and stops nothing.
  const odd = JSON.stringify({ type: 'assistant', timestamp: new Date(NOW).toISOString(), cwd: 5, message: { id: 'm2', model: { a: 1 }, usage: { input_tokens: '12' } } })
  expect(parseTranscript([odd, line('m1', 7)].join('\n'), 1, 1).rows[0]?.[4]).toBe(7)
})

test('a device file is read as data from outside: its id names no path, its counts are no negative, its settings no secret', () => {
  const doc = (more: object) => JSON.stringify({ v: 1, id: 'laptop-1', name: 'Laptop', kind: 'device', os: 'Linux', app: '2', at: NOW, parts: {}, ...more })
  expect(asDoc(doc({ id: '/../../.claude/settings' }))).toBe(undefined)
  expect(asDoc(doc({ id: 'a b' }))).toBe(undefined)
  const rows = asDoc(doc({ parts: { w: { at: NOW, models: ['=HYPERLINK("x")'], rows: [[1, 0, 1, 1, 1, 0, 0, 0, 5], [1, 0, 1, -50, 1, 0, 0, 0, -5], [1, 3, 1, 1, 1, 0, 0, 0, 5]] } } }))
  expect(rows?.parts.w?.rows).toEqual([[1, 0, 1, 1, 1, 0, 0, 0, 5]])
  expect(rows?.parts.w?.models[0]?.startsWith('=')).toBe(false)
  const other = asDoc(doc({ id: 'other', extra: { settings: { at: NOW, values: { syncToken: 'x', syncPassphrase: 'known', keepWarm: true, constructor: 'y' } } } })) as DeviceDoc
  const offer = settingsOffer([other], 'me', { syncToken: '', syncPassphrase: '', keepWarm: false })
  expect(offer?.changes).toEqual([['keepWarm', true]])
  // A name a spreadsheet would run is made plain text.
  const csv = exportCsv([{ info: { id: 'd', name: '=1+1', kind: 'device', os: '' }, seen: NOW, rows: { models: ['m'], rows: [[1, 0, 1, 1, 1, 0, 0, 0, 5]] } }])
  expect(csv.includes(",'=1+1,")).toBe(true)
})

test('a published plugin is one edition, and a fresh install takes over only what its own family kept', () => {
  expect([fixedEdition('usage-pilot-pro'), fixedEdition('usage-pilot-lite'), fixedEdition('usage-pro')]).toEqual(['pro', 'light', undefined])
  expect(predecessors('usage-pilot-pro')).toEqual(['usage-pilot-lite', 'usage-pro'])
  const file = (name: string, mtimeMs: number, size = 500) => ({ name, kind: 'file', size, mtimeMs })
  const found = pickPredecessors(
    [
      file('usage-pro_usage-pro-97645c6b4af4.json', 10),
      file('usage-pilot-lite_usage-pilot-pro-0123456789ab.json', 20),
      // Its own store, the old Usage Pilot's, another plugin's, a development run, an empty and an oversized file.
      file('usage-pilot-pro_usage-pilot-pro-0123456789ab.json', 99),
      file('usage-pilot_usage-pilot-9c1084125348.json', 99),
      file('usage-meter_inline-585109bbe34f.json', 99),
      file('usage-pro_inline-585109bbe34f.json', 99),
      file('usage-pro_other-aaaaaaaaaaaa.json', 50, 2),
      file('usage-pro_big-aaaaaaaaaaaa.json', 50, 5_000_000),
    ],
    '/s',
    predecessors('usage-pilot-pro'),
  )
  expect(found.map(f => f.name)).toEqual(['usage-pilot-lite_usage-pilot-pro-0123456789ab.json', 'usage-pro_usage-pro-97645c6b4af4.json', 'usage-pro_inline-585109bbe34f.json'])
  expect(found[0]?.path).toBe('/s/usage-pilot-lite_usage-pilot-pro-0123456789ab.json')
  // The history and the identity come along; the marks of the old plugin's own starts do not.
  expect(adoptable(JSON.stringify({ device: { id: 'a' }, 'scan-v1': { v: 2 }, boot: { fails: 2 }, welcomed: 1, log: [], gaps: [5], none: null }))).toEqual({ device: { id: 'a' }, 'scan-v1': { v: 2 }, gaps: [5] })
  expect([adoptable('not json'), adoptable('[1]'), adoptable('{"boot":1}')]).toEqual([undefined, undefined, undefined])
})
