// What was found and fixed for 2.0.0-alpha.5 in the parts that need no session.
import { expect, test } from 'claude-code/testing'

import { exportText, parseExport, parseFilter, reportText, sumRange } from '../hooks/analytics'
import { HANDOFF_PROMPT } from '../hooks/brain'
import { bloatDiff, handoffQuality, redactSecrets, splitLines } from '../hooks/context'
import { planImport } from '../hooks/importer'
import { forecastLines } from '../hooks/lab'
import { dayKey, daysBefore } from '../hooks/fmt'
import { whatIfLines } from '../hooks/money'
import { paceLines } from '../hooks/pro'
import { parseGemini } from '../hooks/providers'
import { addRow, asCache, carryOver, coarsen, emptyBucket, foldAll } from '../hooks/scan'
import type { FileAgg, Rows, ScanCache } from '../hooks/scan'
import { asExtra, devicesOf, docRows, fitPart, nextDoc, syncOnce } from '../hooks/sync'
import { ratesFor } from '../hooks/pricing'
import type { Bloat, DeviceInfo, History } from '../types'

const NOW = Date.parse('2026-11-18T12:00:00Z')
const HOUR = 3_600_000
const DAY = 24 * HOUR
const H = Math.floor(NOW / HOUR)
const MODELS = ['claude-opus-5-5']
const req = (r: Rows) => r.rows.reduce((n, x) => n + (x[2] ?? 0), 0)

test('credentials in more of their usual forms are taken out, and prose about them is left alone', () => {
  const body = 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6q7'
  for (const text of [
    `deploy --api-key ${body}`,
    'DB_PASS=hunter2hunter',
    `PRIVATE_KEY=${body}`,
    `ENCRYPTION_KEY=${body}`,
    `SECRET_KEY_BASE=${body}`,
    `use hf_${body} here`,
    `slack xapp-1-A012345-6789-${body}`,
    '-----BEGIN PGP PRIVATE KEY BLOCK-----\nabcDEF123\n-----END PGP PRIVATE KEY BLOCK-----',
    'Authorization: Basic dXNlcjpwYXNzd29yZA==',
  ]) {
    const out = redactSecrets(text)
    expect([text, out.count > 0, out.text.includes(body) || out.text.includes('hunter2') || out.text.includes('dXNl') || out.text.includes('abcDEF')]).toEqual([text, true, false])
  }
  for (const text of ['Basic authentication is used', 'Basic understanding of tokens', 'the token: please rotate it', 'compass=north']) expect(redactSecrets(text).text).toBe(text)
})

test('a list of tasks is recognised, its first item included', () => {
  const list = '- rename the function foo\n- write the tests for it\n- update the changelog'
  expect(splitLines(list)[0]).toBe('This prompt holds 3 tasks.')
  expect(splitLines(`Please do:\n${list}`)[0]).toBe('This prompt holds 3 tasks.')
  expect(splitLines('rename the function foo')[0]).toBe('This prompt reads as one task: nothing to split.')
})

test('an export and a report with names left out do not name the project in their filter either', () => {
  const agg: FileAgg = { size: 1, mtimeMs: NOW, sessionId: 's', cwd: '/work/acme', last: NOW, models: MODELS, rows: [[H, 0, 1, 0, 100, 0, 0, 0, 2_000]] }
  const filter = parseFilter('project=acme model=opus', NOW)
  const sum = sumRange({ v: 2, files: { '/p/a.jsonl': agg }, gone: {} }, filter)
  expect(sum.total.req).toBe(1)
  const { options } = parseExport('json by=project')
  if (!options) throw new Error('no options')
  expect(exportText(sum, filter, options, NOW).includes('acme')).toBe(false)
  expect(exportText(sum, filter, { ...options, names: true }, NOW).includes('acme')).toBe(true)
  const report = reportText(sum, filter, ['total', 'projects'], false, NOW)
  expect([report.includes('acme'), report.includes('model opus')]).toEqual([false, true])
  expect(reportText(sum, filter, ['total'], true, NOW).includes('acme')).toBe(true)
})

