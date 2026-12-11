import { expect, test } from 'claude-code/testing'

import {
  accountLines,
  addUsage,
  asAccounts,
  backupBody,
  deviceGroups,
  groupLines,
  health,
  mapRows,
  mappedProjects,
  mergeCal,
  mergeGaps,
  pickBackup,
  projectMap,
  readBackup,
  restorePlan,
  settingsOffer,
  sharedProjectLines,
  storageLines,
  syncCategories,
  syncLines,
  syncWait,
} from '../hooks/fleet'
import type { Backup } from '../hooks/fleet'
import { asDoc, emptyReport } from '../hooks/sync'
import type { DeviceDoc, DeviceRow, HistoryRow } from '../types'

const NOW = new Date(2026, 10, 18, 12).getTime()
const MINUTE = 60_000
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

const bucket = (usd: number, req = 1) => ({ req, input: 0, output: 0, cacheRead: 0, write5m: 0, write1h: 0, usd, saved: 0 })
const project = (label: string, usd: number, req = 1): HistoryRow => ({ ...bucket(usd, req), key: label, label })
const doc = (id: string, name: string, more: Partial<DeviceDoc> = {}): DeviceDoc => ({ v: 1, id, name, kind: 'device', os: 'win', app: '2.0.0', at: NOW - 10 * MINUTE, parts: {}, ...more })

test('usage is always shared, every other part only by name, and what is no part is named', () => {
  expect([...syncCategories('').on]).toEqual(['usage'])
  const picked = syncCategories('Usage, projects; prompts learning')
  expect([...picked.on]).toEqual(['usage', 'projects', 'learning'])
  expect(picked.unknown).toEqual(['prompts'])
})

test('mapped projects are folded under their label, and only those named are shared', () => {
  const { map, errors } = projectMap('Shop=shop-web, Shop API; =broken; Tools=cli')
  expect(errors).toEqual(['"=broken" is not label=name, name'])
  expect([map.get('shop-web'), map.get('shop api'), map.get('shop'), map.get('cli')]).toEqual(['Shop', 'Shop', 'Shop', 'Tools'])
  const rows = [project('shop-web', 3, 2), project('Shop API', 2, 1), project('private-notes', 9, 4)]
  const folded = mapRows(rows, map)
  expect(folded.map(r => [r.label, r.usd, r.req])).toEqual([['Shop', 5, 3], ['private-notes', 9, 4]])
  // The rows given are left as they were.
  expect(rows[0]?.usd).toBe(3)
  expect(mapRows(rows, new Map()).length).toBe(3)
  const shared = mappedProjects(rows, map)
  expect(shared).toEqual({ Shop: { usd: 5, req: 3 } })
  expect(JSON.stringify(shared).includes('private')).toBe(false)
  const lines = sharedProjectLines([doc('lap', 'Laptop', { extra: { projects: { Shop: { usd: 1, req: 1 }, Tools: { usd: 4, req: 2 } } } }), doc('old', 'Old', { gone: true, extra: { projects: { Shop: { usd: 100, req: 1 } } } })], shared, 'desk')
  expect(lines).toEqual(['Mapped projects this month, over every device that shares them:', 'Shop: $6.00 · 4 requests · 2 devices', 'Tools: $4.00 · 2 requests · 1 device'])
  expect(sharedProjectLines([], {}, 'desk')).toEqual([])
})

test('what other devices learned and set is offered, never taken by itself', () => {
  const docs = [doc('lap', 'Laptop', { extra: { learning: { gaps: [5, 6, 7] }, settings: { at: NOW, values: { keepWarm: true, dailyBudgetUsd: 20, unknownHere: 1 } } } }), doc('me', 'Desk', { extra: { learning: { gaps: [99] } } })]
  // Another device's breaks come before this one's own, each as often as it occurred: a five that both saw is two fives.
  expect(mergeGaps([1, 5], docs, 'me')).toEqual([5, 6, 7, 1, 5])
  // This device's own sixty are never pushed out by what another one learned.
  const own = Array.from({ length: 60 }, (_, i) => i + 100)
  expect(mergeGaps(own, docs, 'me')).toEqual(own)
  expect(mergeGaps(own.slice(0, 40), docs, 'me')).toEqual([5, 6, 7, ...own.slice(0, 40)])
  const offer = settingsOffer(docs, 'me', { keepWarm: false, dailyBudgetUsd: 20 })
  // A setting that is the same here, or that this version does not have, is no change.
  expect(offer).toEqual({ from: 'Laptop', at: NOW, changes: [['keepWarm', true]] })
  expect(settingsOffer([doc('me', 'Desk')], 'me', {})).toBe(undefined)
})

