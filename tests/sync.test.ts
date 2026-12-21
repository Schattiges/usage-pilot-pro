import { expect, test } from 'claude-code/testing'

import { asEnvelope, KDF_MIN, keyRing, sealText, toBase64 } from '../hooks/crypt'

import type { DeviceDoc, DeviceInfo } from '../types'
import type { Rows } from '../hooks/scan'
import {
  asDoc,
  asExtra,
  devicesCache,
  devicesLine,
  devicesOf,
  docRows,
  docVersion,
  emptyReport,
  exportCsv,
  fitPart,
  hostHome,
  identify,
  nextDoc,
  rename,
  summarizeDevices,
  syncOnce,
  tombstone,
} from '../hooks/sync'
import type { SyncMore, SyncReport } from '../hooks/sync'
import { RetryLater, retryAfterMs } from '../hooks/sync'
import type { GistState, Target } from '../hooks/sync'
import { summarize } from '../hooks/scan'

const NOW = Date.parse('2026-11-18T12:00:00Z')
const HOUR = 3_600_000
const DAY = 24 * HOUR
const H = Math.floor(NOW / HOUR)

/** `req` requests of `usd` dollars in all, `hoursAgo` hours before now. */
const usage = (hoursAgo: number, req: number, usd: number): Rows => ({
  models: ['claude-opus-5-5'],
  rows: [[H - hoursAgo, 0, req, 100, 200, 10_000, 0, 0, usd * 1e6]],
})

const DESK: DeviceInfo = { id: 'desk', name: 'Desk', kind: 'device', os: 'Windows' }
const LAPTOP: DeviceInfo = { id: 'laptop', name: 'Laptop', kind: 'device', os: 'macOS' }
const WINDOWS = [{ kind: 'five_hour', percentUsed: 40, resetsAt: new Date(NOW + 2 * HOUR).toISOString() }]

/** A folder in memory, with the calls `$.fs` answers and a count of the writes. */
function disk() {
  const files = new Map<string, string>()
  const writes: string[] = []
  const fs = {
    list: async (dir: string) =>
      [...files.keys()]
        .filter(path => path.startsWith(`${dir}/`))
        .map(path => ({ name: path.slice(dir.length + 1), kind: 'file' as const, size: (files.get(path) ?? '').length, mtimeMs: 0, isLink: false })),
    read: async (path: string) => {
      const text = files.get(path)
      if (text === undefined) throw new Error('fs.read failed: ENOENT')

      return text
    },
    write: async (path: string, text: string) => {
      writes.push(path)
      files.set(path, text)
    },
    exists: async (dir: string) => [...files.keys()].some(path => path.startsWith(`${dir}/`)),
  }

  return { files, writes, $: { fs } as never }
}

type Init = { method?: string; headers?: Record<string, string>; body?: string }

/** GitHub's gist API in memory: list, create, read with an ETag, update. */
function github() {
  const gists: { id: string; created_at: string; files: Record<string, { content: string }> }[] = []
  const log: string[] = []
  let version = 0
  const answer = (status: number, body: unknown, headers: Record<string, string> = {}) => ({
    status,
    ok: status >= 200 && status < 300,
    headers,
    text: JSON.stringify(body),
  })
  const fetch = async (url: string, init: Init = {}) => {
    const path = url.replace('https://api.github.com', '')
    const method = init.method ?? 'GET'
    log.push(`${method} ${path.split('?')[0]}`)
    if (init.headers?.authorization !== 'Bearer good') return answer(401, {})
    if (method === 'GET' && path.startsWith('/gists?')) return answer(200, gists)
    if (method === 'POST' && path === '/gists') {
      const made = { id: `g${gists.length + 1}`, created_at: `2026-11-${10 + gists.length}`, files: (JSON.parse(init.body ?? '{}') as { files: Record<string, { content: string }> }).files }
      gists.push(made)

      return answer(201, made)
    }
    const gist = gists.find(g => path === `/gists/${g.id}`)
    if (!gist) return answer(404, {})
    if (method === 'PATCH') {
      Object.assign(gist.files, (JSON.parse(init.body ?? '{}') as { files: Record<string, { content: string }> }).files)
      version += 1

      return answer(200, gist)
    }
    if (init.headers?.['if-none-match'] === `"v${version}"`) return answer(304, {})

    return answer(200, gist, { etag: `"v${version}"` })
  }

  return { gists, log, $: { http: { fetch } } as never }
}

const FOLDER: Target = { kind: 'folder', folder: '/drive/usage-pilot' }
const sum = (rows: Rows, column: number) => rows.rows.reduce((s, r) => s + (r[column] ?? 0), 0)

