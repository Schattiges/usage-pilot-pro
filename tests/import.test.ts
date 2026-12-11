import { expect, test } from 'claude-code/testing'

import { asEdition, editionReport, has } from '../hooks/edition'
import { hash } from '../hooks/fmt'
import { asLayer, beyond, fitLayer, pickStores, planImport } from '../hooks/importer'
import type { ImportPlan, Own } from '../hooks/importer'
import { causeText, missCause, paceLines, profileDiff, readProfile, redact, turnLines } from '../hooks/pro'
import { cleanRows, coarsen, fitCache, summarize, withLegacy } from '../hooks/scan'
import type { FileAgg, Rows, ScanCache } from '../hooks/scan'
import type { History } from '../types'

const NOW = Date.parse('2026-11-18T12:00:00Z')
const HOUR = 3_600_000
const DAY = 24 * HOUR
const H = Math.floor(NOW / HOUR)
const SOURCE = { name: 'usage-pilot_usage-pilot-9c1084125348.json', path: '/s/usage-pilot_usage-pilot-9c1084125348.json', size: 10, mtimeMs: NOW, isInline: false }

const row = (hour: number, req: number, micros: number, model = 0) => [hour, model, req, 10 * req, 100 * req, 1_000 * req, 0, 0, micros]
const agg = (cwd: string, rows: number[][], more: Partial<FileAgg> = {}): FileAgg => ({
  size: 100,
  mtimeMs: NOW - 30 * DAY,
  sessionId: 's',
  cwd,
  last: NOW - 30 * DAY,
  models: ['claude-opus-5-5', 'claude-sonnet-5-5'],
  rows,
  ...more,
})
const own = (more: Partial<Own> = {}): Own => ({
  cache: { v: 2, files: {}, gone: {} },
  onDisk: new Set(),
  ledger: { models: [], rows: [] },
  isLedgerMode: false,
  keys: new Set(),
  hasLink: false,
  ...more,
})
const plan = (stored: unknown, mine: Own = own()): ImportPlan => {
  const p = planImport(stored, mine, SOURCE, NOW)
  if ('error' in p) throw new Error(p.error)

  return p
}
/** Every column of every row, summed: what a roll-up must keep to the last token. */
const totals = (rows: Rows): number[] => {
  const sum = [0, 0, 0, 0, 0, 0, 0]
  for (const r of rows.rows) r.slice(2).forEach((n, i) => (sum[i] = (sum[i] ?? 0) + n))

  return sum
}

// ---------------------------------------------------------------- finding the old store

test('the installed tool\'s store is found before a development copy, and other plugins\' stores are not taken', async () => {
  const entry = (name: string, mtimeMs: number) => ({ name, kind: 'file', size: 5, mtimeMs })
  const found = pickStores(
    [
      entry('usage-pilot_inline-44e1c5b78970.json', NOW),
      entry('usage-pilot_usage-pilot-9c1084125348.json', NOW - DAY),
      entry('usage-pro_inline-000000000000.json', NOW),
      entry('usage-meter_inline-585109bbe34f.json', NOW),
      entry('usage-pilot_notes.txt', NOW),
      { name: 'usage-pilot_dir-abcdef12.json', kind: 'dir', size: 0, mtimeMs: NOW },
    ],
    '/s',
  )
  expect(found.map(f => [f.name, f.isInline])).toEqual([
    ['usage-pilot_usage-pilot-9c1084125348.json', false],
    ['usage-pilot_inline-44e1c5b78970.json', true],
  ])
  expect(found[0]?.path).toBe('/s/usage-pilot_usage-pilot-9c1084125348.json')
})

// ---------------------------------------------------------------- what is carried over