test('the wait before a sync follows the mode, and failures back off to two hours at most', () => {
  expect(syncWait('manual', 15, true, 0, false)).toBe(Infinity)
  expect(syncWait('periodic', 30, true, 0, false)).toBe(30 * MINUTE)
  expect(syncWait('adaptive', 15, true, 0, false)).toBe(5 * MINUTE)
  expect(syncWait('adaptive', 15, false, 0, false)).toBe(15 * MINUTE)
  // A cloud session's machine may be gone in five minutes: it publishes at once.
  expect(syncWait('adaptive', 15, true, 0, true)).toBe(0)
  expect(syncWait('adaptive', 15, true, 1, false)).toBe(10 * MINUTE)
  expect(syncWait('adaptive', 15, true, 3, false)).toBe(40 * MINUTE)
  expect(syncWait('adaptive', 15, true, 30, false)).toBe(2 * HOUR)
  expect(syncWait('adaptive', 15, true, 2, true)).toBe(4 * MINUTE)
})

test('a device is fresh, recent, stale or silent by when it last published, with what stands out', () => {
  expect(health(NOW - MINUTE, '2.0.0', NOW, '2.1.0', true, true)).toEqual({ state: 'fresh', notes: [] })
  expect(health(NOW - 5 * HOUR, '1.9.0', NOW, '2.1.0', false, true, 'GitHub answered 500')).toEqual({
    state: 'recent',
    notes: ['runs version 1.9.0, this device 2.1.0', 'its file is not encrypted yet: set the passphrase there', 'its last sync failed: GitHub answered 500'],
  })
  expect(health(NOW - 3 * DAY, '2.0.0', NOW, '2.0.0', true, false).state).toBe('stale')
  expect(health(NOW - 30 * DAY, '2.0.0', NOW, '2.0.0', false, false)).toEqual({ state: 'silent', notes: [] })
})

test('the sync report says where, when, how encrypted, and what stayed closed', () => {
  const base = { now: NOW, target: 'folder', where: 'a synced folder', mode: 'adaptive', syncedAt: NOW - 2 * MINUTE, error: '', failures: 0, nextInMs: 3 * MINUTE, myId: 'me', myApp: '2.0.0', hasPassphrase: true, isStrong: true, categories: ['usage'], docs: [doc('me', 'Desk'), doc('lap', 'Laptop', { at: NOW - 3 * DAY })], report: { ...emptyReport(), sealed: ['me'], plain: ['lap'], locked: ['x'], newer: ['y'], retries: 1 }, unread: ['z'] }
  const lines = syncLines(base)
  expect(lines[0]).toBe('Syncing through a synced folder, adaptive: next in about 3m 00s.')
  expect(lines[1]).toBe('Last successful sync 2m 00s ago.')
  expect(lines[2]).toBe("Encryption: on. This device's file is encrypted before it leaves; only devices with the same passphrase can read it.")
  expect(lines[3]).toBe('Shared from this device: usage.')
  expect(lines[4]).toBe('Desk (this device): fresh, published 10m 00s ago')
  expect(lines[5]).toBe('Laptop: stale, published 3d 0h ago · its file is not encrypted yet: set the passphrase there')
  expect(lines[6]).toBe('1 device file is encrypted with a passphrase this device does not have: the passphrases differ. Their usage is not counted here.')
  expect(lines[7]).toBe('1 device file was written by a newer version of the plugin and left alone: update the plugin here to read it.')
  expect(lines[8]).toBe('1 file in the sync place could not be read (damaged or too large) and was left alone.')
  expect(lines[9]).toBe("1 write in this chat met another session's write and was done again on top of it.")
  const plain = syncLines({ ...base, hasPassphrase: false, isStrong: false, mode: 'manual', nextInMs: Infinity, syncedAt: 0, error: 'cannot read the sync folder', failures: 3, report: emptyReport(), unread: [] })
  expect(plain[0]).toBe('Syncing through a synced folder, manual: only when you run /devices sync.')
  expect(plain[1]).toBe('No sync has finished in this chat yet.')
  expect(plain[2]).toBe('Last error: cannot read the sync folder (3 in a row; the wait doubles each time, up to two hours).')
  expect(plain[3]?.startsWith('Encryption: off. The files hold token counts, costs, model ids and device names in clear text.')).toBe(true)
  expect(syncLines({ ...base, hasPassphrase: true, isStrong: false })[2]?.includes('The passphrase is short')).toBe(true)
  expect(syncLines({ ...base, target: 'off' })).toEqual(['Sync is off: this device publishes nothing and reads nothing. /devices link <folder> or the settings turn it on.'])
})