test('two devices meet in a synced folder, each writing only its own file', async () => {
  const drive = disk()
  const gist: GistState = { docs: [] }
  const deskRows = usage(1, 4, 3)
  const laptopRows = usage(2, 2, 1)

  // The desk goes first and is alone; then the laptop joins.
  expect((await syncOnce(drive.$, FOLDER, gist, DESK, 'desk', deskRows, NOW, '1.0.0')).length).toBe(1)
  expect((await syncOnce(drive.$, FOLDER, gist, LAPTOP, 'laptop', laptopRows, NOW, '1.0.0')).length).toBe(2)
  expect([...drive.files.keys()].sort()).toEqual(['/drive/usage-pilot/usage-pilot-desk.json', '/drive/usage-pilot/usage-pilot-laptop.json'])

  // Back on the desk: it reads the laptop's file and, unchanged itself, writes nothing.
  const docs = await syncOnce(drive.$, FOLDER, gist, DESK, 'desk', deskRows, NOW + 60_000, '1.0.0')
  expect(drive.writes.length).toBe(2)
  const view = summarizeDevices(devicesOf(docs, DESK, 'desk', deskRows, NOW), 'desk', NOW, WINDOWS)
  expect(view.rows.map(r => [r.name, r.isThis, r.today.usd])).toEqual([
    ['Desk', true, 3],
    ['Laptop', false, 1],
  ])
  expect(view.all.today.usd).toBe(4)
  expect(view.all.today.req).toBe(6)
  // Both used the 5-hour window that is running.
  expect(view.rows[1]?.windows.five_hour?.usd).toBe(1)
  expect(view.all.windows.five_hour?.usd).toBe(4)

  // New usage on the desk is published at its next sync.
  await syncOnce(drive.$, FOLDER, gist, DESK, 'desk', usage(1, 5, 4), NOW + 120_000, '1.0.0')
  expect(drive.writes.length).toBe(3)
  // The files hold numbers, model ids and the device name: nothing of the work itself.
  const file = JSON.parse(drive.files.get('/drive/usage-pilot/usage-pilot-desk.json') ?? '{}') as DeviceDoc
  expect(Object.keys(file).sort()).toEqual(['app', 'at', 'id', 'kind', 'name', 'os', 'parts', 'v'])
  expect(Object.keys(file.parts.desk ?? {}).sort()).toEqual(['at', 'models', 'rows'])
})

test('every device folded together is the history of all of them', async () => {
  const drive = disk()
  const gist: GistState = { docs: [] }
  await syncOnce(drive.$, FOLDER, gist, LAPTOP, 'laptop', usage(30, 2, 1), NOW, '1.0.0')
  const docs = await syncOnce(drive.$, FOLDER, gist, DESK, 'desk', usage(1, 4, 3), NOW, '1.0.0')
  const list = devicesOf(docs, DESK, 'desk', usage(1, 4, 3), NOW)
  const all = summarize(devicesCache(list), NOW, WINDOWS, 0)
  expect(all.total.usd).toBe(4)
  expect(all.total.req).toBe(6)
  // One row per device where a single device has one per project.
  expect(all.projects.map(p => p.label).sort()).toEqual(['Desk', 'Laptop'])
  expect(devicesLine({ ...summarizeDevices(list, 'desk', NOW, WINDOWS), at: NOW, target: 'folder', where: 'x', status: 'ok', syncedAt: NOW })).toBe(
    '2 devices today: Desk (this) $3.00 · Laptop $0 · all $3.00 (30 days $4.00).',
  )
  expect(devicesLine(null).startsWith('Device sync is off')).toBe(true)
})

test('a conflicted copy of a device file loses to the newer one', async () => {
  const drive = disk()
  const older = nextDoc(undefined, LAPTOP, 'laptop', fitPart(usage(2, 1, 1), NOW), NOW - HOUR, '1.0.0')
  const newer = nextDoc(undefined, LAPTOP, 'laptop', fitPart(usage(2, 5, 9), NOW), NOW, '1.0.0')
  drive.files.set('/drive/usage-pilot/usage-pilot-laptop (conflicted copy).json', JSON.stringify(older))
  drive.files.set('/drive/usage-pilot/usage-pilot-laptop.json', JSON.stringify(newer))
  drive.files.set('/drive/usage-pilot/notes.json', '{"mine":true}')
  drive.files.set('/drive/usage-pilot/usage-pilot-broken.json', '{not json')
  const docs = await syncOnce(drive.$, FOLDER, { docs: [] }, DESK, 'desk', usage(1, 1, 1), NOW, '1.0.0')
  expect(docs.map(d => d.id).sort()).toEqual(['desk', 'laptop'])
  expect(sum(docRows(docs.find(d => d.id === 'laptop') as DeviceDoc), 2)).toBe(5)
})

test('a forgotten device stays away until it is used again', async () => {
  const drive = disk()
  const gist: GistState = { docs: [] }
  await syncOnce(drive.$, FOLDER, gist, LAPTOP, 'laptop', usage(2, 2, 1), NOW, '1.0.0')
  const docs = await syncOnce(drive.$, FOLDER, gist, DESK, 'desk', usage(1, 4, 3), NOW, '1.0.0')
  const laptop = docs.find(d => d.id === 'laptop') as DeviceDoc
  drive.files.set('/drive/usage-pilot/usage-pilot-laptop.json', JSON.stringify(tombstone(laptop, NOW)))

  const after = await syncOnce(drive.$, FOLDER, gist, DESK, 'desk', usage(1, 4, 3), NOW, '1.0.0')
  expect(devicesOf(after, DESK, 'desk', usage(1, 4, 3), NOW).map(d => d.info.name)).toEqual(['Desk'])
  // The laptop is opened again: it publishes afresh.
  const back = await syncOnce(drive.$, FOLDER, gist, LAPTOP, 'laptop', usage(2, 2, 1), NOW + HOUR, '1.0.0')
  expect(back.find(d => d.id === 'laptop')?.gone).toBe(undefined)
  expect(devicesOf(back, LAPTOP, 'laptop', usage(2, 2, 1), NOW).length).toBe(2)
})

const CLOUD: DeviceInfo = { id: 'cloud', name: 'Cloud sessions', kind: 'cloud', os: 'Cloud' }
const rowsOf = (...parts: Rows[]): Rows => ({ models: ['claude-opus-5-5'], rows: parts.flatMap(part => part.rows) })
const EMPTY: Rows = { models: [], rows: [] }