test('a transcript the old tool archived in part is counted from that byte on, never twice', async () => {
  const path = '/home/me/.claude/projects/-work-app/s1.jsonl'
  const stored = {
    'scan-v1': {
      v: 2,
      files: { '@archive:/work/app': agg('/work/app', [row(H - 200 * 24, 4, 2_000_000)]) },
      // The archive above holds this transcript's first 5,000 bytes; one of another computer is not known here.
      gone: { [hash(path)]: 5_000, [hash('/elsewhere/x.jsonl')]: 900, bad: 'x' },
    },
  }
  const mine = own({ onDisk: new Set([path]), cache: { v: 2, files: { [path]: agg('/work/app', [row(H - 1, 9, 9_000_000)], { size: 9_000 }) }, gone: {} } })
  const p = plan(stored, mine)
  expect(p.gone).toEqual({ [hash(path)]: 5_000 })
  // A mark past the end of the transcript as it stands would hide it for good: it is left out.
  const short = own({ onDisk: new Set([path]), cache: { v: 2, files: { [path]: agg('/work/app', [row(H - 1, 9, 9_000_000)], { size: 4_000 }) }, gone: {} } })
  expect(plan(stored, short).gone).toEqual({})
  // This plugin read the file whole: it is read again, from the mark on.
  expect(p.reread).toEqual([path])
  expect(p.layer.marks).toEqual([hash(path)])
  expect([p.layer.req, p.layer.micros]).toEqual([4, 2_000_000])
})

test('what this plugin archived itself is taken out of an old archive of the same folder', async () => {
  const month = (daysAgo: number) => H - daysAgo * 24
  const stored = {
    'scan-v1': { v: 2, files: { '@archive:/work/app': agg('/work/app', [row(month(200), 4, 2_000_000), row(month(120), 6, 3_000_000)]) } },
  }
  // The same chats of 120 days ago are in this plugin's own archive already, rolled up differently.
  const mine = own({ cache: { v: 2, files: { '@archive:/work/app': agg('/work/app', [row(month(120) + 3, 6, 3_000_000)]) }, gone: {} } })
  const p = plan(stored, mine)
  expect(p.usage.overlap).toBe(1)
  expect([p.layer.req, p.layer.micros]).toEqual([4, 2_000_000])
})

test('the old request log is the history only where there are no transcripts, and the same requests count once', async () => {
  const stored = { 'ledger-v1': { models: ['claude-opus-5-5'], rows: [row(H - 3, 5, 5_000_000), row(H - 2, 3, 2_000_000)] } }
  const withTranscripts = plan(stored)
  expect(withTranscripts.layer.req).toBe(0)
  expect(withTranscripts.notes.some(n => n.startsWith('The old request log is not needed here'))).toBe(true)

  // In Cowork both tools logged the same hour: only what the old one knows beyond it comes along.
  const cowork = plan(stored, own({ isLedgerMode: true, ledger: { models: ['claude-opus-5-5'], rows: [row(H - 2, 1, 500_000)] } }))
  expect([cowork.ledger.req, cowork.ledger.micros, cowork.ledger.isUsed]).toEqual([7, 6_500_000, true])
  expect(beyond({ models: ['a'], rows: [row(1, 2, 20)] }, { models: ['a'], rows: [row(1, 2, 20)] }).rows.rows).toEqual([])
})