const row = (id: string, name: string, seen: number, usd: number, isThis = false): DeviceRow => ({ id, name, kind: 'device', os: 'win', isThis, last: seen, seen, today: bucket(usd), week: bucket(usd * 2), month: bucket(usd * 3) }) as DeviceRow

test('devices add up by group, and one not seen for long is listed apart with its totals kept', () => {
  expect(deviceGroups('Work=Desk, Laptop; home = PC; =x; junk')).toEqual({ work: ['desk', 'laptop'], home: ['pc'] })
  const rows = [row('a', 'Desk', NOW, 1, true), row('b', 'Laptop', NOW - DAY, 2), row('c', 'PC', NOW - 2 * DAY, 4), row('d', 'Attic', NOW - 90 * DAY, 8)]
  expect(groupLines(rows, deviceGroups('work=Desk, Laptop'), NOW, 30)).toEqual([
    'work (2 devices: Desk, Laptop): today $3.00 · 7 days $6.00 · 30 days $9.00',
    'in no group (PC): today $4.00 · 7 days $8.00 · 30 days $12.0',
    '1 device not seen for over 30 days (Attic): $24.0 in the last 30 days. Their totals stay counted; /devices forget <name> removes one for good.',
  ])
  // With no expiry set nothing is old, and this device never is.
  expect(groupLines(rows, {}, NOW, 0)).toEqual(['No device group is set. The setting "Device groups" takes them as group=name, name; group2=name.'])
  expect(groupLines([], {}, NOW, 0)).toEqual(['No device is known yet.'])
})

test('usage is kept by account, and the limits of two accounts are never added up', () => {
  let all = addUsage(undefined, 'aaaa1111', NOW - DAY, 2, 10)
  all = addUsage(all, 'aaaa1111', NOW, 3, 5)
  all = addUsage(all, 'bbbb2222', NOW, 1, 1)
  expect(all.aaaa1111).toEqual({ first: NOW - DAY, last: NOW, usd: 5, req: 15, days: { '2026-11-17': { usd: 2, req: 10 }, '2026-11-18': { usd: 3, req: 5 } } })
  // No account, nothing counted; a broken record from the store is dropped; only the last 62 days stay by day.
  expect(addUsage(all, '', NOW, 9, 9)).toEqual(all)
  expect(asAccounts({ 'BAD KEY': {}, aaaa1111: null, cccc3333: { usd: 'x', days: { nope: { usd: 1, req: 1 } } } })).toEqual({ cccc3333: { first: 0, last: 0, usd: 0, req: 0, days: {} } })
  let long: unknown
  for (let i = 0; i < 70; i++) long = addUsage(long, 'aaaa1111', NOW - i * DAY, 1, 1)
  expect(Object.keys(asAccounts(long).aaaa1111?.days ?? {}).length).toBe(62)
  expect(asAccounts(long).aaaa1111?.usd).toBe(70)

  const named = { ...all, aaaa1111: { ...all.aaaa1111, label: 'Work', plan: 100 } } as ReturnType<typeof asAccounts>
  const lines = accountLines(named, 'aaaa1111', NOW, [doc('lap', 'Laptop', { extra: { acct: 'aaaa1111' } })], 'claude.ai')
  expect(lines[0]).toBe('Work (signed in now): this month $5.00 · all counted $5.00 over 15 requests since 2026-11-17 · plan $100.0 a month: 0.1× its price so far · on Laptop')
  expect(lines[1]).toBe('account bbbb: this month $1.00 · all counted $1.00 over 1 requests since 2026-11-18')
  expect(lines[2]).toBe('All accounts together this month: $6.00. Their limits are separate and are never added up: the limits shown are those of the account signed in now.')
  expect(accountLines({}, '', NOW, [], 'api-key')).toEqual(['The app names no account for this chat (api-key), so usage cannot be told apart by account here. Everything is counted together.'])
  expect(accountLines({}, 'dddd4444', NOW, [], 'claude.ai')[0]).toBe('account dddd (signed in now): nothing counted yet.')
})

test('the storage report groups what is kept and says how each part is trimmed', () => {
  const lines = storageLines([['scan-v1', 2_000_000], ['handoff:/work/app', 3_000], ['handoffs', 1_000], ['reqlog', 20_000], ['ratios:aaaa1111', 500], ['prefs', 300]], 4 * 1024 * 1024)
  expect(lines[0]).toBe('This plugin keeps 2.02M characters on this computer, 48% of the 4.19M the app allows a plugin.')
  expect(lines[1]?.startsWith('usage read from transcripts: 2.00M (99%)')).toBe(true)
  expect(lines.some(l => l.startsWith('handoffs: 4.0k'))).toBe(true)
  expect(lines.some(l => l.startsWith('settings and small state (1 entries): 300'))).toBe(true)
  // A folder name that is part of a key never shows.
  expect(lines.join('\n').includes('/work/app')).toBe(false)
})