test('cloud sessions share one device, and a quiet one is folded without losing or doubling an hour', async () => {
  // Session one ran three days ago: 3 requests in an earlier hour, 2 in the hour it last published in.
  const then = NOW - 3 * DAY
  const one = nextDoc(undefined, CLOUD, 's-one', fitPart(rowsOf(usage(75, 3, 2), usage(72, 2, 1)), then), then, '1.0.0')
  // Session two runs now. The hour that had ended is folded; the one still open then stays a part.
  const two = nextDoc(one, CLOUD, 's-two', fitPart(usage(0, 1, 1), NOW), NOW, '1.0.0')
  expect(Object.keys(two.parts).sort()).toEqual(['s-one', 's-two'])
  expect(two.parts['s-one']?.rows.map(r => r[0])).toEqual([H - 72])
  expect(two.folded?.['s-one']).toBe(H - 75)
  expect(sum(docRows(two), 2)).toBe(6)

  // Session one is resumed. It had made one more request in that open hour, and makes two now:
  // the folded hour is not added again, the open hour is taken whole, the new one is new.
  const resumed = rowsOf(usage(75, 3, 2), usage(72, 3, 2), usage(0, 2, 1))
  const three = nextDoc(two, CLOUD, 's-one', fitPart(resumed, NOW), NOW, '1.0.0')
  expect(sum(docRows(three), 2)).toBe(3 + 3 + 2 + 1)

  // A session gone for a month is over: its last hour is folded too.
  const later = nextDoc(two, CLOUD, 's-three', fitPart(usage(0, 1, 1), NOW + 31 * DAY), NOW + 31 * DAY, '1.0.0')
  expect(Object.keys(later.parts)).toEqual(['s-three'])
  expect(sum(docRows(later), 2)).toBe(7)

  // This session sees the other sessions of the shared device beside its own fresh rows.
  const list = devicesOf([two], CLOUD, 's-two', usage(0, 5, 4), NOW)
  expect(list.length).toBe(1)
  expect(sum(list[0]?.rows ?? EMPTY, 2)).toBe(3 + 2 + 5)
})

test('a cloud session writes the shared file only when it has something new', async () => {
  const drive = disk()
  const gist: GistState = { docs: [] }
  // An old session's file, with this session's earlier hours folded away already.
  const then = NOW - 3 * DAY
  const one = nextDoc(undefined, CLOUD, 's-one', fitPart(rowsOf(usage(75, 3, 2), usage(72, 2, 1)), then), then, '1.0.0')
  const two = nextDoc(one, CLOUD, 's-two', fitPart(usage(0, 1, 1), NOW), NOW, '1.0.0')
  drive.files.set('/drive/usage-pilot/usage-pilot-cloud.json', JSON.stringify(two))

  // A new session with no usage yet leaves the file alone.
  await syncOnce(drive.$, FOLDER, gist, CLOUD, 's-new', EMPTY, NOW, '1.0.0')
  expect(drive.writes.length).toBe(0)

  // Session one, back with one new hour, writes once, and then not again while nothing changes.
  const resumed = rowsOf(usage(75, 3, 2), usage(72, 2, 1), usage(0, 2, 1))
  for (let i = 0; i < 4; i++) await syncOnce(drive.$, FOLDER, gist, CLOUD, 's-one', resumed, NOW + i * 60_000, '1.0.0')
  expect(drive.writes.length).toBe(1)
  const after = JSON.parse(drive.files.get('/drive/usage-pilot/usage-pilot-cloud.json') ?? '{}') as DeviceDoc
  expect(sum(docRows(after), 2)).toBe(3 + 2 + 2 + 1)
})

test('a shared file that cannot be read is left alone; a device replaces its own', async () => {
  const drive = disk()
  drive.files.set('/drive/usage-pilot/usage-pilot-cloud.json', '{"v":1,"id":"cloud","parts":{"s-one":{"at":1,"models":[],"ro')
  let message = ''
  await syncOnce(drive.$, FOLDER, { docs: [] }, CLOUD, 's-two', usage(0, 1, 1), NOW, '1.0.0').catch((err: Error) => (message = err.message))
  expect(message.includes('cannot be read')).toBe(true)
  expect(drive.writes.length).toBe(0)

  // A device is the only writer of its file and holds all of its history: it writes it anew.
  drive.files.set('/drive/usage-pilot/usage-pilot-desk.json', '{damaged')
  const docs = await syncOnce(drive.$, FOLDER, { docs: [] }, DESK, 'desk', usage(1, 4, 3), NOW, '1.0.0')
  expect(drive.writes).toEqual(['/drive/usage-pilot/usage-pilot-desk.json'])
  expect(sum(docRows(docs.find(d => d.id === 'desk') as DeviceDoc), 2)).toBe(4)
})

test('the folded rows of a shared file stay within what one file may hold', async () => {
  // A year of sessions, each folded: far more hours than a file should carry.
  const rows: number[][] = []
  for (let h = 1; h <= 360 * 24; h++) for (let m = 0; m < 3; m++) rows.push([H - h, m, 12, 123_456, 234_567, 9_876_543, 0, 45_678, 1_234_567])
  const crowded: DeviceDoc = { v: 1, ...CLOUD, app: '1.0.0', at: NOW, parts: {}, base: { models: ['a', 'b', 'c'], rows } }
  expect(JSON.stringify(crowded).length > 1_000_000).toBe(true)
  const next = nextDoc(crowded, CLOUD, 's-new', fitPart(usage(0, 1, 1), NOW), NOW, '1.0.0')
  expect(JSON.stringify(next).length < 750_000).toBe(true)
  // The newest hours are the ones kept.
  expect(Math.max(...(next.base?.rows ?? []).map(r => r[0] ?? 0))).toBe(H - 1)
})