test('an import reads its source as data from outside: wrong shapes are left behind, nothing is trusted', async () => {
  expect('error' in planImport('a string', own(), SOURCE, NOW)).toBe(true)
  expect('error' in planImport([1, 2], own(), SOURCE, NOW)).toBe(true)
  expect('error' in planImport(null, own(), SOURCE, NOW)).toBe(true)

  const long = 'x'.repeat(5_000)
  const p = plan({
    'scan-v1': {
      v: 2,
      files: {
        '/gone/negative.jsonl': { cwd: '/w', models: ['m'], rows: [[H, 0, -5, 0, 0, 0, 0, 0, 100]] },
        '/gone/nan.jsonl': { cwd: '/w', models: ['m'], rows: [[H, 0, 1, 0, 0, 0, 0, 0, Number.NaN]] },
        '/gone/model.jsonl': { cwd: '/w', models: ['m'], rows: [[H, 7, 1, 0, 0, 0, 0, 0, 100]] },
        '/gone/text.jsonl': { cwd: '/w', models: ['m'], rows: [['1', 0, 1, 0, 0, 0, 0, 0, 100]] },
        '/gone/none.jsonl': 42,
        '/gone/ok.jsonl': { cwd: long, models: [long], rows: [[H, 0, 1, 0, 0, 0, 0, 0, 100, 'extra', { deep: true }]] },
      },
      gone: 'not a map',
    },
    'ledger-v1': 'nope',
    prefs: { prefs: { showBand: 'yes', scope: 'everyone', preflight: 'auto', keepWarm: true } },
    device: { id: '../../etc/passwd', name: long },
    'sync-link': { folder: 'relative/folder', token: 'github_pat_SENTINEL_0123456789abcdef' },
    'handoff:/w': { text: 42, at: NOW },
    'handoff:/v': { text: 'kept', at: -1 },
    ttlShare: 7,
    ttlRecent: 'forever',
    ['__proto__x']: 1,
    [long]: 1,
  })
  // One entry is no usage at all; of the others, each bad row is left out by itself.
  expect([p.usage.malformed, p.usage.badRows]).toEqual([1, 4])
  expect([p.layer.req, p.layer.micros]).toEqual([1, 100])
  const kept = Object.values(p.layer.archives)[0]
  expect(kept?.cwd.length).toBe(400)
  expect(kept?.models[0]?.length).toBe(80)
  expect(kept?.rows[0]?.length).toBe(9)
  // No setting that starts a model call, no identity, no folder, no handoff, no lifetime came through.
  expect(p.prefs).toEqual({})
  expect(p.device).toBe(undefined)
  expect(p.folder).toBe(undefined)
  expect(p.handoffs).toEqual({})
  expect(p.ttl).toEqual({})
  expect(p.unsupported.every(key => key.length <= 40)).toBe(true)
  // The token is nowhere in the plan: not in the layer, not in a note.
  expect(JSON.stringify(p).includes('SENTINEL')).toBe(false)
  expect(p.notes.some(n => n.startsWith('A GitHub token was stored there in plain text. It is not copied.'))).toBe(true)

  expect(cleanRows({ models: ['m'], rows: [[1, 0, 1, 2, 3, 4, 5, 6, 7]] })?.rows).toEqual([[1, 0, 1, 2, 3, 4, 5, 6, 7]])
  expect(cleanRows({ models: 'm', rows: [] })).toBe(undefined)
  expect(asLayer({ v: 2 })).toBe(undefined)
  expect(asLayer('x')).toBe(undefined)
})

test('the same store read twice plans the same import, and the layer is rolled up to fit, losing nothing', async () => {
  const rows: number[][] = []
  for (let d = 1; d <= 500; d++) for (let h = 0; h < 6; h++) rows.push(row(H - d * 24 - h, 1, 1_000, h % 2))
  const stored = { 'scan-v1': { v: 2, files: { '@archive:/work/app': agg('/work/app', rows) } } }
  const first = plan(stored)
  expect(first.layer.fingerprint).toBe(plan(stored).layer.fingerprint)
  expect([first.layer.req, first.layer.micros]).toEqual([3_000, 3_000_000])

  const before = totals(first.layer.archives['/work/app'] ?? { models: [], rows: [] })
  const small = fitLayer(JSON.parse(JSON.stringify(first.layer)) as typeof first.layer, NOW, 4_000)
  expect(JSON.stringify(small).length <= 4_000).toBe(true)
  expect(totals(small.archives['/work/app'] ?? { models: [], rows: [] })).toEqual(before)

  // The layer joins the history as archives of its own, beside this plugin's.
  const mine: ScanCache = { v: 2, files: { '/p/s.jsonl': agg('/work/app', [row(H - 1, 2, 500_000)]) } }
  const hist = summarize(withLegacy(mine, first.layer.archives), NOW, [], 0)
  expect([hist.total.req, Math.round(hist.total.usd * 100)]).toEqual([3_002, 350])
  expect(summarize(mine, NOW, [], 0).total.req).toBe(2)
})