test('the first hours of a month name no month end and no budget verdict', () => {
  const hist = { month: { ...emptyBucket(), usd: 30 }, days: [] } as unknown as History
  const early = paceLines(hist, new Date(2026, 10, 1, 3).getTime(), 100, false).join('\n')
  expect([early.includes('$30'), early.includes('too early'), early.includes('ends near'), early.includes('stays under')]).toEqual([true, true, false, false])
  expect(paceLines(hist, new Date(2026, 10, 10, 3).getTime(), 100, false).join('\n').includes('ends near')).toBe(true)
})

test('a forecast lies inside the range named beside it', () => {
  const days = new Map([1, 1, 1, 1, 1, 1, 1, 100].map((usd, i) => [dayKey(daysBefore(NOW, i + 1)), { usd }]))
  const line = forecastLines(days, 'app', NOW, 0)[1] ?? ''
  const [point = 0, low = 0, high = 0] = [...line.matchAll(/\$([\d.]+)/g)].map(m => Number(m[1]))
  expect([point, low <= point, point <= high]).toEqual([107, true, true])
})

test('a kind of content that is gone is named among what changed in the context', () => {
  const at = (total: number, kinds: Bloat['kinds']): Bloat => ({ at: NOW, total, messages: 1, kinds, items: [] })
  const lines = bloatDiff(at(50_000, [{ kind: 'images', tokens: 40_000, count: 2 }, { kind: 'text', tokens: 10_000, count: 1 }]), at(10_000, [{ kind: 'text', tokens: 10_000, count: 1 }]))
  expect(lines).toContain('images: −40k')
})

test('without the cache its writes cost what input costs, not the price of a write', () => {
  const b = emptyBucket()
  addRow(b, [H, 0, 1, 0, 0, 0, 0, 1_000_000, 8_000_000], ratesFor('claude-opus-5-6').rates)
  const line = whatIfLines(b, 'today').find(l => l.startsWith('without the prompt cache')) ?? ''
  expect(line.includes('about $4.00') && line.includes('cost $4.00 more than it saved')).toBe(true)
})

test('the handoff asks for every part its check looks for', () => {
  expect(handoffQuality(HANDOFF_PROMPT).missing).toEqual([])
})

test('a transcript that leaves the disk and comes back is counted once', () => {
  const path = '/p/a.jsonl'
  const agg = (): FileAgg => ({ size: 10, at: 10, mtimeMs: NOW, sessionId: 's', cwd: '/w', last: NOW, models: [...MODELS], rows: [[H, 0, 5, 0, 1, 0, 0, 0, 100]], fine: [] })
  const next: ScanCache = { v: 2, files: {}, gone: {} }
  carryOver({ v: 2, files: { [path]: agg() }, gone: {} }, next, true, new Set())
  expect(req(foldAll(next))).toBe(5)
  // The mark says how much of it the archive holds; a later scan without the file keeps it.
  expect(Object.values(next.gone ?? {})).toEqual([10])
  const later: ScanCache = { v: 2, files: {}, gone: {} }
  carryOver(next, later, true, new Set())
  expect(Object.values(later.gone ?? {})).toEqual([10])
})