test('a GitHub token is enough: the gist is made once and found again', async () => {
  const hub = github()
  const target: Target = { kind: 'gist', token: 'good' }
  const desk: GistState = { docs: [] }
  expect((await syncOnce(hub.$, target, desk, DESK, 'desk', usage(1, 4, 3), NOW, '1.0.0')).length).toBe(1)
  expect(hub.gists.length).toBe(1)
  expect(Object.keys(hub.gists[0]?.files ?? {}).sort()).toEqual(['usage-pilot-desk.json', 'usage-pilot-sync.md'])

  // The laptop holds the same token and nothing else: it finds the gist, and the desk in it.
  const laptop: GistState = { docs: [] }
  const docs = await syncOnce(hub.$, target, laptop, LAPTOP, 'laptop', usage(2, 2, 1), NOW, '1.0.0')
  expect(hub.gists.length).toBe(1)
  expect(docs.map(d => d.name).sort()).toEqual(['Desk', 'Laptop'])

  // Nothing changed: the laptop's next read is answered "not modified" and it writes nothing.
  hub.log.length = 0
  await syncOnce(hub.$, target, laptop, LAPTOP, 'laptop', usage(2, 2, 1), NOW + 60_000, '1.0.0')
  const again = await syncOnce(hub.$, target, laptop, LAPTOP, 'laptop', usage(2, 2, 1), NOW + 120_000, '1.0.0')
  expect(hub.log).toEqual(['GET /gists/g1', 'GET /gists/g1'])
  expect(again.length).toBe(2)

  // A token GitHub refuses is told apart from a network that is down.
  let message = ''
  await syncOnce(hub.$, { kind: 'gist', token: 'bad' }, { docs: [] }, DESK, 'desk', usage(1, 1, 1), NOW, '1.0.0').catch(
    (err: Error) => (message = err.message),
  )
  expect(message.includes('401')).toBe(true)
})

test('a device keeps its id and its given name', async () => {
  const machine = (env: Record<string, string>) => {
    const store = new Map<string, unknown>()

    return {
      env: { get: async (name: string) => env[name] },
      fs: {
        read: async (path: string) => {
          if (path !== '/etc/machine-id' || !env.MACHINE_ID) throw new Error('fs.read failed: ENOENT')

          return `${env.MACHINE_ID}\n`
        },
      },
      session: { info: async () => ({ platform: env.PLATFORM ?? (env.CLAUDE_CODE_REMOTE ? 'linux' : 'windows') }) },
      store: { get: async (key: string) => store.get(key), set: async (key: string, value: unknown) => void store.set(key, value) },
    } as never
  }
  const desk = machine({ COMPUTERNAME: 'DESK-7', USERPROFILE: 'C:\\Users\\me' })
  const first = await identify(desk, '')
  expect(first.me.name).toBe('DESK-7')
  expect(first.me.os).toBe('Windows')
  expect(first.writer).toBe(first.me.id)
  // The same machine after a reinstall (an empty store) is the same device.
  expect((await identify(machine({ COMPUTERNAME: 'DESK-7', USERPROFILE: 'C:\\Users\\me' }), '')).me.id).toBe(first.me.id)
  expect((await identify(machine({ COMPUTERNAME: 'DESK-8', USERPROFILE: 'C:\\Users\\me' }), '')).me.id === first.me.id).toBe(false)

  // The setting names it; /devices name wins until the setting changes.
  expect((await identify(desk, 'Office')).me.name).toBe('Office')
  await rename(desk, 'Tower', 'Office')
  expect((await identify(desk, 'Office')).me.name).toBe('Tower')
  expect((await identify(desk, 'Studio')).me.name).toBe('Studio')

  // Two Linux machines of one name and one user are told apart by their machine ids.
  const linux = (id: string) => machine({ PLATFORM: 'linux', HOSTNAME: 'ubuntu', HOME: '/home/me', MACHINE_ID: id })
  const box = await identify(linux('1f0c'), '')
  expect((await identify(linux('1f0c'), '')).me.id).toBe(box.me.id)
  expect((await identify(linux('9a7e'), '')).me.id === box.me.id).toBe(false)

  // A long name is cut to 40 characters and reads the same when it comes back from a file.
  const long = await identify(desk, 'The computer in the room under the stairs at home')
  expect(long.me.name).toBe('The computer in the room under the stair')

  // A cloud session's machine lasts one session: all of them are one device. Its part of
  // the shared file is named after the session, so the session keeps it on a new machine.
  const session = { CLAUDE_CODE_REMOTE: 'true', HOME: '/root', CLAUDE_CODE_REMOTE_SESSION_ID: 'cse_01' }
  const cloud = await identify(machine(session), '')
  expect([cloud.me.id, cloud.me.kind, cloud.me.name]).toEqual(['cloud', 'cloud', 'Cloud sessions'])
  expect(cloud.writer.startsWith('s-')).toBe(true)
  expect((await identify(machine(session), '')).writer).toBe(cloud.writer)
  expect((await identify(machine({ ...session, CLAUDE_CODE_REMOTE_SESSION_ID: 'cse_02' }), '')).writer === cloud.writer).toBe(false)
})

test('exports usage per day, device and model as CSV', async () => {
  const csv = exportCsv([
    { info: { ...DESK, name: 'Desk, upstairs' }, seen: NOW, rows: usage(1, 4, 3) },
    { info: LAPTOP, seen: NOW, rows: usage(1, 2, 1.5) },
  ])
  const lines = csv.trim().split('\n')
  expect(lines[0]).toBe(
    'date,device,device_id,model,requests,input_tokens,output_tokens,cache_read_tokens,cache_write_5m_tokens,cache_write_1h_tokens,cost_usd',
  )
  expect(lines.length).toBe(3)
  expect(lines.some(line => line.includes('"Desk, upstairs",desk,claude-opus-5-5,4,100,200,10000,0,0,3.0000'))).toBe(true)
  expect(lines.some(line => line.includes(',Laptop,laptop,claude-opus-5-5,2,100,200,10000,0,0,1.5000'))).toBe(true)

  // Two devices of one name stay two rows.
  const twins = exportCsv([
    { info: { ...DESK, id: 'mac-1', name: 'Mac' }, seen: NOW, rows: usage(1, 4, 3) },
    { info: { ...DESK, id: 'mac-2', name: 'Mac' }, seen: NOW, rows: usage(1, 2, 1.5) },
  ])
  expect(twins.trim().split('\n').length).toBe(3)
})