// ---------------------------------------------------------------- 01.03: history is rolled up, never dropped

test('old hours are rolled up into days and months, and every total stays what it was (01.03)', { timeoutMs: 30_000 }, async () => {
  const rows: number[][] = []
  for (let d = 0; d < 900; d++) for (let h = 0; h < 4; h++) rows.push(row(H - d * 24 - h * 5, 1 + (d % 3), 1_234 + d, h % 2))
  const all: Rows = { models: ['claude-opus-5-5', 'claude-sonnet-5-5'], rows }
  const rolled = coarsen(all, NOW)
  expect(rolled.rows.length < rows.length / 3).toBe(true)
  expect(totals(rolled)).toEqual(totals(all))
  // Rolling up again changes nothing more, and the last 90 days keep their hours.
  expect(coarsen(rolled, NOW)).toEqual(rolled)
  const recent = (r: Rows) => r.rows.filter(x => (x[0] ?? 0) > H - 89 * 24).length
  expect(recent(rolled)).toBe(recent(all))

  // A history far beyond what the store holds: it fits, and is still all there, a year and more back.
  const cache: ScanCache = { v: 2, files: {} }
  for (let f = 0; f < 40; f++) {
    cache.files[`/p/-work-app${f % 5}/s${f}.jsonl`] = agg(`/work/app${f % 5}`, rows.map(r => [...r]), { mtimeMs: NOW - (f + 3) * DAY })
  }
  const before = summarize(cache, NOW, [], 0)
  const fit = fitCache(cache, NOW, 60_000)
  expect(JSON.stringify(fit).length <= 60_000).toBe(true)
  const after = summarize(fit, NOW, [], 0)
  expect([after.total.req, after.total.output, after.total.usd.toFixed(4)]).toEqual([before.total.req, before.total.output, before.total.usd.toFixed(4)])
  expect(after.months.length).toBe(before.months.length)
  expect(after.months.map(m => [m.key, m.req])).toEqual(before.months.map(m => [m.key, m.req]))
})

// ---------------------------------------------------------------- 01.08: projects by folder identity

test('two folders with the same name are two projects, and one folder spelled two ways is one (01.08)', async () => {
  const cache: ScanCache = {
    v: 2,
    files: {
      a: agg('/work/client-a/app', [row(H - 1, 1, 1_000_000)]),
      b: agg('/work/client-b/app', [row(H - 1, 2, 2_000_000)]),
      c: agg('C:\\Users\\Ann\\Code\\Site', [row(H - 1, 3, 3_000_000)]),
      d: agg('c:/users/ann/code/site/', [row(H - 1, 4, 4_000_000)]),
    },
  }
  const projects = summarize(cache, NOW, [], 0).projects
  expect(projects.map(p => [p.label, p.req]).sort()).toEqual([
    ['Site', 7],
    ['app (client-a)', 1],
    ['app (client-b)', 2],
  ])
  // The key is a hash, not the path: nothing of the folder's place is in it.
  expect(projects.every(p => /^p-[0-9a-z]+$/.test(p.key))).toBe(true)
})

// ---------------------------------------------------------------- editions

test('an edition is light unless it is plainly pro, and only Pro has Pro\'s features', async () => {
  expect([asEdition(undefined), asEdition(''), asEdition('PRO '), asEdition('max'), asEdition('light')]).toEqual(['light', 'light', 'pro', 'light', 'light'])
  expect([has('light', 'insights'), has('light', 'diagnostics'), has('pro', 'profiles')]).toEqual([false, false, true])
  expect(editionReport('light').includes('Pro adds (off in Light):')).toBe(true)
  expect(editionReport('pro').startsWith('Usage Pilot Pro is running (edition: pro).')).toBe(true)
})

// ---------------------------------------------------------------- Usage Pilot Pro