const sumOf = (keys: Record<string, unknown>) => `sum:${backupBody(keys).length}`
const backupOf = (keys: Record<string, unknown>, more: Partial<Backup> = {}): Backup => ({ kind: 'usage-pro-backup', v: 1, at: NOW, app: '2.0.0', withTexts: false, sum: sumOf(keys), keys, ...more })

test('a backup leaves out this device, its sync link and what you wrote unless asked', () => {
  const entries: [string, unknown][] = [['scan-v1', { v: 2 }], ['device', { id: 'x' }], ['sync-link', { folder: '/x' }], ['sync-salt', 'abc'], ['prefs', {}], ['handoff:/work/app', { text: 'mine' }], ['templates', { a: 'b' }], ['gaps', [1]], ['nothing', undefined]]
  expect(Object.keys(pickBackup(entries, false))).toEqual(['scan-v1', 'gaps'])
  expect(Object.keys(pickBackup(entries, true))).toEqual(['scan-v1', 'handoff:/work/app', 'templates', 'gaps'])
  // The same content gives the same text to sum, whatever order it was read in.
  expect(backupBody({ b: 1, a: 2 })).toBe(backupBody({ a: 2, b: 1 }))
})

test('a restore is planned from a checked file: a changed one restores nothing, and a key this plugin does not store is refused', () => {
  expect(readBackup('nope').error).toBe('that file is not JSON')
  expect(readBackup('{"kind":"other"}').error).toBe('that file is not a backup of this plugin')
  expect(readBackup(JSON.stringify(backupOf({}, { v: 2 as never }))).error).toBe('that backup is in format 2, which this version does not read: update the plugin')
  const keys = { gaps: [1, 2], 'scan-v1': { v: 2, files: {} }, 'sync-link': { token: 'ghp_x' }, device: { id: 'other' }, evil: 1, accounts: {} }
  const backup = readBackup(JSON.stringify(backupOf(keys))).backup
  if (!backup) throw new Error('no backup')
  const current = new Map<string, unknown>([['gaps', [1, 2]], ['scan-v1', { v: 2, files: { a: 1 } }]])
  const plan = restorePlan(backup, current, sumOf(keys))
  expect(plan.write).toEqual(['scan-v1', 'accounts'])
  expect(plan.same).toEqual(['gaps'])
  expect(plan.refused).toEqual(['sync-link', 'device', 'evil'])
  expect(plan.lines[0]).toBe('Backup of 2026-11-18, written by version 2.0.0; its checksum holds.')
  expect(plan.lines[1]).toBe('Would replace 2 entries: scan-v1, accounts.')
  expect(plan.lines[3]).toBe('3 entries in the file are not something this plugin stores and would be left out.')
  const bent = restorePlan(backup, current, 'sum:other')
  expect(bent.write).toEqual([])
  expect(bent.lines).toEqual(['The checksum does not match: the file was changed or cut after it was written. Nothing is restored from it.'])
  expect(restorePlan(backupOf({ gaps: [1, 2] }), current, sumOf({ gaps: [1, 2] })).lines[1]).toBe('Everything in it is already here: nothing to restore.')
})

test('preflight estimates learned on another device are added once, in order of time, and not those from before a reset here (07.10)', () => {
  const own = [{ at: 10, predicted: 1, actual: 2, steps: 3 }]
  const docs = [doc('lap', 'Laptop', { extra: { learning: { gaps: [], cal: [[5, 1, 1, 1], [10, 9, 9, 9], [20, 2, 3, 4]] } } }), doc('me', 'Desk', { extra: { learning: { gaps: [], cal: [[30, 1, 1, 1]] } } })]
  expect(mergeCal(own, docs, 'me').map(c => c.at)).toEqual([5, 10, 20])
  expect(mergeCal(own, docs, 'me')[1]).toEqual(own[0])
  expect(mergeCal([], docs, 'me', 10).map(c => c.at)).toEqual([20])
  // Read from outside, only rows of four numbers with a real estimate and cost are kept.
  const read = asDoc(JSON.stringify({ v: 1, id: 'lap', name: 'Laptop', kind: 'device', os: '', app: '', at: 1, parts: {}, extra: { learning: { gaps: [60_000], cal: [[5, 1, 1, 1], [6, 0, 1, 1], ['x', 1, 1, 1], [7, 1, 1]] } } }))
  expect(read?.extra?.learning).toEqual({ gaps: [60_000], cal: [[5, 1, 1, 1]] })
})