test('a device file stays small enough for a gist', async () => {
  // Two years of busy hours: far more than one file should carry.
  const rows: number[][] = []
  for (let h = 0; h < 2 * 365 * 24; h++) rows.push([H - h, 0, 12, 123_456, 234_567, 9_876_543, 0, 45_678, 1_234_567])
  const part = fitPart({ models: ['claude-opus-5-5'], rows }, NOW)
  expect(JSON.stringify(part.rows).length <= 300_000).toBe(true)
  // The newest hours are the ones kept.
  expect(part.rows[0]?.[0]).toBe(H)
  expect(part.rows.length > 14 * 24).toBe(true)
})

test('a device file from outside is read as usage and nothing else', async () => {
  const drive = disk()
  drive.files.set(
    '/drive/usage-pilot/usage-pilot-odd.json',
    JSON.stringify({
      v: 1,
      id: 'odd',
      name: 'Evil | [link](https://example.com) `code`\n**bold**',
      kind: 'device',
      os: 'Linux',
      at: NOW,
      parts: {
        odd: { at: NOW, models: ['claude-opus-5-5'], rows: [[H, 0, 1, 0, 100, 0, 0, 0, 1_000_000], ['x'], [H, 0, 'NaN'], null] },
        junk: 'not a part',
      },
      folded: { a: 'x', b: H },
    }),
  )
  const docs = await syncOnce(drive.$, FOLDER, { docs: [] }, DESK, 'desk', usage(1, 1, 1), NOW, '1.0.0')
  const odd = docs.find(d => d.id === 'odd') as DeviceDoc
  expect(odd.name).toBe('Evil link https://example.com code bold')
  expect(Object.keys(odd.parts)).toEqual(['odd'])
  expect(odd.parts.odd?.rows.length).toBe(1)
  expect(odd.folded).toEqual({ b: H })
  expect(summarizeDevices(devicesOf(docs, DESK, 'desk', usage(1, 1, 1), NOW), 'desk', NOW, WINDOWS).all.today.usd).toBe(2)
})

test('Cowork is a device of its own on each computer, whatever its machine calls itself', async () => {
  const machine = (env: Record<string, string>, store = new Map<string, unknown>()) =>
    ({
      env: { get: async (name: string) => env[name] },
      fs: { read: async () => 'the-same-id-in-every-image\n' },
      session: { info: async () => ({ platform: 'linux' }) },
      store: { get: async (key: string) => store.get(key), set: async (key: string, value: unknown) => void store.set(key, value) },
    }) as never
  // Every Cowork machine has the same name, home and machine id: none of them tells two computers apart.
  const vm = { CLAUDE_CODE_ENTRYPOINT: 'local-agent', HOSTNAME: 'claude', HOME: '/sessions/abc' }
  const desk = { ...vm, CLAUDE_CODE_WORKSPACE_HOST_PATHS: '["C:\\\\Users\\\\Ann\\\\Documents\\\\Work"]' }
  const mac = { ...vm, CLAUDE_CODE_WORKSPACE_HOST_PATHS: '/Users/ann/Projects/site' }

  const kept = new Map<string, unknown>()
  const first = await identify(machine(desk, kept), '')
  expect([first.me.kind, first.me.os, first.me.name]).toEqual(['cowork', 'Cowork', 'Cowork'])
  expect(first.me.id.startsWith('cowork-')).toBe(true)
  // Its part is named after the plugin's store: the same store, the same part, in any task and any folder.
  expect(first.writer.startsWith('w-')).toBe(true)
  const other = { ...vm, HOME: '/sessions/xyz', CLAUDE_CODE_WORKSPACE_HOST_PATHS: 'C:/Users/Ann/Desktop' }
  const again = await identify(machine(other, kept), '')
  expect([again.me.id, again.writer]).toEqual([first.me.id, first.writer])
  // A store that did not last starts a new part of the same device, so nothing is counted twice.
  const fresh = await identify(machine(desk), '')
  expect(fresh.me.id).toBe(first.me.id)
  expect(fresh.writer === first.writer).toBe(false)

  // Another computer's Cowork is another device; with no folder to go by, all share one.
  expect((await identify(machine(mac), '')).me.id === first.me.id).toBe(false)
  expect((await identify(machine(vm), '')).me.id).toBe('cowork')
  expect((await identify(machine({ CLAUDE_CODE_USE_COWORK_PLUGINS: '1', HOSTNAME: 'claude' }), '')).me.kind).toBe('cowork')
  // A name still can be given.
  expect((await identify(machine(desk), 'Cowork at home')).me.name).toBe('Cowork at home')

  expect(hostHome('C:\\Users\\Ann\\Documents')).toBe('c:/users/ann')
  expect(hostHome('["/home/ann/work","/tmp/x"]')).toBe('/home/ann')
  expect(hostHome('/mnt/data')).toBe('')
})