test('a cold start is given its likely cause', async () => {
  const seen = { idleMs: 60_000, ttlMs: HOUR, modelBefore: 'claude-opus-5-5', model: 'claude-opus-5-5', wasCompacted: false, wasResumed: false }
  expect(missCause({ ...seen, wasCompacted: true, model: 'claude-sonnet-5-5' })).toBe('compaction')
  expect(missCause({ ...seen, model: 'claude-sonnet-5-5' })).toBe('model')
  expect(missCause({ ...seen, idleMs: 2 * HOUR })).toBe('expired')
  expect(missCause({ ...seen, idleMs: 2 * HOUR, wasResumed: true })).toBe('resumed')
  expect(missCause({ ...seen, effortBefore: 'low', effort: 'high' })).toBe('effort')
  expect(missCause(seen)).toBe('unknown')
  expect(causeText({ at: NOW, tokens: 1, extraUsd: 1, idleMs: 2 * HOUR, cause: 'expired' }, '1h')).toBe('nothing was sent for 2h 00m, longer than the 1h lifetime')
})

test('a diagnostic text leaves no credential, user name or mail address in it', async () => {
  const text = [
    'token github_pat_11ABCDEFG0123456789_abcdefghijklmnop failed',
    'ghp_abcdefghijklmnopqrstuvwxyz0123456789',
    'key sk-ant-api03-abcdefghijklmnop',
    'Authorization: Bearer abcdefghijklmnopqrstuvwxyz.123',
    'C:\\Users\\Ann Example\\Documents\\secret\\a.ts and /home/ann/work and /Users/ann/x',
    'D:\\Homes\\ann\\.claude\\store.json',
    'mail ann.example+x@example.org',
  ].join('\n')
  const out = redact(text, 'D:\\Homes\\ann')
  expect(/github_pat_|ghp_|sk-ant-|abcdefghijklmnop|Ann|ann|example\.org/.test(out)).toBe(false)
  expect(out.includes('~\\.claude\\store.json')).toBe(true)
  expect(out.includes('[token]') && out.includes('[key]') && out.includes('[credential]') && out.includes('[mail]')).toBe(true)
})

test('a settings profile is read as data: only known settings of the right kind, and what calls a model is named', async () => {
  expect(readProfile('not json')).toBe(undefined)
  expect(readProfile(JSON.stringify({ kind: 'other', v: 1, settings: {} }))).toBe(undefined)
  const profile = readProfile(
    JSON.stringify({
      kind: 'usage-pro-profile',
      v: 1,
      at: NOW,
      settings: { edition: 'pro', keepWarm: true, preflight: 'auto', dailyBudgetUsd: 20, monthlyBudgetUsd: -5, cacheTtl: '9h', syncToken: 'github_pat_SENTINEL', syncFolder: '/x', showBand: 'yes' },
    }),
  )
  expect(profile?.settings).toEqual({ edition: 'pro', keepWarm: true, preflight: 'auto', dailyBudgetUsd: 20 })
  const diff = profileDiff(profile ?? { kind: 'usage-pro-profile', v: 1, at: 0, settings: {} }, { edition: 'pro', keepWarm: false, preflight: 'prefix', dailyBudgetUsd: 0 })
  expect(diff.changes).toEqual(['keepWarm: false → true', 'preflight: prefix → auto', 'dailyBudgetUsd: 0 → 20'])
  expect(diff.calls).toEqual(['keepWarm', 'preflight'])
})

test('the pace and the cost of a turn are worked out from what is counted, and say so when there is too little', async () => {
  const bucket = { req: 1, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, usd: 0 }
  const hist = { month: { ...bucket, usd: 90 }, days: [{ ...bucket, usd: 9, key: 'd0', label: 'today' }] } as unknown as History
  const lines = paceLines(hist, NOW, 100, false)
  expect(lines.length > 0 && lines.every(line => typeof line === 'string' && line.length > 0)).toBe(true)
  expect(lines.join(' ').includes('$90')).toBe(true)
  expect(turnLines([], 0, false)).toEqual(['What a turn costs here: needs three finished turns in this chat first.'])
})