test('usage a shared file has folded is not counted again once its hours are rolled up', () => {
  const me: DeviceInfo = { id: 'cowork', name: 'Cowork', kind: 'cowork', os: 'Cowork' }
  const D = Math.floor(new Date(2026, 6, 10, 8).getTime() / HOUR)
  const day = D * HOUR
  const early: Rows = { models: MODELS, rows: [[D, 0, 5, 0, 1, 0, 0, 0, 5_000_000]] }
  const one = nextDoc(undefined, me, 'w-a', fitPart(early, day + 2 * HOUR), day + 2 * HOUR, '1')
  const two = nextDoc(one, me, 'w-b', fitPart({ models: MODELS, rows: [[D + 72, 0, 1, 0, 1, 0, 0, 0, 1_000_000]] }, day + 3 * DAY), day + 3 * DAY, '1')
  const t = day + 95 * DAY
  const local = coarsen({ models: MODELS, rows: [...early.rows, [D + 95 * 24, 0, 1, 0, 1, 0, 0, 0, 1_000_000]] }, t)
  const three = nextDoc(two, me, 'w-a', fitPart(local, t), t, '1')
  expect([req(docRows(two)), req(docRows(three)), req(devicesOf([two], me, 'w-a', local, t)[0]?.rows ?? { models: [], rows: [] })]).toEqual([6, 7, 7])
})

test('one damaged entry stops neither a scan nor an import', () => {
  const stored = { v: 2, files: { bad: null, text: { models: 'x', rows: [] }, ok: { cwd: '/w', models: MODELS, rows: [[H, 0, 1, 0, 0, 0, 0, 0, 1]] } } }
  expect(Object.keys(asCache(stored).files)).toEqual(['ok'])
  const plan = planImport({ 'scan-v1': stored }, { cache: { v: 2, files: {}, gone: {} }, onDisk: new Set(), ledger: { models: [], rows: [] }, isLedgerMode: false, keys: new Set(), hasLink: false }, { name: 'n', path: 'p', size: 1, mtimeMs: 1, isInline: false }, NOW)
  expect('error' in plan ? plan.error : [plan.usage.malformed, plan.layer.req]).toEqual([2, 1])
})

test('a line cut off in a Gemini log costs that line only', () => {
  const line = (id: string) => JSON.stringify({ id, type: 'gemini', timestamp: new Date(NOW).toISOString(), model: 'gemini-x', tokens: { input: 1, cached: 0, output: 1 } })
  expect(parseGemini([line('1'), line('2').slice(0, 60), line('3'), ''].join('\n'), true)?.rows[0]?.[2]).toBe(2)
})

test('a failure is shared without the file or the address it names', () => {
  const err = (text: string) => asExtra({ err: text })?.err ?? ''
  expect(err("EACCES: permission denied, open '/home/ann/Clients/ACME/usage-pilot-1.json'")).toBe('EACCES: permission denied, open')
  expect(err('cannot read C:\\Users\\Ann\\My Drive\\x')).toBe('cannot read')
  expect(err('GET https://api.github.com/gists/abc failed')).toBe('GET')
  expect(err('GitHub answered 401/403')).toBe('GitHub answered 401403')
})

test('looking at another tool\'s logs again is no reason to write the device file', async () => {
  const files = new Map<string, string>()
  let writes = 0
  const name = (path: string) => path.split('/').pop() ?? ''
  const fs = {
    list: async () => [...files].map(([n, text]) => ({ name: n, kind: 'file', size: text.length })),
    exists: async () => true,
    stat: async () => ({}),
    read: async (path: string) => files.get(name(path)),
    write: async (path: string, text: string) => {
      writes += 1
      files.set(name(path), text)
    },
  }
  const me: DeviceInfo = { id: 'desk', name: 'Desk', kind: 'device', os: 'Linux' }
  const sync = (at: number, count: number) =>
    syncOnce({ fs } as never, { kind: 'folder', folder: '/d' }, { docs: [] } as never, me, 'desk', { models: MODELS, rows: [[H, 0, 5, 0, 1, 0, 0, 0, 100]] }, at, '1', { extra: { providers: { codex: { at, models: ['g'], rows: [[H, 0, count, 1, 1, 0, 0, 0, 0]] } } } })
  await sync(NOW, 1)
  await sync(NOW + HOUR, 1)
  expect(writes).toBe(1)
  await sync(NOW + 2 * HOUR, 2)
  expect(writes).toBe(2)
})