test('Cowork tasks share one file, a part each, and a file from Cowork is read as one', async () => {
  const { files, $ } = disk()
  const COWORK: DeviceInfo = { id: 'cowork-1a2b', name: 'Cowork', kind: 'cowork', os: 'Cowork' }
  await syncOnce($, FOLDER, { docs: [] }, COWORK, 'w-one', usage(3, 2, 2), NOW, '1.1.0')
  const docs = await syncOnce($, FOLDER, { docs: [] }, COWORK, 'w-two', usage(1, 1, 1), NOW, '1.1.0')
  expect(docs.length).toBe(1)
  const doc = JSON.parse(files.get('/drive/usage-pilot/usage-pilot-cowork-1a2b.json') ?? '{}') as DeviceDoc
  expect([doc.kind, Object.keys(doc.parts).sort()]).toEqual(['cowork', ['w-one', 'w-two']])
  expect(sum(docRows(docs[0] as DeviceDoc), 2)).toBe(3)
  // A task with nothing to add leaves the shared file alone.
  const before = files.get('/drive/usage-pilot/usage-pilot-cowork-1a2b.json')
  await syncOnce($, FOLDER, { docs: [] }, COWORK, 'w-three', EMPTY, NOW + HOUR, '1.1.0')
  expect(files.get('/drive/usage-pilot/usage-pilot-cowork-1a2b.json')).toBe(before)
})

test('two devices that each made a gist at the same moment settle on the older one', async () => {
  const hub = github()
  const target: Target = { kind: 'gist', token: 'good' }
  // The laptop listed the gists before the desk's showed up, and made its own.
  const laptop: GistState = { docs: [] }
  await syncOnce(hub.$, target, laptop, LAPTOP, 'laptop', usage(2, 2, 1), NOW, '1.1.0')
  expect(laptop.id).toBe('g1')
  const desk = nextDoc(undefined, DESK, 'desk', fitPart(usage(1, 4, 3), NOW), NOW, '1.1.0')
  hub.gists.push({
    id: 'g0',
    created_at: '2026-11-09',
    files: { 'usage-pilot-sync.md': { content: 'note' }, 'usage-pilot-desk.json': { content: JSON.stringify(desk) } },
  })

  // At its next sync the laptop finds the older gist, moves there and meets the desk.
  const docs = await syncOnce(hub.$, target, laptop, LAPTOP, 'laptop', usage(2, 2, 1), NOW + 60_000, '1.1.0')
  expect(laptop.id).toBe('g0')
  expect(docs.map(d => d.name).sort()).toEqual(['Desk', 'Laptop'])
  const files = hub.gists.find(g => g.id === 'g0')?.files ?? {}
  expect(Object.keys(files).sort()).toEqual(['usage-pilot-desk.json', 'usage-pilot-laptop.json', 'usage-pilot-sync.md'])

  // A device that found the gist, and made none, does not look again.
  hub.log.length = 0
  const phone: GistState = { docs: [] }
  await syncOnce(hub.$, target, phone, { ...DESK, id: 'phone', name: 'Phone' }, 'phone', usage(1, 1, 1), NOW, '1.1.0')
  await syncOnce(hub.$, target, phone, { ...DESK, id: 'phone', name: 'Phone' }, 'phone', usage(1, 1, 1), NOW + 60_000, '1.1.0')
  expect(hub.log.filter(line => line === 'GET /gists').length).toBe(1)
})

// ---------------------------------------------------------------- encryption, versions, optional parts (round 7)

/** A disk that gives each file a version, as the real one does, and can let another session write in between. */
function versionedDisk() {
  const files = new Map<string, string>()
  const versions = new Map<string, number>()
  const writes: string[] = []
  let between: (() => void) | undefined
  const fs = {
    list: async (dir: string) =>
      [...files.keys()]
        .filter(path => path.startsWith(`${dir}/`))
        .map(path => ({ name: path.slice(dir.length + 1), kind: 'file' as const, size: (files.get(path) ?? '').length, mtimeMs: 0, isLink: false })),
    read: async (path: string) => {
      const text = files.get(path)
      if (text === undefined) throw new Error('fs.read failed: ENOENT')

      return text
    },
    stat: async (path: string) => {
      if (!files.has(path)) throw new Error('fs.stat failed: ENOENT')

      return { kind: 'file' as const, size: 0, mtimeMs: 0, isLink: false, version: versions.get(path) ?? 1 }
    },
    write: async (path: string, text: string, options?: { ifVersion?: number }) => {
      const other = between
      between = undefined
      other?.()
      const at = files.has(path) ? (versions.get(path) ?? 1) : 0
      if (options?.ifVersion !== undefined && options.ifVersion !== at) return { isSet: false, version: at }
      writes.push(path)
      files.set(path, text)
      versions.set(path, at + 1)

      return options?.ifVersion === undefined ? undefined : { isSet: true, version: at + 1 }
    },
    exists: async (dir: string) => [...files.keys()].some(path => path.startsWith(`${dir}/`)),
  }
  const put = (path: string, text: string) => {
    files.set(path, text)
    versions.set(path, (versions.get(path) ?? 0) + 1)
  }

  return { files, writes, put, before: (fn: () => void) => (between = fn), $: { fs } as never }
}

let nonces = 0
/** What a device with this passphrase brings to a sync: its keys, and how it seals its own file. */
function locked(passphrase: string, saltByte: number): SyncMore & { report: SyncReport } {
  const ring = keyRing(passphrase)
  const salt = toBase64(new Uint8Array(16).fill(saltByte))

  return {
    ring,
    report: emptyReport(),
    seal: async (text, id) => {
      const key = await ring.for(salt, KDF_MIN)
      if (!key) throw new Error('no key')

      return sealText(text, 'device', id, { key, salt, iter: KDF_MIN }, new Uint8Array(12).fill(++nonces))
    },
  }
}

const DESK_FILE = '/drive/usage-pilot/usage-pilot-desk.json'
const LAPTOP_DOC: DeviceDoc = { v: 1, ...LAPTOP, app: '2.0.0', at: NOW, parts: {} }

// Several keys are made here, and key derivation is slow on a slow runner: the default five seconds are not enough there.
test('with a passphrase a device file is encrypted: the same passphrase reads it, another does not, and plain files are still read (07.02)', { timeoutMs: 60_000 }, async () => {
  const drive = versionedDisk()
  const desk = locked('seven random words for the sync', 1)
  // The laptop has no passphrase yet: its file is plain, as every file was before.
  await syncOnce(drive.$, FOLDER, { docs: [] }, LAPTOP, 'laptop', usage(2, 2, 1), NOW, '2.0.0')
  const first = await syncOnce(drive.$, FOLDER, { docs: [] }, DESK, 'desk', usage(1, 4, 3), NOW, '2.0.0', desk)
  expect(first.map(d => d.id).sort()).toEqual(['desk', 'laptop'])
  expect([desk.report.sealed, desk.report.plain, desk.report.locked]).toEqual([['desk'], ['laptop'], []])
  // Nothing of the desk's usage is readable in its file: only whose it is and how the key is made.
  const stored = drive.files.get(DESK_FILE) ?? ''
  expect(Object.keys(JSON.parse(stored) as object).sort()).toEqual(['data', 'enc', 'id', 'iter', 'kdf', 'nonce', 'salt', 'v'])
  expect(stored.includes('Desk') || stored.includes('claude-') || stored.includes('parts')).toBe(false)

  // The same passphrase on another device, with a salt of its own, reads it.
  const phone = locked('seven random words for the sync', 2)
  const seen = await syncOnce(drive.$, FOLDER, { docs: [] }, { id: 'phone', name: 'Phone', kind: 'device', os: 'iOS' }, 'phone', usage(3, 1, 1), NOW, '2.0.0', phone)
  expect(seen.map(d => d.id).sort()).toEqual(['desk', 'laptop', 'phone'])
  expect(sum(docRows(seen.find(d => d.id === 'desk') ?? LAPTOP_DOC), 8)).toBe(3_000_000)
  expect(phone.report.sealed.sort()).toEqual(['desk', 'phone'])

  // The laptop, still without the passphrase, sees that two files are closed to it, and counts neither.
  const report = emptyReport()
  const open = await syncOnce(drive.$, FOLDER, { docs: [] }, LAPTOP, 'laptop', usage(2, 2, 1), NOW + 60_000, '2.0.0', { report })
  expect(open.map(d => d.id)).toEqual(['laptop'])
  expect(report.locked.sort()).toEqual(['desk', 'phone'])
  // A wrong passphrase opens nothing either, and nothing is written over.
  const wrong = locked('another passphrase entirely', 3)
  await syncOnce(drive.$, FOLDER, { docs: [] }, { id: 'tablet', name: 'Tablet', kind: 'device', os: 'iOS' }, 'tablet', usage(3, 1, 1), NOW, '2.0.0', wrong)
  expect(wrong.report.locked.sort()).toEqual(['desk', 'phone'])
  expect(drive.files.get(DESK_FILE)).toBe(stored)

  // Once the passphrase is set on the laptop its file is written anew, encrypted: the migration is that one sync.
  const joined = locked('seven random words for the sync', 4)
  await syncOnce(drive.$, FOLDER, { docs: [] }, LAPTOP, 'laptop', usage(2, 2, 1), NOW + 120_000, '2.0.0', joined)
  expect(joined.report.sealed.sort()).toEqual(['desk', 'laptop', 'phone'])
  expect(asEnvelope(drive.files.get('/drive/usage-pilot/usage-pilot-laptop.json') ?? '')?.id).toBe('laptop')
  // Unchanged and already encrypted, the next sync writes nothing.
  const writes = drive.writes.length
  await syncOnce(drive.$, FOLDER, { docs: [] }, LAPTOP, 'laptop', usage(2, 2, 1), NOW + 180_000, '2.0.0', joined)
  expect(drive.writes.length).toBe(writes)
})

test("a device never writes over its own file while it cannot read it: another passphrase, or a newer plugin's format (07.23)", { timeoutMs: 30_000 }, async () => {
  const drive = versionedDisk()
  await syncOnce(drive.$, FOLDER, { docs: [] }, DESK, 'desk', usage(1, 4, 3), NOW, '2.0.0', locked('the first passphrase, long enough', 1))
  const stored = drive.files.get(DESK_FILE)
  let said = ''
  await syncOnce(drive.$, FOLDER, { docs: [] }, DESK, 'desk', usage(1, 5, 4), NOW, '2.0.0', locked('a different passphrase now', 2)).catch((err: Error) => (said = err.message))
  expect(said.startsWith("this device's file is encrypted with another passphrase, so it is left as it is")).toBe(true)
  await syncOnce(drive.$, FOLDER, { docs: [] }, DESK, 'desk', usage(1, 5, 4), NOW, '2.0.0').catch((err: Error) => (said = err.message))
  expect(said.startsWith("this device's file is encrypted with another passphrase")).toBe(true)
  expect(drive.files.get(DESK_FILE)).toBe(stored)

  // A file in a format this version does not know: reported, and left alone, the device's own included.
  drive.put(DESK_FILE, JSON.stringify({ v: 2, id: 'desk', shape: 'of the future' }))
  drive.put('/drive/usage-pilot/usage-pilot-laptop.json', JSON.stringify({ v: 3, id: 'laptop' }))
  const report = emptyReport()
  await syncOnce(drive.$, FOLDER, { docs: [] }, DESK, 'desk', usage(1, 5, 4), NOW, '2.0.0', { report }).catch((err: Error) => (said = err.message))
  expect(said).toBe("this device's file was written by a newer version of the plugin, so it is left as it is: update the plugin here")
  expect(report.newer.sort()).toEqual(['desk', 'laptop'])
  expect(drive.files.get(DESK_FILE)).toBe(JSON.stringify({ v: 2, id: 'desk', shape: 'of the future' }))
  expect(docVersion('{"v":2}')).toBe(2)
  expect(docVersion('nope')).toBe(undefined)
})

test('two sessions of one computer write one file: the later write lands on top of the earlier, and neither part is lost (01.10, 07.03)', async () => {
  const drive = versionedDisk()
  await syncOnce(drive.$, FOLDER, { docs: [] }, CLOUD, 's-one', usage(1, 2, 2), NOW, '2.0.0')
  const SHARED = '/drive/usage-pilot/usage-pilot-cloud.json'
  // While s-two is about to write, another session writes its own part first.
  const other = nextDoc(asDoc(drive.files.get(SHARED) ?? ''), CLOUD, 's-three', { at: NOW, ...usage(2, 1, 1) }, NOW, '2.0.0')
  drive.before(() => drive.put(SHARED, JSON.stringify(other)))
  const report = emptyReport()
  const docs = await syncOnce(drive.$, FOLDER, { docs: [] }, CLOUD, 's-two', usage(3, 4, 4), NOW, '2.0.0', { report })
  expect(report.retries).toBe(1)
  const shared = docs.find(d => d.id === 'cloud')
  expect(Object.keys(shared?.parts ?? {}).sort()).toEqual(['s-one', 's-three', 's-two'])
  expect(Object.keys(asDoc(drive.files.get(SHARED) ?? '')?.parts ?? {}).sort()).toEqual(['s-one', 's-three', 's-two'])
  // A new file is made only while there is none: two sessions that both start one do not lose either.
  const fresh = versionedDisk()
  fresh.before(() => fresh.put(SHARED, JSON.stringify(nextDoc(undefined, CLOUD, 's-a', { at: NOW, ...usage(1, 1, 1) }, NOW, '2.0.0'))))
  const both = await syncOnce(fresh.$, FOLDER, { docs: [] }, CLOUD, 's-b', usage(2, 2, 2), NOW, '2.0.0')
  expect(Object.keys(both.find(d => d.id === 'cloud')?.parts ?? {}).sort()).toEqual(['s-a', 's-b'])
})

test('the optional parts of a device file are kept only in their own shape, and a change of them is published (07.24)', async () => {
  expect(asExtra(undefined)).toBe(undefined)
  expect(asExtra({ acct: 'NOT A HASH', warm: { day: 'today', usd: 1 }, projects: 'x', err: '' })).toBe(undefined)
  expect(
    asExtra({
      acct: 'ab12cd34',
      provider: 'OpenAI <script>',
      warm: { day: '2026-11-18', usd: 0.5 },
      projects: { 'Shop\n<b>': { usd: 3, req: 2, path: '/secret' }, bad: null },
      settings: { at: 5, values: { keepWarm: true, dailyBudgetUsd: 20, 'not a key': 1, nested: { a: 1 }, long: 'x'.repeat(300) } },
      learning: { gaps: [60_000, -1, 'x', 1e12] },
      err: 'GitHub answered 500 <at> /home/me',
      prompt: 'never kept',
    }),
  ).toEqual({
    acct: 'ab12cd34',
    provider: 'openai script',
    warm: { day: '2026-11-18', usd: 0.5 },
    projects: { 'Shop b': { usd: 3, req: 2 } },
    settings: { at: 5, values: { keepWarm: true, dailyBudgetUsd: 20 } },
    learning: { gaps: [60_000] },
    // The path itself stays on the computer it names.
    err: 'GitHub answered 500 at',
  })
  const drive = versionedDisk()
  const rows = usage(1, 4, 3)
  await syncOnce(drive.$, FOLDER, { docs: [] }, DESK, 'desk', rows, NOW, '2.0.0', { extra: { acct: 'ab12cd34' } })
  await syncOnce(drive.$, FOLDER, { docs: [] }, DESK, 'desk', rows, NOW, '2.0.0', { extra: { acct: 'ab12cd34' } })
  expect(drive.writes.length).toBe(1)
  const docs = await syncOnce(drive.$, FOLDER, { docs: [] }, DESK, 'desk', rows, NOW, '2.0.0', { extra: { acct: 'ab12cd34', warm: { day: '2026-11-18', usd: 0.2 } } })
  expect(drive.writes.length).toBe(2)
  expect(docs[0]?.extra).toEqual({ acct: 'ab12cd34', warm: { day: '2026-11-18', usd: 0.2 } })
  expect(asDoc(drive.files.get(DESK_FILE) ?? '')?.extra?.warm?.usd).toBe(0.2)
})

test('where GitHub says how long to wait, the failure carries that wait, capped at six hours (09.19)', async () => {
  expect(retryAfterMs({ 'retry-after': '120' })).toBe(120_000)
  expect(retryAfterMs({ 'retry-after': '999999' })).toBe(6 * 3_600_000)
  expect([retryAfterMs({}), retryAfterMs(undefined), retryAfterMs({ 'retry-after': 'soon' }), retryAfterMs({ 'retry-after': '-5' })]).toEqual([0, 0, 0, 0])
  const busy = { http: { fetch: async () => ({ status: 429, ok: false, headers: { 'retry-after': '90' }, text: '{}' }) } } as never
  let caught: unknown
  await syncOnce(busy, { kind: 'gist', token: 't' }, { docs: [] }, DESK, 'desk', usage(1, 1, 1), NOW, '2.0.0').catch((err: unknown) => (caught = err))
  expect(caught instanceof RetryLater).toBe(true)
  expect((caught as RetryLater).waitMs).toBe(90_000)
  expect((caught as RetryLater).message.endsWith('; it asks to wait 2 min')).toBe(true)
})
