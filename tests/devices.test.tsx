import { expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import type { DeviceDoc } from '../types'
import { hash } from '../hooks/fmt'
import { fitPart, nextDoc } from '../hooks/sync'

const NOW = Date.parse('2026-11-18T12:00:00Z')
const syncTime = new Date(NOW)
const SYNC_TIME = [syncTime.getHours(), syncTime.getMinutes()].map(value => String(value).padStart(2, '0')).join(':')
const HOUR = 3_600_000
const H = Math.floor(NOW / HOUR)
const HOME = '/home/me'
const TRANSCRIPT = `${HOME}/.claude/projects/-work-app/s1.jsonl`
const DRIVE = `${HOME}/Drive/usage-pilot`

const reply = (id: string, t: number, out: number) =>
  JSON.stringify({
    type: 'assistant',
    timestamp: new Date(t).toISOString(),
    requestId: `req_${id}`,
    sessionId: 's1',
    cwd: '/work/app',
    message: {
      id: `msg_${id}`,
      model: 'claude-opus-5-5',
      // $4 in, $20 out, $0.20 read per MTok: 250k out is $5.00.
      usage: { input_tokens: 0, output_tokens: out, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    },
  })

/** What the laptop published an hour ago: $2 today. */
const LAPTOP: DeviceDoc = nextDoc(
  undefined,
  { id: 'laptop', name: 'Laptop', kind: 'device', os: 'macOS' },
  'laptop',
  fitPart({ models: ['claude-opus-5-5'], rows: [[H - 1, 0, 3, 0, 100_000, 0, 0, 0, 2_000_000]] }, NOW),
  NOW - HOUR,
  '1.0.0',
)

const pane = {
  plugin: 'usage-pro',
  component: 'Pane',
  requestId: 'usage-pro-stats',
  props: {
    title: 'Token stats',
    isFocused: false,
    bodyColumns: 120,
    placement: 'dock',
    scroll: { offset: 0, bodyRows: 60 },
    view: {},
  },
} as const

const BAND = {
  plugin: 'usage-pro',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 3, bodyColumns: 140, scroll: { offset: 0, bodyRows: 3 }, view: {} },
} as const

const COMMAND = { origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 120 } } as const

/** The machine beneath the plugin: a disk in memory, a clock the test moves, and a quiet session. */
function world(
  on: On,
  files: Map<string, string>,
  env: Record<string, string> = {},
  // A store the test can write to as another session would; and whether the app places panes.
  options: { surface?: 'terminal' | 'desktop'; store?: Map<string, unknown>; isPlaced?: boolean; refuse?: readonly string[]; usage?: () => { tokens: number; weekly: number; resetsAt: number }; manifest?: string; missWrites?: (path: string) => boolean } = {},
) {
  const clock = mock.clock(on, { now: NOW })
  const kept = options.store
  if (kept) {
    // A store with versions, as the real one has. The test writes to the Map as another
    // session would: a value that is not the one last written here stands at a new version.
    const versions = new Map<string, { version: number; text: string }>()
    const versionOf = (key: string): number => {
      const text = JSON.stringify(kept.get(key) ?? null)
      const was = versions.get(key)
      if (was && was.text === text) return was.version
      const version = kept.has(key) ? (was?.version ?? 0) + 1 : 0
      versions.set(key, { version, text })

      return version
    }
    on('store.get', (_, e) => (e.isVersioned ? { value: kept.get(e.key), version: versionOf(e.key) } : { value: kept.get(e.key) }))
    on('store.set', (_, e) => {
      const at = versionOf(e.key)
      if (e.ifVersion !== undefined && e.ifVersion !== at) return { value: { isSet: false, version: at } }
      kept.set(e.key, JSON.parse(JSON.stringify(e.value)))
      versions.set(e.key, { version: at + 1, text: JSON.stringify(kept.get(e.key) ?? null) })

      return { value: e.ifVersion === undefined ? undefined : { isSet: true, version: at + 1 } }
    })
    on('store.delete', (_, e) => {
      kept.delete(e.key)
      versions.delete(e.key)

      return { value: undefined }
    })
    on('store.keys', () => ({ value: [...kept.keys()] }))
  } else {
    mock.store(on)
  }
  mock.env(on, { HOME, USERPROFILE: HOME, CLAUDE_CONFIG_DIR: `${HOME}/.claude`, HOSTNAME: 'desk', ...env })
  const toasts: string[] = []
  // The engine resolves file arguments with the host OS, but this fake disk uses POSIX keys.
  const fixturePath = (path: string) => path.replace(/\\/g, '/').replace(/^[A-Za-z]:(?=\/)/, '')
  const bytes = (path: string) => new TextEncoder().encode(files.get(path) ?? '')
  on('fs.list', (_, e) => {
    const folder = fixturePath(e.path)
    const names = new Map<string, 'file' | 'dir'>()
    for (const path of files.keys()) {
      if (!path.startsWith(`${folder}/`)) continue
      const [name = '', ...deeper] = path.slice(folder.length + 1).split('/')
      names.set(name, deeper.length ? 'dir' : 'file')
    }
    if (names.size === 0) throw new Error('fs.list failed: ENOENT')

    return {
      value: [...names].map(([name, kind]) => ({
        name,
        kind,
        size: kind === 'file' ? bytes(`${folder}/${name}`).length : 0,
        mtimeMs: kind === 'file' ? NOW : 0,
        isLink: false,
      })),
    }
  })
  on('fs.read', (_, e) => {
    const file = fixturePath(e.path)
    // The plugin reads its own manifest for the names and defaults of its settings: a test may give one.
    if (options.manifest && file.endsWith('/.claude-plugin/plugin.json')) return { value: options.manifest }
    if (!files.has(file)) throw new Error('fs.read failed: ENOENT')
    const all = bytes(file)

    return { value: new TextDecoder().decode(all.slice(e.offset ?? 0, (e.offset ?? 0) + (e.length ?? all.length))) }
  })
  // A file's version, as the real disk gives one: a write that names the version it read lands only while that still holds.
  const fileVersions = new Map<string, number>()
  const versionOfFile = (path: string): number => (files.has(path) ? (fileVersions.get(path) ?? 1) : 0)
  on('fs.write', (_, e) => {
    const path = fixturePath(e.path)
    const at = versionOfFile(path)
    // A file that another writer keeps changing: every write that names a version misses, for the tests of what happens then.
    if (options.missWrites?.(path) && e.ifVersion !== undefined) return { value: { isSet: false, version: at + 1 } }
    if (e.ifVersion !== undefined && e.ifVersion !== at) return { value: { isSet: false, version: at } }
    files.set(path, e.text)
    fileVersions.set(path, at + 1)

    return { value: e.ifVersion === undefined ? undefined : { isSet: true, version: at + 1 } }
  })
  on('fs.exists', (_, e) => {
    const target = fixturePath(e.path)

    return { value: [...files.keys()].some(path => path === target || path.startsWith(`${target}/`)) }
  })
  const commands: string[] = []
  on('command.register', (_, e) => {
    // A command another plugin holds already, as Usage Pilot holds its own while it is on.
    if (options.refuse?.includes(e.name)) throw new Error(`command.register failed: /${e.name} is taken`)
    commands.push(e.name)

    return { value: { command: e.name } }
  })
  on('fs.stat', (_, e) => {
    const file = fixturePath(e.path)
    if (!files.has(file) && [...files.keys()].some(path => path.startsWith(`${file}/`))) {
      return { value: { kind: 'dir' as const, size: 0, mtimeMs: NOW, isLink: false, version: 0 } }
    }
    if (!files.has(file)) throw new Error('fs.stat failed: ENOENT')

    return { value: { kind: 'file' as const, size: bytes(file).length, mtimeMs: NOW, isLink: false, version: versionOfFile(file) } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.surface', () => ({ value: options.surface ?? ('desktop' as const) }))
  on('session.model', () => ({ value: 'claude-opus-5-5' }))
  on('session.info', () => ({ value: { transcriptPath: '', platform: 'linux' as const } }))
  on('session.usage', () => {
    const u = options.usage?.()

    return {
      value: {
        startedAt: NOW,
        context: u ? { window: 1_000_000, tokens: u.tokens, percent: Math.round(u.tokens / 10_000) } : { window: 1_000_000 },
        rateLimits: u
          ? [{ kind: 'seven_day', percentUsed: u.weekly, resetsAt: new Date(u.resetsAt).toISOString() }]
          : [{ kind: 'five_hour', percentUsed: 40, resetsAt: new Date(NOW + 2 * HOUR).toISOString() }],
      },
    }
  })
  on('ui.open', () =>
    options.isPlaced === false
      ? { value: { isPlaced: false as const, reason: 'no surface draws panes' } }
      : { value: { isPlaced: true as const } },
  )
  on('ui.toast', (_, e) => {
    toasts.push(e.text)

    return { value: undefined }
  })

  return { clock, toasts, commands }
}

test(
  'a session shows what each device used, and publishes its own',
  { options: { syncFolder: '~/Drive/usage-pilot', deviceName: 'Desk', dailyBudgetUsd: 6 } },
  async ($, on) => {
    const files = new Map([
      [TRANSCRIPT, [reply('a', NOW - HOUR, 200_000), reply('b', NOW - HOUR / 2, 50_000), ''].join('\n')],
      [`${DRIVE}/usage-pilot-laptop.json`, JSON.stringify(LAPTOP)],
    ])
    const { clock, toasts } = world(on, files)

    await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
    // The first scan runs a moment after the start, and the first sync right behind it.
    await clock.advance(3_500)
    await clock.advance(100)

    // This device's file is in the folder now, beside the laptop's, and names no project.
    const mine = [...files.keys()].filter(path => path.startsWith(DRIVE) && !path.includes('laptop'))
    expect(mine.length).toBe(1)
    const doc = JSON.parse(files.get(mine[0] ?? '') ?? '{}') as DeviceDoc
    expect(doc.name).toBe('Desk')
    expect(JSON.stringify(doc).includes('app')).toBe(true) // the "app" version field only
    expect(JSON.stringify(doc).includes('work')).toBe(false)

    const answer = await $.command.run({ ...COMMAND, command: 'devices', args: '' })
    expect('text' in answer ? answer.text : '').toBe(
      '2 devices today: Desk (this) $5.00 · Laptop $2.00 · all $7.00 (30 days $7.00).',
    )
    await clock.advance(10)

    for (const surface of ['terminal', 'desktop'] as const) {
      const ui = await $.ui.mount({ ...pane, surface })
      const table = await ui.find({ type: 'Markdown', text: /All devices/ })
      expect(table?.text?.includes('**Desk** (this device) · Linux | $5.00')).toBe(true)
      expect(table?.text?.includes('Laptop · macOS | $2.00')).toBe(true)
      expect(table?.text?.includes('**All devices** | **$7.00**')).toBe(true)
      expect((await ui.find({ text: /5-hour limit\*\* at 40%: Desk \$5\.00 \(71%\) · Laptop \$2\.00 \(29%\)/ })) !== undefined).toBe(true)
      expect((await ui.find({ text: new RegExp(`Synced ${SYNC_TIME} through the folder`) })) !== undefined).toBe(true)
      expect((await ui.find({ key: 'dev-sync' }))?.type).toBe('Button')

      // The period tabs fold both devices until told to show this one alone.
      await ui.press({ key: 'tab-days' })
      expect((await ui.find({ text: /All 2 devices together/ })) !== undefined).toBe(true)
      expect((await ui.find({ type: 'Markdown', text: /\*\*\$7\.00\*\*/ })) !== undefined).toBe(true)
      await ui.press({ key: 'scope' })
      expect((await ui.find({ text: /This device only/ })) !== undefined).toBe(true)
      expect((await ui.find({ type: 'Markdown', text: /\*\*\$5\.00\*\*/ })) !== undefined).toBe(true)
      await ui.press({ key: 'scope' })
      await ui.press({ key: 'tab-patterns' })
      expect((await ui.find({ text: /Busiest: / })) !== undefined).toBe(true)
      await ui.press({ key: 'tab-devices' })
      await ui.unmount()
    }

    // The budget counts both devices: $7 of $6.
    expect(toasts.some(text => text.startsWith('Daily budget reached: $7.00 of $6.00 today across your devices'))).toBe(true)

    // Renaming publishes the new name; the laptop is forgotten by its name.
    const renamed = await $.command.run({ ...COMMAND, command: 'devices', args: 'name Tower' })
    expect('text' in renamed ? renamed.text : '').toBe('This device is now "Tower".')
    expect((JSON.parse(files.get(mine[0] ?? '') ?? '{}') as DeviceDoc).name).toBe('Tower')
    const forgot = await $.command.run({ ...COMMAND, command: 'devices', args: 'forget laptop' })
    expect('text' in forgot ? forgot.text : '').toBe('Forgot "Laptop". A device that is still in use comes back at its next sync.')
    expect((JSON.parse(files.get(`${DRIVE}/usage-pilot-laptop.json`) ?? '{}') as DeviceDoc).gone).toBe(true)

    // The export lists what is left, per day, device and model.
    const exported = await $.command.run({ ...COMMAND, command: 'tokens', args: 'export' })
    expect('text' in exported ? exported.text : '').toMatch(/^Exported 1 rows \(per day, device and model\) to \/home\/me\/\.claude\/usage-pro\/usage-/)
    const csv = [...files.entries()].find(([path]) => path.endsWith('.csv'))?.[1] ?? ''
    expect(/,Tower,[0-9a-f]{12},claude-opus-5-5,2,0,250000,0,0,0,5\.0000\n/.test(csv)).toBe(true)
  },
)

test('with no sync set up the devices tab shows this device and how to add the rest', async ($, on) => {
  const files = new Map([[TRANSCRIPT, [reply('a', NOW - HOUR, 200_000), ''].join('\n')]])
  const { clock } = world(on, files)

  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  // Nothing is written anywhere but the plugin's own store.
  expect([...files.keys()]).toEqual([TRANSCRIPT])

  const answer = await $.command.run({ ...COMMAND, command: 'devices', args: '' })
  expect(('text' in answer ? (answer.text ?? '') : '').startsWith('Device sync is off')).toBe(true)
  await clock.advance(10)
  const ui = await $.ui.mount({ ...pane, surface: 'desktop' })
  expect((await ui.find({ text: /Device sync is off: only this device is shown/ })) !== undefined).toBe(true)
  expect((await ui.find({ type: 'Markdown', text: /desk\*\* \(this device\) · Linux \| \$4\.00/ })) !== undefined).toBe(true)
  expect((await ui.find({ type: 'Markdown', text: /Sync folder/ })) !== undefined).toBe(true)
  expect(await ui.find({ key: 'dev-sync' })).toBe(undefined)
  await ui.unmount()
})

test('a sync folder that is no full path is refused, not made inside the project', { options: { syncFolder: 'Drive/usage-pilot' } }, async ($, on) => {
  const files = new Map([[TRANSCRIPT, [reply('a', NOW - HOUR, 200_000), ''].join('\n')]])
  const { clock } = world(on, files)

  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  expect([...files.keys()]).toEqual([TRANSCRIPT])
  const answer = await $.command.run({ ...COMMAND, command: 'devices', args: '' })
  expect('text' in answer ? answer.text : '').toBe(
    'Device sync failed: the sync folder "Drive/usage-pilot" must be a full path, or start with ~.',
  )
})

test('the usage bar adds what all devices used today', { options: { syncFolder: '~/Drive/usage-pilot' } }, async ($, on) => {
  const files = new Map([
    [TRANSCRIPT, [reply('a', NOW - HOUR, 200_000), ''].join('\n')],
    [`${DRIVE}/usage-pilot-laptop.json`, JSON.stringify(LAPTOP)],
  ])
  const { clock } = world(on, files)
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  await clock.advance(100)

  const band = {
    plugin: 'usage-pro',
    component: 'AbovePrompt',
    props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 3, bodyColumns: 140, scroll: { offset: 0, bodyRows: 3 }, view: {} },
  } as const
  for (const surface of ['terminal', 'desktop', 'vscode', 'mobile'] as const) {
    const ui = await $.ui.mount({ ...band, surface })
    expect((await ui.find({ type: 'Text', text: /today/ }))?.text).toBe('· today $4.00')
    expect((await ui.find({ type: 'Text', text: /devices/ }))?.text).toBe('· 2 devices $6.00')
    await ui.unmount()
  }
})

test('while Usage Pilot is still on, its bar is the only one drawn, and the person is told why', async ($, on) => {
  const files = new Map([[TRANSCRIPT, [reply('a', NOW - HOUR, 200_000), ''].join('\n')]])
  const { clock, toasts } = world(on, files, {}, { refuse: ['tokens', 'devices', 'cache'] })
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  await clock.advance(100)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /ctx/ })).toBe(undefined)
  await ui.unmount()
  expect(toasts.some(t => /Usage Pilot/.test(t) && /not drawn twice/.test(t))).toBe(true)
})

test('with Usage Pilot off the bar is drawn as before', async ($, on) => {
  const files = new Map([[TRANSCRIPT, [reply('a', NOW - HOUR, 200_000), ''].join('\n')]])
  const { clock } = world(on, files)
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  await clock.advance(100)

  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /ctx/ }))?.text).toBe('ctx')
  await ui.unmount()
})

test('a live request is priced by the lifetime of its cache write, and logged where there are no transcripts', { options: { resourceProfile: 'efficient' } }, async ($, on) => {
  // As in Cowork: no transcripts on disk, so the history is the plugin's own log.
  const { clock } = world(on, new Map())
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.step', async function* (_, e) {
    return {
      turnId: e.turnId,
      index: e.index,
      answer: 'ok',
      toolUses: [],
      stopReason: 'end_turn' as const,
      usage: {
        model: 'claude-opus-5-5',
        input_tokens: 1_000,
        output_tokens: 2_000,
        cache_read_input_tokens: 100_000,
        cache_creation_input_tokens: 10_000,
        // The whole write is for one hour: $8 per MTok, not the $5 of a five-minute one.
        ephemeral_1h_input_tokens: 10_000,
        ephemeral_5m_input_tokens: 0,
      },
    }
  })
  on('turn.complete', (_, e) => ({ text: e.answer }))

  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  await $.turn.start({ text: 'hi', turnId: 't1' })
  const step = $.turn.step({ turnId: 't1', index: 0, model: 'claude-opus-5-5', messageCount: 1 })
  for await (const _ of step) void _
  await step.result
  await $.turn.complete({ answer: 'ok', durationMs: 64_000, isAborted: false, turnId: 't1', reason: 'answer' })
  // The scan that follows a turn.
  await clock.advance(21_000)

  const ui = await $.ui.mount({ ...pane, surface: 'desktop' })
  // 1k in ($4) + 2k out ($20) + 100k read ($0.20) + 10k written for 1h ($8) per MTok = $0.144.
  expect((await ui.find({ type: 'Text', text: /^Session / }))?.text).toBe(
    'Session $0.14 · 1 requests · in 1.0k · out 2.0k · cache read 100k · cache write 10k',
  )
  expect((await ui.find({ type: 'Text', text: /^Last turn/ }))?.text).toBe('Last turn: $0.14 · 1 requests · 1m 04s · out 2.0k')
  expect((await ui.find({ type: 'Text', text: /^Today \$/ }))?.text?.startsWith('Today $0.14 · this week $0.14')).toBe(true)
  expect((await ui.find({ text: /history is this plugin's own log/ })) !== undefined).toBe(true)
  // The cache clock runs from that request, at the lifetime it wrote with.
  expect((await ui.find({ text: /Prompt cache .* of 1h left/ })) !== undefined).toBe(true)
  await ui.unmount()

  const row = await $.ui.mount({ plugin: 'usage-pro', component: 'TurnDuration', surface: 'desktop', props: { word: 'Baked', durationMs: 64_000 } })
  expect((await row.find({ type: 'Text', text: /req/ }))?.text).toBe('· ≈ $0.14 · 1 req · cache 90%')
  await row.unmount()
})

test('a cloud session publishes as soon as a turn is over, and once more when it ends', { options: { syncFolder: '~/Drive/usage-pilot', resourceProfile: 'efficient' } }, async ($, on) => {
  const files = new Map([[TRANSCRIPT, [reply('a', NOW - HOUR, 200_000), ''].join('\n')]])
  const { clock } = world(on, files, { CLAUDE_CODE_REMOTE: 'true', CLAUDE_CODE_REMOTE_SESSION_ID: 'cse_01' })
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  const shared = `${DRIVE}/usage-pilot-cloud.json`
  const requests = () => {
    const doc = JSON.parse(files.get(shared) ?? '{"parts":{}}') as DeviceDoc

    return Object.values(doc.parts).reduce((sum, part) => sum + part.rows.reduce((s, r) => s + (r[2] ?? 0), 0), 0)
  }

  // Asked to sync before anything is read, it publishes nothing rather than an empty part.
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await $.command.run({ ...COMMAND, command: 'devices', args: 'sync' })
  expect(files.has(shared)).toBe(false)

  await clock.advance(3_500)
  await clock.advance(100)
  expect(requests()).toBe(1)

  // A turn adds a reply to the transcript: a few seconds later it is in the shared file,
  // not five minutes later, when this machine may be gone.
  await $.turn.start({ text: 'hi', turnId: 't1' })
  files.set(TRANSCRIPT, files.get(TRANSCRIPT) + reply('b', NOW, 50_000) + '\n')
  await $.turn.complete({ answer: 'ok', durationMs: 5_000, isAborted: false, turnId: 't1', reason: 'answer' })
  await clock.advance(5_500)
  await clock.advance(100)
  expect(requests()).toBe(2)
  expect((JSON.parse(files.get(shared) ?? '{}') as DeviceDoc).name).toBe('Cloud sessions')

  // What is written after the last scan goes out when the session ends.
  files.set(TRANSCRIPT, files.get(TRANSCRIPT) + reply('c', NOW, 50_000) + '\n')
  await $.session.end({ reason: 'prompt_input_exit', sessionId: 's1', resume: { id: 's1' } })
  expect(requests()).toBe(3)
})

/** GitHub's gist API beneath the plugin: one account, reached with the token `github_pat_good_token_0123456789`. */
function hub(on: On) {
  const gists: { id: string; created_at: string; files: Record<string, { content: string }> }[] = []
  const answer = (status: number, body: unknown) => ({
    value: { status, ok: status >= 200 && status < 300, headers: {}, text: JSON.stringify(body) },
  })
  on('http.fetch', (_, e) => {
    const path = e.url.replace('https://api.github.com', '')
    const method = e.init?.method ?? 'GET'
    const headers = (e.init?.headers ?? {}) as Record<string, string>
    const body = typeof e.init?.body === 'string' ? e.init.body : '{}'
    if (headers.authorization !== 'Bearer github_pat_good_token_0123456789') return answer(401, {})
    if (method === 'GET' && path.startsWith('/gists?')) return answer(200, gists)
    if (method === 'POST' && path === '/gists') {
      const made = { id: `g${gists.length + 1}`, created_at: `2026-11-${10 + gists.length}`, files: (JSON.parse(body) as { files: Record<string, { content: string }> }).files }
      gists.push(made)

      return answer(201, made)
    }
    const gist = gists.find(g => path === `/gists/${g.id}`)
    if (!gist) return answer(404, {})
    if (method === 'PATCH') Object.assign(gist.files, (JSON.parse(body) as { files: Record<string, { content: string }> }).files)

    return answer(200, gist)
  })

  return gists
}

const COWORK = { CLAUDE_CODE_ENTRYPOINT: 'local-agent', HOSTNAME: 'claude', CLAUDE_CODE_WORKSPACE_HOST_PATHS: 'C:\\Users\\Ann\\Documents' }

test(
  'in Cowork the devices meet through the token in the secret setting, and no pane or command takes one (01.01)',
  { options: { syncToken: 'github_pat_good_token_0123456789' } },
  async ($, on) => {
    // As Cowork is: no transcripts, a machine of its own, panes drawn.
    const files = new Map<string, string>()
    const store = new Map<string, unknown>()
    const { clock } = world(on, files, COWORK, { store })
    const gists = hub(on)
    const tools: string[] = []
    on('tool.register', (_, e) => {
      tools.push(e.name)

      return { value: { tool: `mcp__usage-pro__${e.name}` } }
    })
    // The laptop is in the account's gist already.
    gists.push({
      id: 'g1',
      created_at: '2026-11-01',
      files: { 'usage-pilot-sync.md': { content: 'note' }, 'usage-pilot-laptop.json': { content: JSON.stringify(LAPTOP) } },
    })

    await $.session.start({ cwd: '/sessions/abc', surface: 'desktop', isInteractive: true })
    await clock.advance(3_500)
    await clock.advance(100)
    // Claude can read the numbers itself there.
    expect(tools).toEqual(['usage_report'])

    const ui = await $.ui.mount({ ...pane, surface: 'desktop' })
    await ui.press({ key: 'tab-devices' })
    expect((await ui.find({ text: new RegExp(`Synced ${SYNC_TIME} through a private GitHub gist`) })) !== undefined).toBe(true)
    expect((await ui.find({ type: 'Markdown', text: /\*\*Cowork\*\* \(this device\) · Cowork/ })) !== undefined).toBe(true)
    expect((await ui.find({ type: 'Markdown', text: /Laptop · macOS \| \$2\.00/ })) !== undefined).toBe(true)
    // The token came from the settings: there is no field for one, and nothing to unlink here.
    expect(await ui.find({ key: 'dev-link' })).toBe(undefined)
    expect(await ui.find({ key: 'dev-unlink' })).toBe(undefined)
    await ui.unmount()

    // Nothing was written to a folder, and the token is nowhere in the plugin's plain store.
    expect([...files.keys()]).toEqual([])
    expect(JSON.stringify([...store.entries()]).includes('github_pat_')).toBe(false)
  },
)

test('a token typed into a command or the pane is refused and never stored (01.01)', async ($, on) => {
  const files = new Map([[TRANSCRIPT, [reply('a', NOW - HOUR, 200_000), ''].join('\n')]])
  // An older version left a pasted token in the plain store.
  const store = new Map<string, unknown>([['sync-link', { token: 'github_pat_SENTINEL_legacy_0123456789' }]])
  const { clock, toasts } = world(on, files, {}, { store })
  const requests: string[] = []
  on('http.fetch', (_, e) => {
    requests.push(e.url)

    return { value: { status: 401, ok: false, headers: {}, text: '{}' } }
  })

  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  // The old token is gone from the store, said once, and was not used for a request.
  expect(JSON.stringify([...store.entries()]).includes('SENTINEL')).toBe(false)
  expect(toasts.filter(t => t.startsWith('A GitHub token an older version kept in plain text was removed')).length).toBe(1)
  expect(requests).toEqual([])

  const typed = await $.command.run({ ...COMMAND, command: 'devices', args: 'link github_pat_SENTINEL_typed_0123456789' })
  expect(('text' in typed ? (typed.text ?? '') : '').startsWith('A token is not taken here')).toBe(true)
  const ui = await $.ui.mount({ ...pane, surface: 'desktop' })
  await ui.press({ key: 'tab-devices' })
  // The field takes a folder; a token typed into it is refused the same way.
  expect((await ui.find({ key: 'dev-link' }))?.type).toBe('Input')
  await ui.input({ key: 'dev-link', text: 'github_pat_SENTINEL_pane_0123456789' })
  await clock.advance(10)
  expect(toasts.at(-1)?.startsWith('A token is not taken here')).toBe(true)
  await ui.input({ key: 'dev-link', text: 'hello there' })
  await clock.advance(10)
  expect(toasts.at(-1)).toBe('That is no full folder path: a folder starts with /, ~ or a drive letter.')
  await ui.unmount()
  expect(JSON.stringify([...store.entries()]).includes('SENTINEL')).toBe(false)
  expect(JSON.stringify([...files.entries()]).includes('SENTINEL')).toBe(false)
  expect(requests).toEqual([])

  // A folder is still linked from here.
  const linked = await $.command.run({ ...COMMAND, command: 'devices', args: 'link ~/Drive/usage-pilot' })
  expect(('text' in linked ? (linked.text ?? '') : '').startsWith('Linked through the folder /home/me/Drive/usage-pilot')).toBe(true)
  expect(store.get('sync-link')).toEqual({ folder: '~/Drive/usage-pilot' })
})

test('a sync folder set for the computer is not made inside Cowork: the token beside it is used', { options: { syncFolder: '~/OneDrive/usage-pilot' } }, async ($, on) => {
  const files = new Map<string, string>()
  const { clock } = world(on, files, COWORK)
  hub(on)
  on('tool.register', (_, e) => ({ value: { tool: `mcp__usage-pro__${e.name}` } }))

  await $.session.start({ cwd: '/sessions/abc', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  const off = await $.command.run({ ...COMMAND, command: 'devices', args: '' })
  expect(('text' in off ? (off.text ?? '') : '').includes('where Cowork cannot reach it')).toBe(true)
  expect([...files.keys()]).toEqual([])
})

test('where no pane is drawn, /tokens answers with the numbers, and Claude can read them in Cowork', async ($, on) => {
  const files = new Map([[TRANSCRIPT, [reply('a', NOW - HOUR, 200_000), ''].join('\n')]])
  const { clock } = world(on, files, COWORK, { isPlaced: false })
  on('tool.register', (_, e) => ({ value: { tool: `mcp__usage-pro__${e.name}` } }))

  await $.session.start({ cwd: '/sessions/abc', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  const answer = await $.command.run({ ...COMMAND, command: 'tokens', args: '' })
  const text = 'text' in answer ? (answer.text ?? '') : ''
  expect(text.includes('Limits: 5-hour limit 40%, resets in 1h 59m.')).toBe(true)
  expect(text.includes('Usage: today $4.00 · this week $4.00 · this month $4.00 · all time $4.00.')).toBe(true)
  expect(text.includes('Device sync is off')).toBe(true)

  const told = await $.tool.run({ tool: 'mcp__usage-pro__usage_report' } as never)
  expect(String((told as { result?: unknown }).result).includes('Usage: today $4.00')).toBe(true)
})

test('tasks that run side by side each add to the log, and none writes over another', { options: { resourceProfile: 'efficient' } }, async ($, on) => {
  const store = new Map<string, unknown>()
  const { clock } = world(on, new Map(), COWORK, { store })
  on('tool.register', (_, e) => ({ value: { tool: `mcp__usage-pro__${e.name}` } }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.step', async function* (_, e) {
    return {
      turnId: e.turnId,
      index: e.index,
      answer: 'ok',
      toolUses: [],
      stopReason: 'end_turn' as const,
      usage: { model: 'claude-opus-5-5', input_tokens: 0, output_tokens: 50_000, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    }
  })
  on('turn.complete', (_, e) => ({ text: e.answer }))

  await $.session.start({ cwd: '/sessions/abc', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  // Another task saved $2 to the same log after this one read it.
  store.set('ledger-v1', { models: ['claude-opus-5-5'], rows: [[H, 0, 3, 0, 100_000, 0, 0, 0, 2_000_000]] })

  await $.turn.start({ text: 'hi', turnId: 't1' })
  const step = $.turn.step({ turnId: 't1', index: 0, model: 'claude-opus-5-5', messageCount: 1 })
  for await (const _ of step) void _
  await step.result
  await $.turn.complete({ answer: 'ok', durationMs: 5_000, isAborted: false, turnId: 't1', reason: 'answer' })
  await clock.advance(6_000)

  // 50k out at $20 per MTok is $1.00, beside the other task's $2.00: both are in the log, and shown.
  const log = store.get('ledger-v1') as { rows: number[][] }
  expect(log.rows.map(r => [r[2], r[8]])).toEqual([[4, 3_000_000]])
  const ui = await $.ui.mount({ ...pane, surface: 'desktop' })
  expect((await ui.find({ type: 'Text', text: /^Today \$/ }))?.text?.startsWith('Today $3.00')).toBe(true)
  await ui.unmount()
})

test('a limit that has reset stops showing its old figure, and a compaction shrinks the context shown', { options: { resourceProfile: 'efficient' } }, async ($, on) => {
  // The engine keeps its last reading until the next request: 95% of a week that ends in ten minutes.
  const reading = { tokens: 600_000, weekly: 95, resetsAt: NOW + 10 * 60_000 }
  const { clock, toasts } = world(on, new Map(), {}, { usage: () => reading })
  const summary = [{ role: 'user', text: 'What was done so far.', toolUses: [] }] as never
  on('session.compact', () => ({ messages: summary, tokensBefore: 600_000, tokensAfter: 40_000 }))

  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  const text = async () => {
    const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
    const all = (await ui.findAll({ type: 'Text' })).map(t => t.text).join(' ')
    await ui.unmount()

    return all
  }
  expect(/ctx 60% .*7d 95%/.test(await text())).toBe(true)

  // The reset passes with no request made: the old 95% is gone, and a toast says why. The window
  // is not shown at 0% either: nothing has read the new figure yet (01.07).
  await clock.advance(11 * 60_000)
  expect(/7d new/.test(await text())).toBe(true)
  expect(/7d (0|95)%/.test(await text())).toBe(false)
  expect(toasts.filter(t => t.startsWith('Weekly limit has reset')).length).toBe(1)
  const stats = await $.ui.mount({ ...pane, surface: 'desktop' })
  expect((await stats.find({ text: /Awaiting fresh usage data.*it stood at 95% before the reset/ })) !== undefined).toBe(true)
  await stats.unmount()
  const told = await $.command.run({ ...COMMAND, command: 'tokens', args: 'export' })
  expect('text' in told).toBe(true)
  // The engine's reading is still the old one a minute later: it stays reset, with no second toast.
  await clock.advance(60_000)
  expect(/7d new/.test(await text())).toBe(true)
  expect(toasts.filter(t => t.startsWith('Weekly limit has reset')).length).toBe(1)

  // The next request brings a real reading, and a real 0% is shown as 0%.
  reading.weekly = 0
  reading.resetsAt = NOW + 7 * 24 * HOUR
  await clock.advance(15_000)
  expect(/7d 0%/.test(await text())).toBe(true)

  // A compaction: the context is what is left, at once.
  await $.session.compact({ trigger: 'manual', messages: summary })
  expect(/ctx 4% /.test(await text())).toBe(true)
  // The engine still counts 600k until the next request: the bar keeps what the compaction left.
  await clock.advance(20_000)
  expect(/ctx 4% /.test(await text())).toBe(true)
})

test('a preflight check and a handoff wait for a yes before a model is called', async ($, on) => {
  const { clock } = world(on, new Map())
  const calls: string[] = []
  on('model.complete', () => {
    calls.push('complete')

    return {
      value: {
        isAnswered: true as const,
        text: JSON.stringify({ complexity: 'simple', effort: 'low', effortReason: 'a rename', plan: ['rename it'], steps: 2, outputTokens: 300, improved: 'Rename foo to bar in src/a.ts', questions: [], savings: '' }),
        usage: { input_tokens: 500, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      },
    }
  })
  on('model.fork', () => {
    calls.push('fork')

    return { value: { isAnswered: true as const, text: '# Handoff\n\nGoal: rename.', usage: { input_tokens: 10, output_tokens: 100, cache_read_input_tokens: 5_000, cache_creation_input_tokens: 0 } } }
  })
  on('session.messages', () => ({ value: [] }))
  on('session.cwd', () => ({ value: '/work/app' }))
  on('ui.close', () => ({ value: undefined }))

  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)

  await $.command.run({ ...COMMAND, command: 'preflight', args: 'rename foo to bar' })
  await clock.advance(10)
  const pf = await $.ui.mount({ ...pane, requestId: 'usage-pro-preflight', props: { ...pane.props, title: 'Preflight' }, surface: 'desktop' })
  expect((await pf.find({ text: /^Check this prompt first\? .* about <?\$0\.\d+ at API prices/ })) !== undefined).toBe(true)
  expect(calls).toEqual([])
  await pf.press({ key: 'pf-confirm' })
  await clock.advance(10)
  expect(calls).toEqual(['complete'])
  expect((await pf.find({ key: 'pf-send-improved' }))?.type).toBe('Button')
  await pf.unmount()

  await $.command.run({ ...COMMAND, command: 'handoff', args: 'the rename' })
  await clock.advance(10)
  const ho = await $.ui.mount({ ...pane, requestId: 'usage-pro-handoff', props: { ...pane.props, title: 'Handoff' }, surface: 'desktop' })
  expect((await ho.find({ text: /^Write a handoff of this chat\? .* Focus: the rename\.$/ })) !== undefined).toBe(true)
  expect(calls).toEqual(['complete'])
  await ho.press({ key: 'ho-confirm' })
  await clock.advance(10)
  expect(calls).toEqual(['complete', 'fork'])
  expect((await ho.find({ key: 'ho-fresh' }))?.type).toBe('Button')
  await ho.unmount()
})

test('with the question turned off a preflight check runs at once', { options: { confirmCalls: false } }, async ($, on) => {
  const { clock } = world(on, new Map())
  let calls = 0
  on('model.complete', () => {
    calls += 1

    return { value: { isAnswered: false as const, reason: 'aborted' as const, usage: { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } } }
  })
  on('session.messages', () => ({ value: [] }))

  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  await $.command.run({ ...COMMAND, command: 'preflight', args: 'rename foo to bar' })
  await clock.advance(10)
  expect(calls).toBe(1)
})

// ---------------------------------------------------------------- editions

const said = (answer: unknown): string => (typeof answer === 'object' && answer !== null && 'text' in answer ? String((answer as { text?: unknown }).text ?? '') : '')

test('Usage Pilot Lite is the default: the small edition, with no Pro tab and no Pro command', async ($, on) => {
  const files = new Map([[TRANSCRIPT, [reply('a', NOW - HOUR, 200_000), ''].join('\n')]])
  const { clock, toasts, commands } = world(on, files)

  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  expect(toasts.some(t => t.startsWith('Usage Pilot Lite is running. /edition shows what Light and Pro hold; /usage-setup is a short setup you can skip.'))).toBe(true)
  expect(commands.includes('edition') && commands.includes('usage-import') && commands.includes('usage-stop')).toBe(true)
  expect(commands.includes('usage-profile') || commands.includes('usage-diagnostics')).toBe(false)
  const ui = await $.ui.mount({ ...pane, surface: 'desktop' })
  expect(await ui.find({ key: 'tab-insights' })).toBe(undefined)
  expect((await ui.find({ key: 'tab-devices' }))?.type).toBe('Button')
  await ui.unmount()
  expect(said(await $.command.run({ ...COMMAND, command: 'edition', args: '' })).startsWith('Usage Pilot Lite is running (edition: light).')).toBe(true)
  expect(said(await $.command.run({ ...COMMAND, command: 'usage-diagnostics', args: '' }))).toBe('That is part of Usage Pilot Pro: /edition pro turns it on.')

  // Switching is one command, at once, and back again; the history is untouched.
  // Light runs lean for a weak laptop; Pro runs at full pace (09.07, 10.30).
  expect(said(await $.command.run({ ...COMMAND, command: 'edition', args: '' })).includes('Resource profile: minimal (auto, from the edition). Looks every 30 s')).toBe(true)
  expect(said(await $.command.run({ ...COMMAND, command: 'edition', args: 'pro' })).startsWith('Usage Pilot Pro is running')).toBe(true)
  expect(said(await $.command.run({ ...COMMAND, command: 'edition', args: '' })).includes('Resource profile: full (auto, from the edition). Looks every 10 s')).toBe(true)
  expect(commands.includes('usage-profile') && commands.includes('usage-diagnostics')).toBe(true)
  const pro = await $.ui.mount({ ...pane, surface: 'desktop' })
  await pro.press({ key: 'tab-insights' })
  expect((await pro.find({ type: 'Text', text: 'Spend pace' })) !== undefined).toBe(true)
  expect((await pro.find({ type: 'Text', text: "This plugin's own cost" })) !== undefined).toBe(true)
  await pro.unmount()
  expect(said(await $.command.run({ ...COMMAND, command: 'edition', args: 'light' })).startsWith('Usage Pilot Lite is running')).toBe(true)
  const light = await $.ui.mount({ ...pane, surface: 'desktop' })
  expect(await light.find({ key: 'tab-insights' })).toBe(undefined)
  // The tab that was open is Pro's: Light falls back to Now.
  expect((await light.find({ type: 'Text', text: /^Today \$4\.00/ })) !== undefined).toBe(true)
  await light.unmount()
})

test('Usage Pilot Pro from the setting: insights, and a diagnostic report that is shown before it is saved', { options: { edition: 'pro' } }, async ($, on) => {
  const files = new Map([[TRANSCRIPT, [reply('a', NOW - HOUR, 200_000), ''].join('\n')]])
  const store = new Map<string, unknown>([['handoff:/work/secret-project', { text: 'Do not leak me', at: NOW, cwd: '/work/secret-project' }]])
  const { clock, commands } = world(on, files, {}, { store })

  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  expect(commands.includes('usage-profile') && commands.includes('usage-diagnostics')).toBe(true)

  // Nothing to save before the report was shown.
  expect(said(await $.command.run({ ...COMMAND, command: 'usage-diagnostics', args: 'save' })).startsWith('Nothing to save yet')).toBe(true)
  const report = said(await $.command.run({ ...COMMAND, command: 'usage-diagnostics', args: '' }))
  expect(report.startsWith('# Usage diagnostics')).toBe(true)
  expect(report.includes('edition pro')).toBe(true)
  expect(report.includes('handoff (1)')).toBe(true)
  // No path, no project name, no home folder, no handoff text.
  expect(/secret-project|Do not leak|\/home\/me|\/work\/app/.test(report)).toBe(false)
  const saved = said(await $.command.run({ ...COMMAND, command: 'usage-diagnostics', args: 'save' }))
  expect(saved.startsWith('Saved the report as shown to ')).toBe(true)
  const path = [...files.keys()].find(f => /\/usage-pro\/diagnostics-/.test(f)) ?? ''
  expect(report.startsWith(files.get(path) ?? 'none')).toBe(true)

  // A profile carries settings only, never the device's own folder, token or name.
  expect(said(await $.command.run({ ...COMMAND, command: 'usage-profile', args: 'export' })).includes('The token, the sync folder and this device\'s name are not in it.')).toBe(true)
  const profile = JSON.parse(files.get([...files.keys()].find(f => /\/usage-pro\/profile-/.test(f)) ?? '') ?? '{}') as { kind?: string; settings?: Record<string, unknown> }
  expect(profile.kind).toBe('usage-pro-profile')
  expect(profile.settings?.edition).toBe('pro')
  // How and when to sync may travel; where to, with what key, and what this device is called may not.
  expect(['syncFolder', 'syncToken', 'syncPassphrase', 'deviceName', 'syncCategories', 'projectMap', 'deviceGroups', 'projectBudgets'].some(k => k in (profile.settings ?? {}))).toBe(false)
})

// ---------------------------------------------------------------- the emergency stop

test(
  'the emergency stop holds keep-warm pings and syncing until it is lifted, across sessions',
  { options: { keepWarm: true, syncFolder: '~/Drive/usage-pilot' } },
  async ($, on) => {
    const files = new Map([[TRANSCRIPT, [reply('a', NOW - HOUR, 200_000), ''].join('\n')]])
    const store = new Map<string, unknown>()
    const reading = { tokens: 600_000, weekly: 10, resetsAt: NOW + 7 * 24 * HOUR }
    const { clock } = world(on, files, {}, { store, usage: () => reading })
    let pings = 0
    on('model.fork', () => {
      pings += 1

      return { value: { isAnswered: true as const, text: 'ok', usage: { input_tokens: 5, output_tokens: 1, cache_read_input_tokens: 600_000, cache_creation_input_tokens: 0 } } }
    })
    on('turn.start', (_, e) => ({ turnId: e.turnId }))
    on('turn.step', async function* (_, e) {
      return {
        turnId: e.turnId,
        index: e.index,
        answer: 'ok',
        toolUses: [],
        stopReason: 'end_turn' as const,
        usage: { model: 'claude-opus-5-5', input_tokens: 10, output_tokens: 10, cache_read_input_tokens: 500_000, cache_creation_input_tokens: 100_000, ephemeral_1h_input_tokens: 100_000, ephemeral_5m_input_tokens: 0 },
      }
    })
    on('turn.complete', (_, e) => ({ text: e.answer }))

    await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
    expect(said(await $.command.run({ ...COMMAND, command: 'usage-stop', args: '' })).startsWith('Stopped: no keep-warm ping')).toBe(true)
    await clock.advance(3_500)
    await $.turn.start({ text: 'hi', turnId: 't1' })
    const step = $.turn.step({ turnId: 't1', index: 0, model: 'claude-opus-5-5', messageCount: 1 })
    for await (const _ of step) void _
    await step.result
    await $.turn.complete({ answer: 'ok', durationMs: 5_000, isAborted: false, turnId: 't1', reason: 'answer' })

    // The cache is three minutes from running out: a ping would be due, and none is sent.
    await clock.advance(57 * 60_000)
    expect(pings).toBe(0)
    // Nothing was published either, and the stop is kept in the store for the next session.
    expect([...files.keys()].some(f => f.startsWith(DRIVE))).toBe(false)
    expect((store.get('prefs') as { prefs: { isStopped: boolean } }).prefs.isStopped).toBe(true)
    const band = await $.ui.mount({ ...BAND, surface: 'desktop' })
    expect((await band.find({ type: 'Text', text: /stopped/ })) !== undefined).toBe(true)
    await band.unmount()

    expect(said(await $.command.run({ ...COMMAND, command: 'usage-stop', args: 'resume' })).startsWith('Resumed')).toBe(true)
    await clock.advance(60_000)
    expect(pings).toBe(1)
  },
)

test(
  'a stop set in another chat holds here from the next look on, and a switch flipped here does not lift it',
  { options: { keepWarm: true } },
  async ($, on) => {
    const files = new Map([[TRANSCRIPT, [reply('a', NOW - HOUR, 200_000), ''].join('\n')]])
    const store = new Map<string, unknown>()
    const reading = { tokens: 600_000, weekly: 10, resetsAt: NOW + 7 * 24 * HOUR }
    const { clock } = world(on, files, {}, { store, usage: () => reading })
    let pings = 0
    on('model.fork', () => {
      pings += 1

      return { value: { isAnswered: true as const, text: 'ok', usage: { input_tokens: 5, output_tokens: 1, cache_read_input_tokens: 600_000, cache_creation_input_tokens: 0 } } }
    })
    on('turn.start', (_, e) => ({ turnId: e.turnId }))
    on('turn.step', async function* (_, e) {
      return {
        turnId: e.turnId,
        index: e.index,
        answer: 'ok',
        toolUses: [],
        stopReason: 'end_turn' as const,
        usage: { model: 'claude-opus-5-5', input_tokens: 10, output_tokens: 10, cache_read_input_tokens: 500_000, cache_creation_input_tokens: 100_000, ephemeral_1h_input_tokens: 100_000, ephemeral_5m_input_tokens: 0 },
      }
    })
    on('turn.complete', (_, e) => ({ text: e.answer }))

    await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
    await clock.advance(3_500)
    await $.turn.start({ text: 'hi', turnId: 't1' })
    const step = $.turn.step({ turnId: 't1', index: 0, model: 'claude-opus-5-5', messageCount: 1 })
    for await (const _ of step) void _
    await step.result
    await $.turn.complete({ answer: 'ok', durationMs: 5_000, isAborted: false, turnId: 't1', reason: 'answer' })

    // Another chat runs /usage-stop: it writes the stop into the store this one shares.
    const held = store.get('prefs') as { snap: string; prefs: Record<string, unknown> }
    store.set('prefs', { ...held, prefs: { ...held.prefs, isStopped: true } })
    // A word that is neither on nor off switches nothing, and a real switch here carries no old copy of the stop along.
    expect(said(await $.command.run({ ...COMMAND, command: 'keepwarm', args: 'status' })).startsWith('Keep-warm is on.')).toBe(true)
    expect(said(await $.command.run({ ...COMMAND, command: 'keepwarm', args: 'on' })).startsWith('Keep-warm on.')).toBe(true)
    expect((store.get('prefs') as { prefs: { isStopped: boolean } }).prefs.isStopped).toBe(true)
    await clock.advance(57 * 60_000)
    expect(pings).toBe(0)
  },
)

// ---------------------------------------------------------------- import from Usage Pilot

const OLD_STORE = `${HOME}/.claude/plugins/store/usage-pilot_usage-pilot-9c1084125348.json`
const agg = (cwd: string, rows: number[][]) => ({ size: 100, mtimeMs: NOW - 50 * 24 * HOUR, sessionId: 'old', cwd, last: NOW - 50 * 24 * HOUR, models: ['claude-opus-5-5'], rows })
/** What the old tool left: a chat still on disk, one whose transcript is gone, an archive, and things an import must not take. */
const oldStore = () => ({
  'scan-v1': {
    v: 2,
    files: {
      [TRANSCRIPT]: agg('/work/app', [[H - 1, 0, 1, 0, 200_000, 0, 0, 0, 4_000_000]]),
      [`${HOME}/.claude/projects/-work-old/gone.jsonl`]: agg('/work/old', [[H - 40 * 24, 0, 5, 0, 175_000, 0, 0, 0, 3_500_000]]),
      '@archive:/work/older': agg('/work/older', [[H - 100 * 24, 0, 2, 0, 50_000, 0, 0, 0, 1_000_000]]),
      [`${HOME}/.claude/projects/-work-old/junk.jsonl`]: { rows: 'not rows' },
    },
    gone: {},
  },
  'ledger-v1': { models: ['claude-opus-5-5'], rows: [[H - 2, 0, 9, 0, 1, 0, 0, 0, 9_000_000]] },
  prefs: { snap: 'x', prefs: { keepWarm: true, preflight: 'always', showBand: false, scope: 'device' } },
  device: { id: 'olddevice1', writer: 'w1', name: 'Old Desk', nameFor: 'desk' },
  'sync-link': { token: 'github_pat_SENTINEL_old_0123456789' },
  'handoff:/work/app': { text: 'Where the rename stood.', at: NOW - HOUR, cwd: '/work/app' },
  'weird-key': { run: 'rm -rf' },
})

test('an import from Usage Pilot is previewed, carries over only what is gone from disk, and can be undone (07.14)', async ($, on) => {
  const files = new Map([
    [TRANSCRIPT, [reply('a', NOW - HOUR, 200_000), ''].join('\n')],
    [OLD_STORE, JSON.stringify(oldStore())],
  ])
  const store = new Map<string, unknown>()
  const { clock, toasts } = world(on, files, {}, { store })
  const allTime = async () => {
    const ui = await $.ui.mount({ ...pane, surface: 'desktop' })
    const line = (await ui.find({ type: 'Text', text: /^Today \$/ }))?.text ?? ''
    await ui.unmount()

    return /all time (\$[\d.]+)/.exec(line)?.[1]
  }

  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  expect(toasts.some(t => t.includes('Usage Pilot data was found here: /usage-import shows what can come along.'))).toBe(true)
  expect(said(await $.command.run({ ...COMMAND, command: 'usage-import', args: 'list' })).includes('1. usage-pilot_usage-pilot-9c1084125348.json')).toBe(true)

  // Apply before anything was shown imports nothing: it shows the plan and asks once more.
  const unseen = said(await $.command.run({ ...COMMAND, command: 'usage-import', args: 'apply' }))
  expect(unseen.includes('Run /usage-import apply once more to import it.')).toBe(true)
  expect(store.has('legacy-v1')).toBe(false)

  const preview = said(await $.command.run({ ...COMMAND, command: 'usage-import', args: '' }))
  expect(preview.startsWith('Import from Usage Pilot: preview. Nothing is changed yet.')).toBe(true)
  // $3.50 of a deleted chat and $1.00 of an old archive; the $4.00 chat on disk is read here anyway.
  expect(preview.includes('Usage history: 7 requests, $4.50 at API prices')).toBe(true)
  expect(preview.includes('1 transcript still on disk is left out')).toBe(true)
  expect(preview.includes('Keep-warm was on') && preview.includes('Preflight was set to "always"')).toBe(true)
  expect(preview.includes('A GitHub token was stored there in plain text. It is not copied.')).toBe(true)
  expect(preview.includes('1 entry that did not have the shape of usage')).toBe(true)
  expect(preview.includes('Not understood, and left alone: weird-key.')).toBe(true)
  expect(preview.includes('SENTINEL')).toBe(false)
  expect(store.has('legacy-v1')).toBe(false)
  expect(await allTime()).toBe('$4.00')

  const done = said(await $.command.run({ ...COMMAND, command: 'usage-import', args: 'apply' }))
  expect(done.startsWith('Imported from Usage Pilot: 7 requests, $4.50 at API prices; also the device identity')).toBe(true)
  expect(await allTime()).toBe('$8.50')
  // The transcripts' log is not the history here, so the old request log ($9) is not added.
  expect((store.get('legacy-v1') as { req: number; ledger: { rows: unknown[] } }).req).toBe(7)
  expect((store.get('legacy-v1') as { ledger: { rows: unknown[] } }).ledger.rows).toEqual([])
  // What shows came along; what calls a model did not.
  const prefs = (store.get('prefs') as { prefs: Record<string, unknown> }).prefs
  expect([prefs.showBand, prefs.scope, prefs.keepWarm, prefs.preflight]).toEqual([false, 'device', false, 'prefix'])
  expect((store.get('device') as { id: string }).id).toBe('olddevice1')
  expect((store.get('handoff:/work/app') as { text: string }).text).toBe('Where the rename stood.')
  // The token is in neither the store nor the backup, and the old store is as it was.
  const backup = [...files.keys()].find(f => /\/usage-pro\/backups\/before-import-/.test(f)) ?? ''
  expect((JSON.parse(files.get(backup) ?? '{}') as { kind?: string }).kind).toBe('usage-pro-backup')
  expect(JSON.stringify([...store.entries()]).includes('SENTINEL')).toBe(false)
  expect([...files.entries()].filter(([path]) => path !== OLD_STORE).some(([, text]) => text.includes('SENTINEL'))).toBe(false)
  expect(files.get(OLD_STORE)).toBe(JSON.stringify(oldStore()))
  const ui = await $.ui.mount({ ...pane, surface: 'desktop' })
  expect((await ui.find({ text: /Includes 7 requests \(\$4\.50\) imported from Usage Pilot/ })) !== undefined).toBe(true)
  await ui.unmount()

  // A second import would count it all again: it is refused, in a later session too.
  expect(said(await $.command.run({ ...COMMAND, command: 'usage-import', args: 'apply' })).includes('Importing again would count that usage twice')).toBe(true)
  expect(await allTime()).toBe('$8.50')

  const undone = said(await $.command.run({ ...COMMAND, command: 'usage-import', args: 'undo' }))
  expect(undone.startsWith('Took the imported usage back out: 7 requests, $4.50.')).toBe(true)
  expect(store.has('legacy-v1')).toBe(false)
  expect(await allTime()).toBe('$4.00')
})

test('a store that is no Usage Pilot store imports nothing', async ($, on) => {
  const files = new Map([
    [TRANSCRIPT, [reply('a', NOW - HOUR, 200_000), ''].join('\n')],
    [OLD_STORE, '{"scan-v1": [1, 2'],
    [`${HOME}/Downloads/other.json`, '"just a string"'],
  ])
  const store = new Map<string, unknown>()
  const { clock } = world(on, files, {}, { store })

  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  expect(said(await $.command.run({ ...COMMAND, command: 'usage-import', args: 'apply' })).includes('could not be read as a Usage Pilot store')).toBe(true)
  expect(said(await $.command.run({ ...COMMAND, command: 'usage-import', args: '~/Downloads/other.json' })).startsWith('Nothing was imported: that file is not a Usage Pilot store')).toBe(true)
  expect(said(await $.command.run({ ...COMMAND, command: 'usage-import', args: 'relative.json' })).startsWith('Name the file with its full path')).toBe(true)
  expect(said(await $.command.run({ ...COMMAND, command: 'usage-import', args: 'undo' }))).toBe('Nothing was imported, so there is nothing to undo.')
  expect(store.has('legacy-v1')).toBe(false)
})

// ---------------------------------------------------------------- the cache: evidence, savings, causes

test(
  'the cache clock starts only on evidence, savings are priced per model, and Pro names why a start was cold (01.02, 01.04)',
  { options: { edition: 'pro' } },
  async ($, on) => {
    const { clock, toasts } = world(on, new Map())
    const usages = [
      // A reply that touched no cache: too small a context to cache.
      { model: 'claude-opus-5-5', input_tokens: 500, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      // 1M read at Opus 5.5 saves $4.00 − $0.20 = $3.80.
      { model: 'claude-opus-5-5', input_tokens: 0, output_tokens: 100, cache_read_input_tokens: 1_000_000, cache_creation_input_tokens: 0 },
      // 1M read at Sonnet 5.5 saves $2.00 − $0.10 = $1.90: $5.70 in all, not 2M at the last model's rate ($3.80).
      { model: 'claude-sonnet-5-5', input_tokens: 0, output_tokens: 100, cache_read_input_tokens: 1_000_000, cache_creation_input_tokens: 100_000 },
      // Back to Opus: nothing read, the whole context written anew.
      { model: 'claude-opus-5-5', input_tokens: 0, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 500_000 },
    ]
    const NO_USAGE = { model: 'claude-opus-5-5', input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }
    on('turn.start', (_, e) => ({ turnId: e.turnId }))
    on('turn.step', async function* (_, e) {
      return { turnId: e.turnId, index: e.index, answer: 'ok', toolUses: [], stopReason: 'end_turn' as const, usage: usages[Number(e.turnId.slice(1)) - 1] ?? NO_USAGE }
    })
    on('turn.complete', (_, e) => ({ text: e.answer }))
    const turn = async (n: number) => {
      const turnId = `t${n}`
      await $.turn.start({ text: 'hi', turnId })
      const step = $.turn.step({ turnId, index: 0, model: usages[n - 1]?.model ?? '', messageCount: 1 })
      for await (const _ of step) void _
      await step.result
      await $.turn.complete({ answer: 'ok', durationMs: 1_000, isAborted: false, turnId, reason: 'answer' })
      await clock.advance(60_000)
    }
    const cache = async () => said(await $.command.run({ ...COMMAND, command: 'cache', args: '' }))

    await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
    await clock.advance(3_500)
    expect(await cache()).toBe('Cache: no request in this chat yet.')
    await turn(1)
    // A request was made, but nothing says there is a cache: no clock is shown running.
    expect(await cache()).toBe('Cache: no reply in this chat has read or written the prompt cache yet, so no timer runs.')
    await turn(2)
    expect((await cache()).startsWith('Cache hot: ')).toBe(true)
    expect((await cache()).includes('saved $3.80 so far')).toBe(true)
    await turn(3)
    expect((await cache()).includes('saved $5.70 so far')).toBe(true)
    await turn(4)
    expect((await cache()).includes('saved $5.70 so far · 1 cold start')).toBe(true)
    expect(toasts.some(t => /^Cache was cold: re-wrote 500k tokens .* Likely because the model changed, and each model has its own cache\.$/.test(t))).toBe(true)
    const ui = await $.ui.mount({ ...pane, surface: 'desktop' })
    await ui.press({ key: 'tab-insights' })
    expect((await ui.find({ text: /re-wrote 500k tokens .* likely because the model changed/ })) !== undefined).toBe(true)
    await ui.unmount()
  },
)

test(
  'Usage Pilot Pro reports are worked out here: cache reuse, the time axis, a model switch, help and held-back notices',
  { options: { edition: 'pro', muteNotices: 'cache', sessionBudgetUsd: 2, runawayRequests: 2, customPrices: 'sonnet=1/5/0.1; oops' } },
  async ($, on) => {
    const { clock, toasts } = world(on, new Map())
    const usages = [
      { model: 'claude-opus-5-5', input_tokens: 0, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 400_000 },
      { model: 'claude-opus-5-5', input_tokens: 0, output_tokens: 100, cache_read_input_tokens: 400_000, cache_creation_input_tokens: 0 },
      { model: 'claude-opus-5-5', input_tokens: 0, output_tokens: 100, cache_read_input_tokens: 400_000, cache_creation_input_tokens: 50_000 },
      { model: 'claude-opus-5-5', input_tokens: 0, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 450_000 },
    ]
    const WARM = { model: 'claude-opus-5-5', input_tokens: 0, output_tokens: 100, cache_read_input_tokens: 400_000, cache_creation_input_tokens: 0 }
    on('turn.start', (_, e) => ({ turnId: e.turnId }))
    on('turn.step', async function* (_, e) {
      return { turnId: e.turnId, index: e.index, answer: 'ok', toolUses: [], stopReason: 'end_turn' as const, usage: usages[Number(e.turnId.slice(1)) - 1] ?? WARM }
    })
    on('turn.complete', (_, e) => ({ text: e.answer }))
    const turn = async (n: number, steps = 1) => {
      const turnId = `t${n}`
      await $.turn.start({ text: 'hi', turnId })
      for (let index = 0; index < steps; index++) {
        const step = $.turn.step({ turnId, index, model: 'claude-opus-5-5', messageCount: 1 })
        for await (const _ of step) void _
        await step.result
      }
      await $.turn.complete({ answer: 'ok', durationMs: 1_000, isAborted: false, turnId, reason: 'answer' })
      await clock.advance(60_000)
    }
    const pro = async (args: string) => said(await $.command.run({ ...COMMAND, command: 'usage-pro', args }))
    const help = async (args: string) => said(await $.command.run({ ...COMMAND, command: 'usage-help', args }))

    await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
    await clock.advance(3_500)
    // A price that does not parse is named once and prices nothing.
    expect(toasts.some(t => t.startsWith('Custom prices: "oops" is not model=input/output/read[@YYYY-MM-DD]'))).toBe(true)
    expect((await pro('')).startsWith('**Usage Pilot Pro reports** (worked out here, no model is asked)')).toBe(true)
    expect((await pro('timeline')).trim()).toBe('- No request in this chat has been seen yet.')
    for (const n of [1, 2, 3, 4]) await turn(n)

    const cache = await pro('cache')
    expect(cache.includes('Of the last 4 requests: 1 read the prompt from the cache in full, 1 in part, 2 wrote it anew, 0 used no cache.')).toBe(true)
    expect(/Cache health in this chat: \*\*\d+ of 100\*\*\./.test(cache)).toBe(true)
    expect(cache.includes('Hits and misses: measured')).toBe(true)
    const axis = await pro('timeline')
    expect(axis.includes('cold: written anew (read 0, wrote 400k)') && axis.includes('part read, part written (read 400k, wrote 50k)')).toBe(true)
    expect(/the cache runs out, in .* \(inferred from the last request that used it\)/.test(axis)).toBe(true)
    // This test's app reports no context size, so a switch has nothing to price; the limit it reports has no history yet.
    expect((await pro('switch')).includes('The context is too small for a model switch to matter for the cache.')).toBe(true)
    expect((await pro('resets')).includes('5-hour limit: ')).toBe(true)
    expect((await pro('untracked')).includes('5-hour limit: not enough closed windows yet to know your usual cost per percent (0 of 3).')).toBe(true)
    expect((await pro('budgets')).includes('No project budget is set.')).toBe(true)
    expect((await pro('warm')).includes('Keep-warm is off.')).toBe(true)

    // The cold start at turn 4 is a cache notice: muted, so no toast, but listed as held back.
    expect(toasts.some(t => t.startsWith('Cache was cold'))).toBe(false)
    const listed = said(await $.command.run({ ...COMMAND, command: 'usage-notices', args: '' }))
    expect(/cache · held back: Cache was cold: re-wrote 450k tokens/.test(listed)).toBe(true)
    // The session budget of $2 is passed by the writes: said once, and nothing is blocked.
    expect(toasts.filter(t => t.startsWith('Session budget reached: this chat is at ')).length).toBe(1)
    // A turn that keeps going is called out once, at the count set.
    await turn(5, 3)
    expect(toasts.filter(t => t.startsWith('This turn has made 2 requests, subagents included')).length).toBe(1)

    expect((await help('')).startsWith('**Usage Pilot Pro help**')).toBe(true)
    expect((await help('explain cold start')).startsWith('**Cold start**: A request that had to write the context to the cache again')).toBe(true)
    expect((await help('network')).includes('Nothing is sent for them, and there is no telemetry.')).toBe(true)
    expect((await help('features')).includes('Keep-warm pings: off · /keepwarm on|off')).toBe(true)
    expect((await help('commands')).includes('/usage-pro [topic]: Usage Pilot Pro: reports worked out on this computer')).toBe(true)
    // A word that is no topic searches the commands and the figures.
    expect((await help('handoff')).includes('/handoff-load')).toBe(true)
  },
)

test('Usage Pilot Lite has the help and the notices, and keeps the Pro reports out', async ($, on) => {
  const { clock, commands } = world(on, new Map())
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  expect(commands.includes('usage-help') && commands.includes('usage-notices')).toBe(true)
  expect(commands.includes('usage-pro')).toBe(false)
  expect(said(await $.command.run({ ...COMMAND, command: 'usage-pro', args: 'cache' }))).toBe('That is part of Usage Pilot Pro: /edition pro turns it on.')
  // The first-run note is a notice like any other, and is listed.
  expect(said(await $.command.run({ ...COMMAND, command: 'usage-notices', args: '' })).includes(' · info: Usage Pilot Lite is running. /edition shows what Light and Pro hold; /usage-setup is a short setup you can skip.')).toBe(true)
  expect(said(await $.command.run({ ...COMMAND, command: 'usage-help', args: 'features' })).includes('Settings profiles: Usage Pilot Pro only · /edition pro')).toBe(true)
})

const ROUTED = (mode: string, more: Record<string, unknown> = {}) => ({ options: { edition: 'pro', autopilot: mode, ...more } })

/** A chat on Opus 5.5 whose requests the test sees as the plugin sent them on. */
function routedChat($: Engine, on: On, refuse = '') {
  const sent: string[] = []
  on('prompt.submit', (_, e) => ({ text: e.text }))
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.step', async function* (_, e) {
    sent.push(`${e.model}@${String(e.effort)}`)
    if (refuse && e.model.includes(refuse)) throw new Error('model not available')

    return {
      turnId: e.turnId,
      index: e.index,
      answer: 'ok',
      toolUses: [],
      stopReason: 'end_turn' as const,
      usage: { model: e.model, input_tokens: 1_000, output_tokens: 500, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    }
  })
  on('turn.complete', (_, e) => ({ text: e.answer }))
  let n = 0
  const ask = async (text: string, model = 'claude-opus-5-5') => {
    const turnId = `t${++n}`
    await $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } })
    await $.turn.start({ text, turnId })
    const step = $.turn.step({ turnId, index: 0, model, effort: 'medium', messageCount: 1 })
    for await (const _ of step) void _
    await step.result
    await $.turn.complete({ answer: 'ok', durationMs: 1_000, isAborted: false, turnId, reason: 'answer' })
  }

  return { sent, ask }
}

test('routing is off by default, and in shadow mode records its choice without changing a request (04.23, 04.25)', ROUTED('shadow'), async ($, on) => {
  const store = new Map<string, unknown>()
  const { clock, toasts } = world(on, new Map(), {}, { store })
  const { sent, ask } = routedChat($, on)
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  await ask('rename the function foo to bar')
  // The request went out as the person had it, and nothing was said.
  expect(sent).toEqual(['claude-opus-5-5@medium'])
  expect(toasts.some(t => t.startsWith('Routing '))).toBe(false)
  const held = store.get('decisions') as { mode: string; applied: boolean; to: string; kind: string; chars: number; outcome?: { steps: number } }[]
  expect(held.map(d => [d.mode, d.applied, d.to, d.kind, d.chars, d.outcome?.steps])).toEqual([['shadow', false, 'claude-sonnet-5-6', 'edit', 30, 1]])
  // The record holds the prompt's length and kind, never its words.
  expect(JSON.stringify(held).includes('rename')).toBe(false)
  const pro = async (args: string) => said(await $.command.run({ ...COMMAND, command: 'usage-pro', args }))
  expect((await pro('routing')).includes('Routing is shadow: each prompt is classified and the choice recorded')).toBe(true)
  expect((await pro('routing why')).includes('Suggested: **Sonnet 5.6** at medium effort, instead of Opus 5.5.')).toBe(true)
  expect((await pro('routing history')).includes('Opus 5.5 → Sonnet 5.6 at medium (shadow, nothing changed)')).toBe(true)
  expect((await pro('task fix the crash in src/a.ts')).includes('debug, complexity 3 of 5')).toBe(true)
  expect((await pro('rate good')).startsWith('Rated good: the edit turn on Opus 5.5.')).toBe(true)
  expect((await pro('project model=haiku goal=keep it cheap')).includes('model haiku, effort not fixed. Goal: keep it cheap')).toBe(true)
  expect((await pro('routing reset')).startsWith('The routing history and what was learned from it are deleted.')).toBe(true)
  expect(store.has('decisions')).toBe(false)
})

test('in apply mode the pick is used within the allowlist, and your own model change or the stop holds it (04.17, 04.22, 04.28)', ROUTED('apply', { routeModels: 'sonnet, opus', effortMax: 'high' }), async ($, on) => {
  const store = new Map<string, unknown>()
  const { clock, toasts } = world(on, new Map(), {}, { store })
  const { sent, ask } = routedChat($, on)
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  await ask('rename the function foo to bar')
  expect(sent[0]).toBe('claude-sonnet-5-6@medium')
  expect(toasts.some(t => t.startsWith('Routing uses Sonnet 5.6 at medium for this (edit, complexity 2/5).'))).toBe(true)
  // The hardest task asks for more than is allowed: the strongest allowed model, and the effort capped at the bound.
  await ask('migrate all handlers in src/a.ts, src/b.ts and src/c.ts to the new API and implement tests')
  expect(sent[1]).toBe('claude-opus-5-5@high')
  // The person picks Sonnet in the app while routing wants Opus: their choice stands, and routing is held.
  await ask('design the architecture for the sync service', 'claude-sonnet-5-5')
  expect(sent[2]).toBe('claude-sonnet-5-5@medium')
  expect(toasts.some(t => t.startsWith('You changed the model yourself, so routing is held for this chat.'))).toBe(true)
  await ask('rename the function foo to bar')
  expect(sent[3]).toBe('claude-opus-5-5@medium')
  const pro = async (args: string) => said(await $.command.run({ ...COMMAND, command: 'usage-pro', args }))
  expect((await pro('routing resume')).startsWith('Routing picks again')).toBe(true)
  await ask('rename the function foo to bar')
  expect(sent[4]).toBe('claude-sonnet-5-6@medium')
  // The emergency stop holds routing with everything else.
  await $.command.run({ ...COMMAND, command: 'usage-stop', args: '' })
  await ask('rename the function foo to bar')
  expect(sent[5]).toBe('claude-opus-5-5@medium')
  expect((await pro('routing')).includes('Routing is held by /usage-stop.')).toBe(true)
  expect((await pro('routing savings')).startsWith('- Routing changed the model on 2 of ')).toBe(true)
})

test('a model the account cannot use is tried once, and the request goes out as it came (04.17)', ROUTED('apply'), async ($, on) => {
  const { clock, toasts } = world(on, new Map())
  const { sent, ask } = routedChat($, on, 'sonnet')
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  await ask('rename the function foo to bar')
  expect(sent).toEqual(['claude-sonnet-5-6@medium', 'claude-opus-5-5@medium'])
  expect(toasts.some(t => t.startsWith('Routing could not use Sonnet 5.6 here, so the request went to Opus 5.5.'))).toBe(true)
  await ask('rename the function foo to bar')
  // Not tried again: the family falls back to the version before, once.
  expect(sent.slice(2)).toEqual(['claude-sonnet-5-5@medium', 'claude-opus-5-5@medium'])
  await ask('rename the function foo to bar')
  // With both out, Haiku is too weak for an edit and Opus is the weakest that fits.
  expect(sent.slice(4)).toEqual(['claude-opus-5-5@medium'])
  // None of these turns ran on what routing picked, so none counts as routed.
  expect(said(await $.command.run({ ...COMMAND, command: 'usage-pro', args: 'routing savings' })).startsWith('- Routing changed the model on 0 of ')).toBe(true)
})

test('a model released after this version is named, said to be priced by guess once, and routed to from then on', ROUTED('apply'), async ($, on) => {
  const { clock, toasts } = world(on, new Map())
  const { sent, ask } = routedChat($, on)
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  const pro = async (args: string) => said(await $.command.run({ ...COMMAND, command: 'usage-pro', args }))
  expect((await pro('routing')).includes('Allowed models: Haiku 5.5, Sonnet 5.6, Opus 5.6, Fable 5.2.')).toBe(true)
  await ask('design the architecture for the sync service', 'claude-opus-6-1')
  await ask('design the architecture for the sync service', 'claude-opus-6-1')
  expect(sent).toEqual(['claude-opus-6-1@high', 'claude-opus-6-1@high'])
  expect(toasts.filter(t => t.startsWith('No list price is known yet for Opus 6.1 (counted at Opus 5.6 prices)')).length).toBe(1)
  expect((await pro('routing')).includes('Allowed models: Haiku 5.5, Sonnet 5.6, Opus 6.1, Fable 5.2.')).toBe(true)
})

test('with routing off no prompt is classified and nothing is stored', { options: { edition: 'pro' } }, async ($, on) => {
  const store = new Map<string, unknown>()
  const { clock } = world(on, new Map(), {}, { store })
  const { sent, ask } = routedChat($, on)
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  await ask('rename the function foo to bar')
  expect(sent).toEqual(['claude-opus-5-5@medium'])
  expect(store.has('decisions')).toBe(false)
  expect(said(await $.command.run({ ...COMMAND, command: 'usage-pro', args: 'routing' })).includes('Routing is off: nothing is classified or recorded.')).toBe(true)
})

// ---------------------------------------------------------------- context, handoffs, preflight (round 5)

const TOKEN = `ghp_${'a1B2c3D4e5'.repeat(4)}`
const LEAKY = `# Handoff: deploy\n\n## Goal\nShip the fix in src/a.ts.\n\n## Next steps\nPush with ${TOKEN} and password: hunter-two.`

test('a credential in a handoff is taken out before it is shown, stored or written to a file (05.05)', async ($, on) => {
  const files = new Map<string, string>()
  const store = new Map<string, unknown>()
  const { clock } = world(on, files, {}, { store })
  on('model.fork', () => ({ value: { isAnswered: true as const, text: LEAKY, usage: { input_tokens: 10, output_tokens: 100, cache_read_input_tokens: 5_000, cache_creation_input_tokens: 0 } } }))
  on('session.messages', () => ({ value: [] }))
  on('session.cwd', () => ({ value: '/work/app' }))
  on('ui.close', () => ({ value: undefined }))

  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  await $.command.run({ ...COMMAND, command: 'handoff', args: '' })
  await clock.advance(10)
  const ho = await $.ui.mount({ ...pane, requestId: 'usage-pro-handoff', props: { ...pane.props, title: 'Handoff' }, surface: 'desktop' })
  await ho.press({ key: 'ho-confirm' })
  await clock.advance(10)
  expect((await ho.find({ text: /^2 likely credentials were taken out of this handoff before it was saved\./ })) !== undefined).toBe(true)
  await ho.unmount()

  const everything = JSON.stringify([...store.entries()]) + [...files.values()].join('\n')
  expect(everything.includes(TOKEN) || everything.includes('hunter-two')).toBe(false)
  expect((store.get('handoff:/work/app') as { text: string }).text.includes('Push with [redacted GitHub token] and password: [redacted secret value]')).toBe(true)
  expect([...files.entries()].some(([path, text]) => path.includes('/handoffs/') && text.includes('[redacted GitHub token]'))).toBe(true)
  // The list of handoffs holds when, where and how good: never the text.
  const [entry] = store.get('handoffs') as Record<string, unknown>[]
  expect(entry?.project).toBe('app')
  expect(entry?.redacted).toBe(2)
  expect('text' in (entry ?? {})).toBe(false)
  expect(String(entry?.cwd).includes('work')).toBe(false)
})

test(
  'Usage Pilot Pro context reports: the handoff check, its history, the context budget, a prompt before it is sent, and templates',
  { options: { edition: 'pro', contextBudgetTokens: 150_000, handoffTemplate: 'Goal, State, Next steps' } },
  async ($, on) => {
    const store = new Map<string, unknown>()
    const reading = { tokens: 100_000, weekly: 10, resetsAt: NOW + 5 * 24 * HOUR }
    const { clock, toasts } = world(on, new Map(), {}, { store, usage: () => reading })
    const asked: string[] = []
    on('model.fork', (_, e) => {
      asked.push(JSON.stringify(e))

      return { value: { isAnswered: true as const, text: LEAKY, usage: { input_tokens: 10, output_tokens: 100, cache_read_input_tokens: 5_000, cache_creation_input_tokens: 0 } } }
    })
    on('session.messages', () => ({ value: [] }))
    on('session.cwd', () => ({ value: '/work/app' }))
    on('ui.close', () => ({ value: undefined }))
    const fills: string[] = []
    on('prompt.fill', (_, e) => {
      fills.push(e.text)

      return { isFilled: true }
    })
    const pro = async (args: string) => said(await $.command.run({ ...COMMAND, command: 'usage-pro', args }))

    await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
    await clock.advance(3_500)
    expect((await pro('handoffs')).trim()).toBe('- No handoff has been written yet.')
    expect((await pro('compactions')).trim()).toBe('- No compaction has happened in this chat.')
    expect((await pro('preflight')).includes('Preflight has 0 estimates with a known outcome')).toBe(true)

    // The context is under the budget: nothing said. Then it passes it: said once.
    expect(toasts.some(t => t.startsWith('Context budget passed'))).toBe(false)
    reading.tokens = 200_000
    await clock.advance(20_000)
    await clock.advance(20_000)
    expect(toasts.filter(t => t.startsWith('Context budget passed: this chat is at 200k tokens, over your 150k.')).length).toBe(1)
    const ways = await pro('context')
    expect(ways.includes('from 200k tokens now:') && ways.includes('**hand off**: about $')).toBe(true)
    expect(ways.includes('Context growth: needs four finished turns in this chat first.')).toBe(true)

    await $.command.run({ ...COMMAND, command: 'handoff', args: '' })
    await clock.advance(10)
    const ho = await $.ui.mount({ ...pane, requestId: 'usage-pro-handoff', props: { ...pane.props, title: 'Handoff' }, surface: 'desktop' })
    await ho.press({ key: 'ho-confirm' })
    await clock.advance(10)
    // The person's own sections went into the request, and the check names what the answer lacks.
    expect(asked.join('').includes('Use exactly these sections, in this order, instead of the ones above:\\n## Goal\\n## State\\n## Next steps')).toBe(true)
    expect((await ho.find({ text: /Handoff check: \d+ of 100\./ })) !== undefined).toBe(true)
    expect((await ho.find({ text: /Missing: decisions made, the current state, files changed, open questions\./ })) !== undefined).toBe(true)
    await ho.unmount()
    const listed = await pro('handoffs')
    expect(/· app · \d+ characters · check \d+\/100 · 2 redacted · from chat .* · not picked up yet/.test(listed)).toBe(true)
    expect(listed.includes('Ship the fix')).toBe(false)
    expect((await pro('handoffs clear')).includes('The list of handoffs is cleared.')).toBe(true)
    expect(store.has('handoffs')).toBe(false)

    const looked = await pro('prompt fix it')
    expect(looked.includes('About 2 tokens (2 words, 6 characters).')).toBe(true)
    expect(looked.includes('Open: What exactly is "it"? Name the file, function or behaviour.')).toBe(true)
    expect(looked.includes('This prompt reads as one task: nothing to split.')).toBe(true)

    expect((await pro('template')).includes('No prompt template is saved.')).toBe(true)
    expect((await pro(`template save review Review the diff with token=${TOKEN}`)).startsWith('Saved the template "review". 1 likely credential was taken out of it.')).toBe(true)
    expect(JSON.stringify(store.get('templates')).includes(TOKEN)).toBe(false)
    expect((await pro('template')).includes('review: Review the diff with token=[redacted')).toBe(true)
    await pro('template use review')
    expect(fills.at(-1)?.startsWith('Review the diff with token=[redacted')).toBe(true)
    expect((await pro('template delete review')).includes('Deleted the template "review".')).toBe(true)
    expect(store.get('templates')).toEqual({})
  },
)

// ---------------------------------------------------------------- analytics (round 6)

function trackedChat($: Engine, on: On) {
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.step', async function* (_, e) {
    return { turnId: e.turnId, index: e.index, answer: 'ok', toolUses: [], stopReason: 'end_turn' as const, usage: { model: e.model, input_tokens: 100, output_tokens: 400, cache_read_input_tokens: 50_000, cache_creation_input_tokens: 0 } }
  })
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('tool.call', (_, e) => (e.tool === 'mcp__drive__broken' ? { isError: true as const, result: 'no such file' } : { result: 'x'.repeat(8_000) }) as never)
  on('agent.spawn', () => ({ model: 'claude-haiku-5-5', agentId: 'agent-1' }))

  return async (n: number) => {
    const turnId = `t${n}`
    await $.turn.start({ text: 'hi', turnId })
    const main = $.turn.step({ turnId, index: 0, model: 'claude-opus-5-5', messageCount: 1 })
    for await (const _ of main) void _
    await main.result
    await $.agent.spawn({ tool_use_id: `spawn-${n}`, prompt: 'look around', description: 'look', subagentType: 'Explore', provider: { kind: 'engine' }, parentModel: 'claude-opus-5-5', background: false, fork: false } as never)
    const sub = $.turn.step({ turnId, index: 1, model: 'claude-haiku-5-5', messageCount: 1, agentId: 'agent-1' })
    for await (const _ of sub) void _
    await sub.result
    for (const [id, tool, path] of [['c1', 'mcp__drive__search', '/work/app/SECRET.ts'], ['c2', 'mcp__drive__search', '/work/app/SECRET.ts'], ['c3', 'mcp__drive__broken', '/x']] as const) {
      await $.tool.call({ tool, tool_use_id: `${id}-${n}`, path } as never)
    }
    await $.turn.complete({ answer: 'ok', durationMs: 1_000, isAborted: false, turnId, reason: 'answer' })
  }
}

test(
  'Usage Pilot Pro analytics: requests, tools, subagents and a range of the transcripts, kept as numbers and names only (06.01–06.32)',
  { options: { edition: 'pro', dashboard: 'tools, nope' } },
  async ($, on) => {
    const store = new Map<string, unknown>()
    const files = new Map([[TRANSCRIPT, [reply('a', NOW - HOUR, 200_000), reply('b', NOW - HOUR / 2, 50_000), ''].join('\n')]])
    const { clock } = world(on, files, {}, { store })
    const turn = trackedChat($, on)
    const pro = async (args: string) => said(await $.command.run({ ...COMMAND, command: 'usage-pro', args }))

    await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
    await clock.advance(3_500)
    await clock.advance(100)
    expect((await pro('tools')).trim()).toBe('- No tool call has been seen in this chat.')
    await turn(1)

    const asked = await pro('requests')
    expect(asked.includes('**2 requests** (no filter)')).toBe(true)
    expect(asked.includes('· Opus 5.5 · main ·') && asked.includes('· Haiku 5.5 · Explore ·')).toBe(true)
    expect((await pro('requests model=haiku')).includes('**1 request** (model haiku)')).toBe(true)
    expect((await pro('requests nope')).trim()).toBe('- "nope" is not a filter: use name=value')
    const agents = await pro('subagents')
    expect(agents.includes('Main chat: 1 requests') && agents.includes('Explore: 1 agent, 1 requests')).toBe(true)
    expect(agents.includes('└ Explore (Haiku 5.5): 1 requests')).toBe(true)
    expect((await pro('thinking')).includes('none has reported any in this chat')).toBe(true)
    const tools = await pro('tools')
    expect(tools.includes('3 tool calls, 1 failed')).toBe(true)
    expect(tools.includes('mcp__drive__search: 2 calls, 1 repeated')).toBe(true)
    expect((await pro('mcp')).includes('drive: 3 calls, 1 failed')).toBe(true)
    expect((await pro('retries')).includes('1 calls repeated an earlier call with the same input (1 distinct)')).toBe(true)
    expect((await pro('replay')).includes('· turn done: 1 request, ')).toBe(true)
    expect((await pro('system')).includes('The system prompt has not been composed')).toBe(true)
    expect((await pro('activity')).includes(': active ')).toBe(true)
    expect((await pro('latency')).includes('Latency needs five timed requests: 0 so far.')).toBe(true)
    expect((await pro('success')).includes('Tasks you rated: 0 good, 0 bad.')).toBe(true)
    expect((await pro('score')).includes('An efficiency score needs five requests in this chat: 2 so far.')).toBe(true)
    expect((await pro('heatmap')).includes('By hour of the day, 00 to 23:')).toBe(true)
    expect((await pro('baseline')).includes('A baseline needs seven earlier days with usage')).toBe(true)

    // What is kept across chats: numbers and a model name. No tool input, no path, no subagent id.
    const kept = store.get('reqlog') as Record<string, unknown>[]
    expect(kept.length).toBe(2)
    expect(Object.keys(kept[0] ?? {}).sort()).toEqual(['at', 'in', 'model', 'ms', 'out', 'read', 's', 'usd', 'write'])
    expect(kept[1]?.agent).toBe('subagent')
    expect(JSON.stringify([...store.entries()]).includes('SECRET')).toBe(false)

    // The transcripts over a range: $5.00 of output today, in one chat.
    const all = await pro('query range=today')
    expect(all.includes('$5.00 · 2 requests · 250k tokens written') && all.includes('Project app: $5.00 · 2 requests')).toBe(true)
    expect((await pro('query model=fable')).trim()).toBe('- No usage matches (model fable).')
    expect((await pro('query range=soon')).includes('"soon" is no range')).toBe(true)

    // An export is shown first, with project names hashed, and written only on "save".
    const before = files.size
    const preview = await pro('export csv by=project range=today')
    expect(preview.startsWith('**Preview** (') && preview.includes('project,req,input,output,cacheRead,write5m,write1h,usd')).toBe(true)
    expect(/\nproject-[0-9a-z]+,2,0,250000,0,0,0,5\n/.test(preview) && preview.includes('Project names are left out: add names=yes to include them.')).toBe(true)
    expect(files.size).toBe(before)
    expect((await pro('export csv by=project range=today save')).startsWith('Saved exactly what the preview shows to /home/me/.claude/usage-pro/exports/export-')).toBe(true)
    const [, written = ''] = [...files.entries()].find(([path]) => path.includes('/usage-pro/exports/')) ?? []
    expect(written.split('\n')[0]).toBe('project,req,input,output,cacheRead,write5m,write1h,usd')
    expect(written.includes('app')).toBe(false)
    const report = await pro('report total projects range=today')
    expect(report.includes('# Usage report: ') && report.includes('| Project 1 | $5.00 | 2 | 250k |') && !report.includes('| app |')).toBe(true)
    expect((await pro('report total projects range=today names=yes')).includes('| app | $5.00 | 2 | 250k |')).toBe(true)
    expect((await pro('report prompts')).startsWith('Not a part of the report: prompts.')).toBe(true)

    const board = await pro('dashboard')
    expect(board.startsWith('**tools**\n- 3 tool calls, 1 failed') && board.endsWith('Not a report, and left out: nope.')).toBe(true)
    expect((await pro('requests clear')).startsWith('The kept requests are deleted.')).toBe(true)
    expect(store.has('reqlog')).toBe(false)
  },
)

test('Usage Pilot Lite keeps no request or tool log, and neither does Pro with the detail set to basic (06.33, 06.36)', { options: { edition: 'pro', tracking: 'basic' } }, async ($, on) => {
  const store = new Map<string, unknown>()
  const { clock } = world(on, new Map(), {}, { store })
  const turn = trackedChat($, on)

  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  await turn(1)
  expect(store.has('reqlog')).toBe(false)
  expect(said(await $.command.run({ ...COMMAND, command: 'usage-pro', args: 'tools' })).trim()).toBe('- No tool call has been seen in this chat.')
  // Light: the same chat, and still nothing kept.
  await $.command.run({ ...COMMAND, command: 'edition', args: 'light' })
  await turn(2)
  expect(store.has('reqlog')).toBe(false)
})

test('a periodic summary is written once for the week that ended, to a file on this computer (06.32)', { options: { edition: 'pro', periodicReport: 'weekly' } }, async ($, on) => {
  const store = new Map<string, unknown>()
  // NOW is a Wednesday: the week before ran Monday the 9th to Sunday the 15th.
  const lastWeek = NOW - 6 * 24 * HOUR
  const files = new Map([[TRANSCRIPT, [reply('a', lastWeek, 250_000), ''].join('\n')]])
  const { clock, toasts } = world(on, files, {}, { store })

  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  // The summary is made once the transcripts are read, a moment after the start.
  await clock.advance(3_500)
  await clock.advance(100)
  const made = [...files.entries()].filter(([path]) => path.includes('/usage-pro/reports/summary-w-'))
  expect(made.length).toBe(1)
  expect(made[0]?.[1].includes('**Total:** $5.00 over 1 requests, 1 days with usage.')).toBe(true)
  expect(toasts.filter(t => t.startsWith('Your weekly summary (')).length).toBe(1)
  expect(String(store.get('report-last')).startsWith('w-')).toBe(true)
  // The next chat that week makes no second one.
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_600)
  expect(toasts.filter(t => t.startsWith('Your weekly summary (')).length).toBe(1)
})

// ---------------------------------------------------------------- sync, accounts, backups (round 7)

test(
  'Usage Pilot Pro with a sync passphrase: the device file leaves encrypted, and the sync report says so (07.02, 07.05, 07.16)',
  { timeoutMs: 30_000, options: { edition: 'pro', syncFolder: '~/Drive/usage-pilot', deviceName: 'Desk', syncPassphrase: 'seven random words for the sync', deviceGroups: 'work=Desk', syncCategories: 'usage, prompts' } },
  async ($, on) => {
    const files = new Map([
      [TRANSCRIPT, [reply('a', NOW - HOUR, 200_000), ''].join('\n')],
      // The laptop has no passphrase yet: its file is still plain.
      [`${DRIVE}/usage-pilot-laptop.json`, JSON.stringify(LAPTOP)],
    ])
    const store = new Map<string, unknown>()
    const { clock } = world(on, files, {}, { store })
    const copied: string[] = []
    on('ui.copy', (_, e) => {
      copied.push(e.text)

      return { value: { isCopied: true as const } }
    })
    const pro = async (args: string) => said(await $.command.run({ ...COMMAND, command: 'usage-pro', args }))

    await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
    await clock.advance(3_500)
    await clock.advance(100)

    const [, mine = ''] = [...files.entries()].find(([path]) => path.startsWith(DRIVE) && !path.includes('laptop')) ?? []
    const env = JSON.parse(mine) as Record<string, unknown>
    expect(Object.keys(env).sort()).toEqual(['data', 'enc', 'id', 'iter', 'kdf', 'nonce', 'salt', 'v'])
    expect(mine.includes('Desk') || mine.includes('claude-opus') || mine.includes('parts')).toBe(false)
    // The passphrase itself is in no file and in no stored value.
    expect((JSON.stringify([...store.entries()]) + [...files.values()].join('')).includes('seven random words')).toBe(false)

    const report = await pro('sync')
    expect(report.includes("Encryption: on. This device's file is encrypted before it leaves")).toBe(true)
    expect(report.includes('Desk (this device): fresh')).toBe(true)
    expect(report.includes('Laptop: recent, published 1h 00m ago') && report.includes('its file is not encrypted yet: set the passphrase there')).toBe(true)
    expect(report.includes('Shared from this device: usage.')).toBe(true)
    // The plain laptop file is still counted: both devices show.
    expect(said(await $.command.run({ ...COMMAND, command: 'devices', args: '' })).startsWith('2 devices today: Desk (this) $4.00 · Laptop $2.00')).toBe(true)
    expect((await pro('devices')).includes('work (1 device: Desk): today $4.00')).toBe(true)

    // A suggested passphrase goes to the clipboard and is not in the answer, which stays in the transcript.
    const told = await pro('sync passphrase')
    expect(copied.length).toBe(1)
    expect(/^([a-z]{4}-){6}[a-z]{4}$/.test(copied[0] ?? '')).toBe(true)
    expect(told.includes(copied[0] ?? 'x')).toBe(false)
    expect(told.startsWith('A passphrase of seven words (about 62 bits) is on your clipboard.')).toBe(true)
    expect((await pro('sync settings')).startsWith('No other device shares its settings.')).toBe(true)
  },
)

test('usage is told apart by account as a short hash of its id, and a backup can be written, checked and taken back (07.12, 07.15, 07.25)', { options: { edition: 'pro' } }, async ($, on) => {
  const files = new Map([[TRANSCRIPT, [reply('a', NOW - HOUR, 200_000), ''].join('\n')]])
  const store = new Map<string, unknown>([['handoff:/work/app', { text: 'Where the rename stood.', at: NOW - HOUR, cwd: '/work/app' }]])
  const { clock } = world(on, files, {}, { store })
  on('session.identity', () => ({ value: { kind: 'claude.ai', accountId: '0b7e-account-uuid', email: 'ann@example.test', isVerified: true } }))
  const turn = trackedChat($, on)
  const pro = async (args: string) => said(await $.command.run({ ...COMMAND, command: 'usage-pro', args }))

  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  await clock.advance(100)
  await turn(1)

  // Two requests counted under the account: by a hash, never its id or the address.
  const accounts = store.get('accounts') as Record<string, { req: number; usd: number }>
  const [key = ''] = Object.keys(accounts)
  expect(/^[a-z0-9]{8}$/.test(key)).toBe(true)
  expect(accounts[key]?.req).toBe(2)
  const everything = () => JSON.stringify([...store.entries()]) + [...files.values()].join('')
  expect(everything().includes('0b7e-account-uuid') || everything().includes('ann@example.test')).toBe(false)
  expect((await pro('accounts')).includes(`account ${key.slice(0, 4)} (signed in now): this month `)).toBe(true)
  expect((await pro('account name Work <b>')).includes('Work b (signed in now)')).toBe(true)
  expect((await pro('account plan 100')).includes('plan $100.0 a month')).toBe(true)
  expect((await pro('account plan lots')).startsWith("Give the plan's monthly price as a number")).toBe(true)

  const storage = await pro('storage')
  expect(/This plugin keeps .* characters on this computer, \d+% of the 4\.19M the app allows a plugin\./.test(storage)).toBe(true)
  expect(storage.includes('/work/app')).toBe(false)

  // A backup is described first; "save" writes it, without the handoff text unless asked.
  const offered = await pro('backup')
  expect(offered.startsWith('A backup would hold ') && offered.includes('Not in it: settings, the sync link and passphrase, this device\'s identity, and what you wrote')).toBe(true)
  expect([...files.keys()].some(path => path.includes('/usage-pro/backups/'))).toBe(false)
  expect((await pro('backup save encrypt')).startsWith('Encrypting a backup needs the setting "Sync passphrase"')).toBe(true)
  expect((await pro('backup save')).startsWith('Wrote a backup of ')).toBe(true)
  const [path = '', text = ''] = [...files.entries()].find(([name]) => name.includes('/usage-pro/backups/backup-')) ?? []
  const backup = JSON.parse(text) as { kind: string; sum: string; keys: Record<string, unknown> }
  expect(backup.kind).toBe('usage-pro-backup')
  expect(/^[0-9a-f]{64}$/.test(backup.sum)).toBe(true)
  expect(Object.keys(backup.keys).some(k => /^(device|prefs|sync-link|handoff:)/.test(k))).toBe(false)
  expect(text.includes('Where the rename stood')).toBe(false)
  expect('accounts' in backup.keys && 'scan-v1' in backup.keys).toBe(true)

  // Nothing changed since: nothing to restore. Then the accounts are lost, and the backup brings them back.
  expect((await pro(`restore ${path}`)).includes('Everything in it is already here: nothing to restore.')).toBe(true)
  store.set('accounts', {})
  const plan = await pro(`restore ${path}`)
  expect(plan.includes('its checksum holds') && plan.includes('Would replace 1 entry: accounts.') && plan.endsWith(`/usage-pro restore ${path} apply does it.`)).toBe(true)
  expect(store.get('accounts')).toEqual({})
  expect((await pro(`restore ${path} apply`)).startsWith('Restored 1 entry from ')).toBe(true)
  expect((store.get('accounts') as Record<string, { req: number }>)[key]?.req).toBe(2)
  expect([...files.keys()].some(name => name.includes('/usage-pro/backups/before-restore-'))).toBe(true)

  // A file that was changed after it was written restores nothing; neither does one that is no backup.
  files.set('/home/me/bent.json', text.replace('"req":2', '"req":9999'))
  expect((await pro('restore /home/me/bent.json apply')).includes('The checksum does not match')).toBe(true)
  expect((store.get('accounts') as Record<string, { req: number }>)[key]?.req).toBe(2)
  files.set('/home/me/other.json', '{"kind":"something else"}')
  expect(await pro('restore /home/me/other.json')).toBe('Nothing restored: that file is not a backup of this plugin.')
  expect(await pro('restore backup.json')).toBe('Name the backup file with its full path: /usage-pro restore <file>.')
})

// ---------------------------------------------------------------- interface (round 8)

const bandText = async ($: Engine) => {
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  const texts = (await ui.findAll({ type: 'Text' })).map(t => t.text).join(' ')
  const buttons = (await ui.findAll({ type: 'Button' })).map(b => b.props.label)
  await ui.unmount()

  return { texts, buttons }
}

test(
  'the bar follows the settings: your items in your order, no colour with signs instead, and German from the system once the language is auto (08.01, 08.10, 08.25)',
  { options: { bandItems: 'cache, ctx, session, weather', palette: 'mono', hotkeys: 'stats=s', language: 'auto' } },
  async ($, on) => {
    const reading = { tokens: 950_000, weekly: 95, resetsAt: NOW + 5 * 24 * HOUR }
    const { clock, toasts } = world(on, new Map(), { LANG: 'de_CH.UTF-8' }, { usage: () => reading })
    await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
    await clock.advance(3_500)

    const band = await bandText($)
    // Cache first, then the context with its sign for a level over 90%, then the session, in German; the limits were not asked for.
    expect(/^Cache – · Kontext 95%!! · Sitzung \$0/.test(band.texts)).toBe(true)
    expect(band.texts.includes('7d')).toBe(false)
    expect(band.buttons).toEqual(['Vorab-Check', 'Übergabe', 'Statistik'])
    expect(toasts.some(t => t.startsWith('Usage bar settings: "weather" is nothing the bar can show'))).toBe(true)
    const help = said(await $.command.run({ ...COMMAND, command: 'usage-help', args: '' }))
    expect(help.startsWith('**Usage Pilot Lite Hilfe**') && help.includes('/usage-help glossary: was jede Kennzahl bedeutet') && help.includes('Die Pro-Berichte sind vorerst englisch.')).toBe(true)
    expect(said(await $.command.run({ ...COMMAND, command: 'usage-help', args: 'explain Kaltstart' })).startsWith('**Kaltstart**: ')).toBe(true)
  },
)

test('the compact bar is the figures and one button, and English is the language where the system names none this plugin speaks', { options: { bandMode: 'compact' } }, async ($, on) => {
  const { clock } = world(on, new Map(), { LANG: 'fr_FR.UTF-8' })
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  const band = await bandText($)
  expect(/^ctx .* · 5h 40% · cache –$/.test(band.texts.trim())).toBe(true)
  expect(band.buttons).toEqual(['Stats'])
})

test('setup is short, can be skipped, and its quick path sets the edition and a budget and nothing else (08.22)', async ($, on) => {
  const store = new Map<string, unknown>()
  const { clock, commands } = world(on, new Map(), {}, { store })
  const set: [string, unknown][] = []
  on('config.set', (_, e) => {
    set.push([e.key, e.value])

    return { value: e.value }
  })
  const setup = async (args: string) => said(await $.command.run({ ...COMMAND, command: 'usage-setup', args }))

  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  expect(commands.includes('usage-setup')).toBe(true)
  expect((await setup('')).startsWith('- **Setup** (Usage Pilot Lite is running, no budget set)')).toBe(true)
  expect((await setup('advanced')).includes('Keep-warm: pings that keep the cache alive while you are away. Off.')).toBe(true)
  expect((await setup('quick edition=max')).includes('"edition=max" is not understood')).toBe(true)
  expect(set).toEqual([])
  expect((await setup('quick edition=pro budget=50')).startsWith('Done: Usage Pilot Pro is running; the monthly budget is $50.0 (a warning, never a block).')).toBe(true)
  expect(set).toEqual([['usage-pro.monthlyBudgetUsd', 50]])
  expect(commands.includes('usage-pro')).toBe(true)
  expect(typeof store.get('setup-done')).toBe('number')
  expect((await setup('skip')).startsWith('Setup closed. Nothing was changed.')).toBe(true)
})

test(
  'Usage Pilot Pro shows where a setting comes from, lets one chat differ, finds things by a word, and says what runs (08.07, 08.08, 08.13, 08.32)',
  { options: { edition: 'pro', monthlyBudgetUsd: 50, keepWarm: false } },
  async ($, on) => {
    const store = new Map<string, unknown>()
    const files = new Map([[TRANSCRIPT, [reply('a', NOW - HOUR, 200_000), ''].join('\n')]])
    // A small manifest stands in for the plugin's own: the names and defaults of four settings.
    const manifest = JSON.stringify({
      version: '2.0.0',
      userConfig: {
        monthlyBudgetUsd: { title: 'Monthly budget', description: 'A warning in API prices.', default: 0 },
        keepWarm: { title: 'Keep the cache warm', description: 'Pings while you are away.', default: false },
        syncToken: { title: 'Sync token', description: 'A GitHub token.', sensitive: true },
        syncPassphrase: { title: 'Sync passphrase', description: 'Encrypts what this device publishes.', sensitive: true },
      },
    })
    const { clock } = world(on, files, {}, { store, manifest })
    on('config.list', () => ({ value: [{ key: 'usage-pro.monthlyBudgetUsd', value: 50 }, { key: 'usage-pro.syncToken', value: 'ghp_secretsecretsecretsecretsecret' }, { key: 'other.x', value: 1 }] }) as never)
    const set: [string, unknown][] = []
    on('config.set', (_, e) => {
      set.push([e.key, e.value])

      return { value: e.value }
    })
    const pro = async (args: string) => said(await $.command.run({ ...COMMAND, command: 'usage-pro', args }))
    const profile = async (args: string) => said(await $.command.run({ ...COMMAND, command: 'usage-profile', args }))

    await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
    await clock.advance(3_500)
    await clock.advance(100)

    const settings = await pro('settings')
    expect(settings.includes('Monthly budget') && settings.includes('(monthlyBudgetUsd): 50 · default 0')).toBe(true)
    expect(settings.includes('ghp_')).toBe(false)
    expect(settings.includes('Keep-warm: off · from the plugin setting') && settings.includes('Language: en · from the plugin setting')).toBe(true)
    expect((await pro('settings passphrase')).includes('**Sync passphrase** (syncPassphrase): not set · default · Encrypts what this device publishes.')).toBe(true)

    // One chat differs: keep-warm on here, and notices held back here. Neither touches the setting.
    expect((await pro('chat keepwarm on')).includes('Keep-warm in this chat: on, for this chat only.')).toBe(true)
    expect((await pro('settings')).includes('Keep-warm: on · from this chat')).toBe(true)
    expect((await pro('status')).includes('Keep-warm: on, smart (set for this chat), 0 pings so far')).toBe(true)
    expect((await pro('chat quiet on')).includes('Notices in this chat: held back')).toBe(true)
    expect((await pro('chat nonsense')).startsWith('Usage: /usage-pro chat keepwarm on|off')).toBe(true)
    expect((await pro('chat reset')).includes('Keep-warm in this chat: as set (off).')).toBe(true)
    expect(set).toEqual([])
    expect((store.get('prefs') as { prefs: { keepWarm: boolean } }).prefs.keepWarm).toBe(false)
    // /keepwarm is the switch for everything: it ends this chat's own setting, which would otherwise outrank it unseen.
    await pro('chat keepwarm on')
    expect(said(await $.command.run({ ...COMMAND, command: 'keepwarm', args: 'status' })).startsWith('Keep-warm is on (set for this chat).')).toBe(true)
    expect(said(await $.command.run({ ...COMMAND, command: 'keepwarm', args: 'off' })).startsWith('Keep-warm off.')).toBe(true)
    expect((await pro('status')).includes('set for this chat')).toBe(false)
    await pro('progress set 5')
    expect((await pro('progress done abc')).startsWith('Usage: /usage-pro progress')).toBe(true)
    expect((await pro('learning reset constructor')).includes('is deleted')).toBe(false)

    const found = await pro('search budget')
    expect(found.includes('setting · **Monthly budget**') && found.includes('report · **budgets**')).toBe(true)
    expect((await pro('search app')).includes('project · **app**: $4.00 over 1 requests · /usage-pro query project=app')).toBe(true)
    const status = await pro('status')
    expect(status.includes('Usage Pilot Pro · idle') && status.includes('Device sync: off') && status.includes('Routing: off')).toBe(true)
    const fresh = await pro('freshness')
    expect(fresh.includes('Usage history: current, ') && fresh.includes('· measured · from transcripts') && fresh.includes('Other devices: missing · sync is off')).toBe(true)
    expect((await pro('dashboard auto')).startsWith('**pace** (shown because nothing stands out: the plain pace)')).toBe(true)

    // A named profile, and a reset that is shown first and keeps what was there in a file.
    expect((await profile('save Work Laptop')).startsWith('Saved the settings as they are now as "work".')).toBe(true)
    expect(await profile('list')).toBe('Named profiles: work. /usage-profile use <name> shows what one would change.')
    expect((await profile('use work')).includes('matches the settings here') || (await profile('use work')).includes('would change')).toBe(true)
    const plan = await profile('reset')
    expect(plan.includes('A reset would set 1 setting back:') && plan.includes('monthlyBudgetUsd: 50 → 0') && plan.endsWith('/usage-profile reset apply does it.')).toBe(true)
    expect(set).toEqual([])
    expect((await profile('reset apply')).startsWith('Reset 1 setting to the default. The ones from before are in /home/me/.claude/usage-pro/profile-before-reset-')).toBe(true)
    expect(set).toEqual([['usage-pro.monthlyBudgetUsd', 0]])
    expect((await profile('delete work')).startsWith('Deleted the profile "work".')).toBe(true)
  },
)

// ---------------------------------------------------------------- safety, rules, other providers (rounds 9 and 10)

test(
  'safe mode keeps the usage views and holds everything that acts by itself, and says so (09.23)',
  { options: { edition: 'pro', safeMode: true, syncFolder: '~/Drive/usage-pilot', keepWarm: true, autopilot: 'apply' } },
  async ($, on) => {
    const store = new Map<string, unknown>()
    const files = new Map([[TRANSCRIPT, [reply('a', NOW - HOUR, 200_000), ''].join('\n')]])
    const { clock, toasts } = world(on, files, {}, { store })
    const turn = trackedChat($, on)
    const pro = async (args: string) => said(await $.command.run({ ...COMMAND, command: 'usage-pro', args }))

    await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
    await clock.advance(3_500)
    await clock.advance(100)
    await turn(1)
    await clock.advance(20 * 60_000)

    expect(toasts.filter(t => t.startsWith('Safe mode is on: the usage views work')).length).toBe(1)
    // The history is read and shown; nothing was published, pinged or logged per request.
    expect(said(await $.command.run({ ...COMMAND, command: 'tokens', args: '' })).length > 0).toBe(true)
    expect([...files.keys()].some(path => path.startsWith(DRIVE))).toBe(false)
    expect(store.has('reqlog')).toBe(false)
    expect((await pro('tools')).trim()).toBe('- No tool call has been seen in this chat.')
    expect((await pro('capabilities')).includes('Safe mode: on.')).toBe(true)
  },
)

test('three starts that never finished turn safe mode on by themselves, and the next start that finishes turns it off', { options: { edition: 'pro' } }, async ($, on) => {
  const store = new Map<string, unknown>([['boot', { fails: 3 }]])
  const { clock, toasts } = world(on, new Map([[TRANSCRIPT, [reply('a', NOW - HOUR, 200_000), ''].join('\n')]]), {}, { store })
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  expect(toasts.some(t => t.startsWith('Safe mode is on, because the last starts did not finish'))).toBe(true)
  expect((store.get('boot') as { fails: number; pendingAt?: number }).pendingAt).toBe(NOW)
  await clock.advance(3_500)
  await clock.advance(100)
  // The transcripts were read: this start finished.
  expect(store.get('boot')).toEqual({ fails: 0 })
  // A start that was begun and left for longer than two minutes counts as failed; one begun a moment ago does not.
  store.set('boot', { fails: 1, pendingAt: NOW - 10 * 60_000 })
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  expect((store.get('boot') as { fails: number }).fails).toBe(2)
})

test(
  'a sync that cannot land its write gives up after three tries without taking the usage views with it, and leaves one line in the log (09.19, 09.20, 09.21, 09.37)',
  { options: { edition: 'pro', syncFolder: '~/Drive/usage-pilot', deviceName: 'Desk' } },
  async ($, on) => {
    const store = new Map<string, unknown>()
    const files = new Map([[TRANSCRIPT, [reply('a', NOW - HOUR, 200_000), ''].join('\n')]])
    const { clock } = world(on, files, {}, { store, missWrites: path => path.startsWith(DRIVE) })
    await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
    await clock.advance(3_500)
    await clock.advance(100)

    const told = said(await $.command.run({ ...COMMAND, command: 'devices', args: '' }))
    expect(told.startsWith('1 device today: Desk (this) $4.00') && told.includes('Device sync failed: ')).toBe(true)
    const log = store.get('log') as { area: string; code: string; msg: string; level: string }[]
    expect(log.length).toBe(1)
    // Trying again can help here, so it is a warning and not an error; the message names no folder.
    expect([log[0]?.area, log[0]?.code, log[0]?.level]).toEqual(['sync', 'transient', 'warn'])
    expect(log[0]?.msg).toBe('the device file was changed by another session while this one wrote')
    expect([...files.keys()].some(path => path.startsWith(DRIVE))).toBe(false)
    const shown = said(await $.command.run({ ...COMMAND, command: 'usage-diagnostics', args: 'log' }))
    expect(shown.includes('· warn · sync/transient · ') && shown.includes('The newest 1 of 1 kept (100 at most)')).toBe(true)
    // The next try waits longer, and says so.
    const sync = said(await $.command.run({ ...COMMAND, command: 'usage-pro', args: 'sync' }))
    expect(sync.includes('Last error: the device file was changed by another session while this one wrote.') && /next in about (29|30)m/.test(sync)).toBe(true)
    // The same failure again soon after is not logged a second time, so a failing timer cannot fill the log.
    await $.command.run({ ...COMMAND, command: 'devices', args: 'sync' })
    await clock.advance(100)
    expect((store.get('log') as unknown[]).length).toBe(1)
    expect(said(await $.command.run({ ...COMMAND, command: 'usage-diagnostics', args: 'log clear' }))).toBe('The log is empty.')
    expect(store.has('log')).toBe(false)
  },
)

test(
  'your own rules say their text once a chat while they hold, and an experiment runs only when named (10.07, 10.22, 10.23, 10.24)',
  { options: { edition: 'pro', ownMetrics: 'per_request = session_usd / requests', ownRules: 'when requests >= 2 say Two requests are in; when per_request > 99 say Never', lab: 'duplicates' } },
  async ($, on) => {
    const store = new Map<string, unknown>()
    const { clock, toasts } = world(on, new Map(), {}, { store })
    const turn = trackedChat($, on)
    const pro = async (args: string) => said(await $.command.run({ ...COMMAND, command: 'usage-pro', args }))
    on('prompt.submit', (_, e) => ({ text: e.text }) as never)

    await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
    await clock.advance(3_500)
    await turn(1)
    await turn(2)
    expect(toasts.filter(t => t === 'Your rule (requests >= 2): Two requests are in').length).toBe(1)
    expect(toasts.some(t => t.includes('Never'))).toBe(false)
    const rules = await pro('rules')
    expect(rules.includes('per_request = session_usd / requests → ') && rules.includes('when requests >= 2: holds now (4 >= 2) · says "Two requests are in"')).toBe(true)
    expect(rules.includes('when per_request > 99: does not hold now')).toBe(true)

    // The same long prompt twice, a minute apart: the second is called out, and only a fingerprint was kept.
    const text = 'Please rename the function parseRows to readRows in the scan module and update every caller of it'
    await $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } })
    expect(toasts.some(t => t.startsWith('This prompt looks like one from'))).toBe(false)
    await clock.advance(60_000)
    await $.prompt.submit({ text: `${text}!`, wait: false, origin: { kind: 'composer' } })
    expect(toasts.filter(t => t.startsWith('This prompt looks like one from 1m 00s ago.')).length).toBe(1)
    expect((store.get('tasks-seen') as unknown[]).length).toBe(2)
    expect(JSON.stringify([...store.entries()]).includes('parseRows')).toBe(false)
    expect((await pro('lab')).includes('duplicates: on')).toBe(true)
    expect((await pro('learning')).includes('Prompts seen: 2 fingerprints')).toBe(true)
    expect((await pro('learning reset prompts')).startsWith('Dropped what was learned about prompts.')).toBe(true)
    expect(store.has('tasks-seen')).toBe(false)
  },
)

const CODEX = '/home/me/.codex/sessions/2026/11/18/rollout-1.jsonl'
const codexLine = (id: string, input: number, cached: number, output: number, reasoning: number) =>
  JSON.stringify({ timestamp: new Date(NOW - 60_000).toISOString(), type: 'token_usage_record', payload: { response_id: id, model: 'gpt-x', usage: { input_tokens: input, cached_input_tokens: cached, cache_write_input_tokens: 0, output_tokens: output, reasoning_output_tokens: reasoning, total_tokens: input + output } } })

test('another tool\'s logs are read only when asked for, as token counts shown apart from Claude\'s (10.25)', { options: { edition: 'pro' } }, async ($, on) => {
  const secret = JSON.stringify({ timestamp: new Date(NOW).toISOString(), type: 'response_item', payload: { type: 'message', content: 'PRIVATE CHAT TEXT' } })
  const files = new Map([[CODEX, [codexLine('r1', 10_000, 9_000, 2_000, 500), secret, ''].join('\n')]])
  const store = new Map<string, unknown>()
  const { clock } = world(on, files, {}, { store })
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  // Off by default. The provider report offers explicit opt-in.
  const offered = said(await $.command.run({ ...COMMAND, command: 'usage-pro', args: 'providers' }))
  expect(offered.includes('Codex log reading is off. Set "Other providers" to codex or all')).toBe(true)
  expect(store.has('codex-v1')).toBe(false)
  expect(store.has('gemini-v1')).toBe(false)
})

test('with Codex turned on its usage shows apart, with no price guessed and nothing of a message kept (10.25)', { options: { edition: 'pro', otherProviders: 'codex' } }, async ($, on) => {
  const secret = JSON.stringify({ timestamp: new Date(NOW).toISOString(), type: 'response_item', payload: { type: 'message', content: 'PRIVATE CHAT TEXT' } })
  const files = new Map([[CODEX, [codexLine('r1', 10_000, 9_000, 2_000, 500), secret, ''].join('\n')]])
  const store = new Map<string, unknown>()
  const { clock } = world(on, files, {}, { store })
  const providers = async () => said(await $.command.run({ ...COMMAND, command: 'usage-pro', args: 'providers' }))
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)

  const first = await providers()
  expect(first.includes('**Codex** (read from its own logs on this computer; last used 2026-11-18)')).toBe(true)
  expect(first.includes('Today: 1 request · in 1.0k + 9.0k cached · out 1.5k + 500 reasoning')).toBe(true)
  expect(first.includes('No price is set for gpt-x, so tokens are shown and no cost')).toBe(true)
  expect(first.includes('none of this is added to your Claude limits, budgets or totals')).toBe(true)
  expect(JSON.stringify([...store.entries()]).includes('PRIVATE')).toBe(false)
  expect(JSON.stringify(store.get('codex-v1')).includes('.codex')).toBe(false)
  // The log grows by one response: reading on adds only that one.
  files.set(CODEX, `${files.get(CODEX) ?? ''}${codexLine('r2', 5_000, 0, 1_000, 0)}\n`)
  expect((await providers()).includes('Today: 2 requests · in 6.0k + 9.0k cached · out 2.5k + 500 reasoning')).toBe(true)
  // A longer file can also be a replacement. The old figures disappear.
  files.set(CODEX, `${' '.repeat(2_000)}\n${codexLine('r3', 3_000, 0, 2_000, 0)}\n`)
  expect((await providers()).includes('Today: 1 request · in 3.0k + 0 cached · out 2.0k + 0 reasoning')).toBe(true)
  // Claude's own totals hold none of it.
  expect(said(await $.command.run({ ...COMMAND, command: 'tokens', args: '' })).includes('gpt-x')).toBe(false)
})

test('the provider command finds configured Gemini and Codex homes and reads a selected ChatGPT export', { options: { edition: 'pro', otherProviders: 'all' } }, async ($, on) => {
  const message = { id: 'g1', type: 'gemini', timestamp: new Date(NOW).toISOString(), model: 'gemini-x', tokens: { input: 80, cached: 20, output: 15, thoughts: 10 }, content: 'PRIVATE GEMINI TEXT' }
  const chats = '/alternate/google/.gemini/tmp/app/chats'
  const exported = '/downloads/chatgpt  export'
  const conversation = JSON.stringify([{ current_node: 'selected', mapping: { selected: { message: { author: { role: 'assistant' }, create_time: NOW / 1000, content: 'PRIVATE CHATGPT TEXT' } } } }])
  const files = new Map([
    [CODEX.replace('/home/me/.codex', '/alternate/codex'), `${codexLine('r1', 1_000, 200, 100, 50)}\n`],
    [`${chats}/session-active.jsonl`, `${JSON.stringify(message)}\n`],
    [`${chats}/session-active.json`, JSON.stringify({ messages: [message] })],
    [`${exported}/conversations-000.json`, conversation],
    [`${exported}/conversations-001.json`, conversation],
    [`${exported}/profile.json`, 'PRIVATE CHATGPT PROFILE'],
  ])
  const store = new Map<string, unknown>()
  const { clock } = world(on, files, { CODEX_HOME: '/alternate/codex', GEMINI_CLI_HOME: '/alternate/google' }, { store })
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  const providers = async (args: string) => said(await $.command.run({ ...COMMAND, command: 'usage-pro', args: `providers ${args}` }))
  const gemini = await providers('gemini')
  expect(gemini.includes('**Gemini CLI**')).toBe(true)
  expect(gemini.includes('Today: 1 request · in 60 + 20 cached · out 15 + 10 reasoning')).toBe(true)
  expect(store.has('codex-v1')).toBe(false)
  expect((await providers('codex')).includes('Today: 1 request · in 800 + 200 cached · out 50 + 50 reasoning')).toBe(true)
  const exportedReport = await providers(`chatgpt "${exported}"`)
  expect(exportedReport.includes('Today: 1 visible assistant reply')).toBe(true)
  expect(exportedReport.includes('Tokens, costs and live account limits are unavailable')).toBe(true)
  expect(JSON.stringify([...store.entries()]).includes('PRIVATE')).toBe(false)
  expect(JSON.stringify([...store.entries()]).includes(exported)).toBe(false)
  expect(exportedReport.includes('PRIVATE')).toBe(false)
})

test('synced provider usage appears in the providers report and stays out of Claude CSV and totals', { options: { edition: 'pro', syncFolder: '~/Drive/usage-pilot' } }, async ($, on) => {
  const foreign = nextDoc(
    undefined,
    { id: 'external', name: 'External device', kind: 'device', os: 'macOS' },
    'external',
    fitPart({ models: ['gemini-x'], rows: [[H - 1, 0, 3, 5_000, 100_000, 10_000, 0, 0, 30_000_000]] }, NOW),
    NOW - HOUR,
    '1.0.0',
  )
  const files = new Map([
    [TRANSCRIPT, `${reply('a', NOW - HOUR, 50_000)}\n`],
    [`${DRIVE}/usage-pilot-laptop.json`, JSON.stringify(LAPTOP)],
    [`${DRIVE}/usage-pilot-external.json`, JSON.stringify({ ...foreign, extra: { provider: 'google' } })],
  ])
  const { clock } = world(on, files)
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  await clock.advance(100)
  const command = async (name: string, args: string) => said(await $.command.run({ ...COMMAND, command: name, args }))
  expect(await command('usage-pro', 'providers sync')).toContain('3 requests, 115k tokens, $30.0 reported')
  expect(await command('devices', '')).toContain('all $3.00')
  await command('tokens', 'export')
  const csv = [...files].find(([path]) => path.endsWith('.csv'))?.[1] ?? ''
  expect(csv.includes('claude-opus-5-5')).toBe(true)
  expect(csv.includes('gemini-x')).toBe(false)
})

test('notes, the task list, milestones and the what-ifs are yours to keep and to drop, and none of them sends anything (10.04–10.19)', { options: { edition: 'pro' } }, async ($, on) => {
  const store = new Map<string, unknown>()
  const reading = { tokens: 400_000, weekly: 85, resetsAt: NOW + 2 * HOUR }
  const { clock } = world(on, new Map(), {}, { store, usage: () => reading })
  const fills: string[] = []
  on('prompt.fill', (_, e) => {
    fills.push(e.text)

    return { isFilled: true }
  })
  on('session.cwd', () => ({ value: '/work/app' }))
  const pro = async (args: string) => said(await $.command.run({ ...COMMAND, command: 'usage-pro', args }))
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)

  expect((await pro('notes')).includes('No note is kept for app.')).toBe(true)
  expect(await pro(`note add Deploys use the token ghp_${'a1B2c3D4e5'.repeat(4)} src=README`)).toBe('Kept for app. 1 likely credential was taken out of it.')
  expect((await pro('notes')).includes('1. Deploys use the token [redacted GitHub token] (source: README) · 2026-11-18')).toBe(true)
  expect(JSON.stringify([...store.entries()]).includes('ghp_')).toBe(false)
  expect((await pro('note use')).startsWith('Put 1 note into the prompt.')).toBe(true)
  expect(fills.at(-1)?.startsWith('What is known about this project:\n- Deploys use the token [redacted')).toBe(true)
  expect(await pro('note delete 1')).toBe('Deleted note 1.')

  await pro('queue add write the changelog')
  expect(await pro('queue add !! fix the failing test')).toBe('Added. 2 on the list.')
  expect((await pro('queue')).includes('1. !! fix the failing test · added 2026-11-18')).toBe(true)
  expect((await pro('queue next')).startsWith('Put the first task into the prompt and took it off the list. 1 left.')).toBe(true)
  expect(fills.at(-1)).toBe('fix the failing test')
  expect(await pro('queue done 1')).toBe('Dropped task 1.')
  expect((await pro('queue')).includes('The task list is empty.')).toBe(true)

  expect((await pro('progress')).includes('No milestones are set for this task.')).toBe(true)
  expect((await pro('progress set 4')).includes('0 of 4 milestones done (0%)')).toBe(true)
  expect((await pro('progress done')).includes('1 of 4 milestones done (25%)')).toBe(true)
  expect((await pro('progress done 3')).includes('3 of 4 milestones done (75%)')).toBe(true)
  expect((await pro('progress nope')).startsWith('Usage: /usage-pro progress set')).toBe(true)

  // A context of 400k tokens and a weekly limit at 85%: each what-if says what it rests on.
  expect((await pro('where')).includes('Going on here: about ') && (await pro('where')).includes('Suggestion: ')).toBe(true)
  expect(/Weekly limit: 85% used, 15% room, resets in (1h 59m|2h 00m): a task of about 30% does not fit\./.test(await pro('when 30'))).toBe(true)
  expect((await pro('simulate 10m 10m')).includes('2 breaks (as you named them), 2 of them longer than the cache lives')).toBe(true)
  expect((await pro('simulate soon')).includes('"soon" is no length')).toBe(true)
  expect((await pro('backtest')).includes('No breaks to run')).toBe(true)
  expect((await pro('advise')).includes('Weekly limit is at 85%.')).toBe(true)
  expect((await pro('forecast')).includes('app: 0 days with usage in the last 30. A forecast needs five.')).toBe(true)
  expect((await pro('timing')).startsWith('This plugin is not timing its own work.')).toBe(true)
  expect((await pro('timing on')).startsWith('Timing its own work from now')).toBe(true)
  await clock.advance(20_000)
  expect((await pro('timing')).includes('the timer: ')).toBe(true)
  expect(await pro('timing off')).toBe('Timing stopped.')
})

test('a usage cache written by a newer version is copied to a file before this version starts its own (09.16)', async ($, on) => {
  const newer = { v: 3, shape: 'of the future', files: { a: { usd: 42 } } }
  const store = new Map<string, unknown>([['scan-v1', newer]])
  const files = new Map([[TRANSCRIPT, [reply('a', NOW - HOUR, 200_000), ''].join('\n')]])
  const { clock, toasts } = world(on, files, {}, { store })
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  await clock.advance(100)
  const [path = '', kept = ''] = [...files.entries()].find(([name]) => name.includes('/usage-pro/backups/usage-cache-v3-')) ?? []
  expect(path.startsWith('/home/me/.claude/usage-pro/backups/usage-cache-v3-')).toBe(true)
  expect(JSON.parse(kept)).toEqual(newer)
  expect(toasts.filter(t => t.startsWith('The usage history here was written by a newer version of this plugin. It was copied to ')).length).toBe(1)
  // This version then counts from the transcripts it can read.
  expect((store.get('scan-v1') as { v: number }).v).toBe(2)
})

test("this plugin's own commands are asked for at once, and the ones Usage Pilot has too a moment later, so the old tool keeps them while it is on", async ($, on) => {
  const { clock, commands } = world(on, new Map())
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  expect(commands.includes('usage-help') && commands.includes('usage-import') && commands.includes('edition')).toBe(true)
  expect(commands.some(name => ['tokens', 'devices', 'preflight', 'handoff', 'handoff-load', 'cache', 'keepwarm'].includes(name))).toBe(false)
  await clock.advance(300)
  expect(['tokens', 'devices', 'preflight', 'handoff', 'handoff-load', 'cache', 'keepwarm'].every(name => commands.includes(name))).toBe(true)
  // They answer whether or not this plugin holds the name.
  expect(said(await $.command.run({ ...COMMAND, command: 'cache', args: '' })).length > 0).toBe(true)
})

test('a look that finds the same limit figure is no new reading: the figures age, and a changed one starts the burn rate', { options: { edition: 'pro' } }, async ($, on) => {
  const reading = { tokens: 100_000, weekly: 40, resetsAt: NOW + 72 * HOUR }
  const { clock } = world(on, new Map(), {}, { usage: () => reading })
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  const pro = async (args: string) => said(await $.command.run({ ...COMMAND, command: 'usage-pro', args }))
  expect((await pro('freshness')).includes('Limits and context size: current')).toBe(true)
  // Twenty minutes of looking every ten seconds, with no request made: the reading is as old as that, and says so.
  await clock.advance(20 * 60_000)
  expect(/Limits and context size: stale, 20m[^\n]* old/.test(await pro('freshness'))).toBe(true)
  // A request raises the figure: that is a reading, and with the one from the start it makes a rate.
  reading.weekly = 44
  await clock.advance(30_000)
  expect((await pro('freshness')).includes('Limits and context size: current')).toBe(true)
  const stats = await $.ui.mount({ ...pane, surface: 'desktop' })
  expect((await stats.find({ text: /Burn rate ≈ 1[12]\.\d%\/h/ })) !== undefined).toBe(true)
  await stats.unmount()
})

test('a report named like something every object has is no report; parallel has its default; tools refuses a filter it cannot read', { options: { edition: 'pro' } }, async ($, on) => {
  const { clock } = world(on, new Map(), {}, {})
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  const pro = async (args: string) => said(await $.command.run({ ...COMMAND, command: 'usage-pro', args }))
  // "constructor" used to find a function where a report was looked up, and the command failed.
  for (const name of ['constructor', 'toString', '__proto__']) expect((await pro(name)).length > 0).toBe(true)
  expect((await pro('constructor')).includes('/usage-pro')).toBe(true)
  expect((await pro('parallel')).includes('3 subagents with about 30k tokens')).toBe(true)
  expect((await pro('tools range=2026-02-31')).includes('names a day the calendar does not have')).toBe(true)
  expect((await pro('tools model=opus')).includes('model= does not apply to this report')).toBe(true)
})

test(
  'other providers are read by themselves and shared with the devices; a plan and the offer on it are told (10.25)',
  { options: { edition: 'pro', syncFolder: '~/Drive/usage-pilot', otherProviders: 'codex', plans: 'Claude Pro=20, free until 2026-11-20; ChatGPT=20' }, timeoutMs: 60_000 },
  async ($, on) => {
    // The laptop read its own Codex logs and shares the numbers: 2 requests today.
    const laptop = { ...LAPTOP, extra: { providers: { codex: { at: NOW - HOUR, models: ['gpt-x'], rows: [[H - 1, 0, 2, 4_000, 500, 1_000, 0, 100, 0]] } } } }
    const files = new Map([
      [TRANSCRIPT, `${reply('a', NOW - HOUR, 50_000)}\n`],
      [CODEX, `${codexLine('r1', 10_000, 9_000, 2_000, 500)}\n`],
      [`${DRIVE}/usage-pilot-laptop.json`, JSON.stringify(laptop)],
    ])
    const store = new Map<string, unknown>()
    const { clock, toasts } = world(on, files, {}, { store })
    const pro = async (args: string) => said(await $.command.run({ ...COMMAND, command: 'usage-pro', args }))
    await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
    await clock.advance(3_500)
    // No command asked for it: the timer read the Codex log.
    for (let i = 0; i < 4; i++) await clock.advance(10_000)
    expect(store.has('codex-v1')).toBe(true)
    expect(JSON.stringify(store.get('codex-v1')).includes('.codex')).toBe(false)
    // An offer three days from its end is said, once.
    expect(toasts.filter(x => x.startsWith('Claude Pro is free for 3 more days (until 2026-11-20): after that it is $20 a period.')).length).toBe(1)

    const report = await pro('providers codex')
    expect(report.includes('**Codex** (read from its own logs on this computer and shared by Laptop; last used 2026-11-18)')).toBe(true)
    // This computer's one request and the laptop's two.
    expect(report.includes('Today: 3 requests · in 5.0k + 10k cached · out 2.0k + 600 reasoning')).toBe(true)
    expect(report.includes('Plan: **ChatGPT**: $20 a period.')).toBe(true)
    expect((await pro('plans')).includes('Together: $20 a period now, $40 a period once every offer has ended.')).toBe(true)
    expect((await pro('roi')).includes('Your plan costs nothing now')).toBe(true)

    // What this computer read goes into its own device file at the next sync: numbers and model names, no path.
    for (let i = 0; i < 40; i++) await clock.advance(10_000)
    const mine = [...files].find(([path, text]) => path.startsWith(`${DRIVE}/usage-pilot-`) && !path.endsWith('laptop.json') && text.includes('"providers"'))?.[1] ?? ''
    expect(mine.includes('"codex"')).toBe(true)
    expect(mine.includes('gpt-x')).toBe(true)
    expect(mine.includes('.codex') || mine.includes('rollout')).toBe(false)
    // Claude's totals hold none of it.
    expect(said(await $.command.run({ ...COMMAND, command: 'tokens', args: '' })).includes('gpt-x')).toBe(false)
  },
)

test('with log reading off here, what another device shared of a provider is still shown, and named as theirs', { options: { edition: 'pro', syncFolder: '~/Drive/usage-pilot' } }, async ($, on) => {
  const laptop = { ...LAPTOP, extra: { providers: { codex: { at: NOW - HOUR, models: ['gpt-x'], rows: [[H - 1, 0, 2, 4_000, 500, 1_000, 0, 100, 0]] } } } }
  const files = new Map([
    [TRANSCRIPT, `${reply('a', NOW - HOUR, 50_000)}\n`],
    [`${DRIVE}/usage-pilot-laptop.json`, JSON.stringify(laptop)],
  ])
  const store = new Map<string, unknown>()
  const { clock } = world(on, files, {}, { store })
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  await clock.advance(100)
  const report = said(await $.command.run({ ...COMMAND, command: 'usage-pro', args: 'providers codex' }))
  expect(report.includes('Codex log reading is off.')).toBe(true)
  expect(report.includes('**Codex** (shared by Laptop; this computer reads no Codex logs; last used 2026-11-18)')).toBe(true)
  expect(report.includes('Today: 2 requests · in 4.0k + 1.0k cached · out 500 + 100 reasoning')).toBe(true)
  expect(store.has('codex-v1')).toBe(false)
})

// ---------------------------------------------------------------- one process, several chats

/** Turns of Opus 5.5 at `out` output tokens each. */
function plainTurns($: Engine, on: On, out: number) {
  on('turn.start', (_, e) => ({ turnId: e.turnId }))
  on('turn.step', async function* (_, e) {
    return {
      turnId: e.turnId,
      index: e.index,
      answer: 'ok',
      toolUses: [],
      stopReason: 'end_turn' as const,
      usage: { model: 'claude-opus-5-5', input_tokens: 0, output_tokens: out, cache_read_input_tokens: 100_000, cache_creation_input_tokens: 0 },
    }
  })
  on('turn.complete', (_, e) => ({ text: e.answer }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))

  return async (turnId: string, effort?: 'medium') => {
    await $.turn.start({ text: 'hi', turnId })
    const step = $.turn.step({ turnId, index: 0, model: 'claude-opus-5-5', messageCount: 1, ...(effort ? { effort } : {}) })
    for await (const _ of step) void _
    await step.result
    await $.turn.complete({ answer: 'ok', durationMs: 5_000, isAborted: false, turnId, reason: 'answer' })
  }
}

const published = (files: Map<string, string>, folder: string): number => {
  const file = [...files.keys()].find(path => path.startsWith(`${folder}/usage-pilot-`))
  if (!file) return 0
  const doc = JSON.parse(files.get(file) ?? '{}') as DeviceDoc

  return Object.values(doc.parts).reduce((n, part) => n + part.rows.reduce((m, r) => m + (r[2] ?? 0), 0), 0)
}

for (const reason of ['clear', 'resume'] as const) {
  test(
    `after /${reason} the process goes on without a new start: so do the timer, the scans and the sync, and the chat's own state starts anew`,
    { options: { resourceProfile: 'efficient', sessionBudgetUsd: 1, syncFolder: '~/Drive/usage-pilot' } },
    async ($, on) => {
      const files = new Map([[TRANSCRIPT, `${reply('a', NOW - HOUR, 200_000)}\n`]])
      let looks = 0
      const { clock, toasts } = world(on, files, {}, {
        usage: () => {
          looks += 1

          return { tokens: 200_000, weekly: 10, resetsAt: NOW + 48 * HOUR }
        },
      })
      const turn = plainTurns($, on, 60_000)
      await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
      await clock.advance(60_000)
      await turn('t1')
      const budgets = () => toasts.filter(t => t.startsWith('Session budget')).length
      expect(budgets()).toBe(1)
      expect(published(files, DRIVE)).toBe(1)

      await $.session.end({ reason, sessionId: 's1', resume: { id: 's1' } })
      const before = looks
      await turn('t2')
      // The new chat has a budget of its own, and its own total.
      expect(budgets()).toBe(2)
      files.set(TRANSCRIPT, `${files.get(TRANSCRIPT)}${reply('b', NOW, 100_000)}\n`)
      await clock.advance(30 * 60_000)
      expect(looks - before > 20).toBe(true)
      expect(published(files, DRIVE)).toBe(2)
      const ui = await $.ui.mount({ ...pane, surface: 'desktop' })
      expect((await ui.find({ type: 'Text', text: /^Today \$6\.00/ })) !== undefined).toBe(true)
      expect((await ui.find({ type: 'Text', text: /^Session \$1\.22/ })) !== undefined).toBe(true)
      await ui.unmount()

      // A real end stops them.
      await $.session.end({ reason: 'prompt_input_exit', sessionId: 's2', resume: { id: 's2' } })
      const ended = looks
      await clock.advance(30 * 60_000)
      expect(looks).toBe(ended)
    },
  )
}

test('a prompt sent from the preflight pane leaves the check of the next one standing', { options: { confirmCalls: false, preflight: 'always' } }, async ($, on) => {
  const { clock } = world(on, new Map())
  const sent: string[] = []
  let calls = 0
  on('prompt.submit', (_, e) => {
    sent.push(e.text)

    return { text: e.text }
  })
  on('model.complete', () => {
    calls += 1

    return {
      value: {
        isAnswered: true as const,
        text: JSON.stringify({ complexity: 'simple', effort: 'low', effortReason: 'a', plan: ['r'], steps: 2, outputTokens: 300, improved: 'Better', questions: [], savings: '' }),
        usage: { input_tokens: 500, output_tokens: 200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      },
    }
  })
  on('session.messages', () => ({ value: [] }))
  on('ui.close', () => ({ value: undefined }))
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  const type = async (text: string) => {
    await $.prompt.submit({ text, wait: false, origin: { kind: 'composer' } })
    await clock.advance(10)
  }
  await type('first prompt')
  const pf = await $.ui.mount({ ...pane, requestId: 'usage-pro-preflight', props: { ...pane.props, title: 'Preflight' }, surface: 'desktop' })
  await pf.press({ key: 'pf-send-improved' })
  await clock.advance(10)
  expect([sent, calls]).toEqual([['Better'], 1])
  await type('?? second prompt')
  expect([sent, calls]).toEqual([['Better'], 2])
})

test('two quick presses on the handoff button make one paid call', async ($, on) => {
  const { clock } = world(on, new Map())
  let forks = 0
  on('model.fork', async () => {
    forks += 1

    return { value: { isAnswered: true as const, text: '# Handoff\n\nGoal: rename.', usage: { input_tokens: 10, output_tokens: 100, cache_read_input_tokens: 5_000, cache_creation_input_tokens: 0 } } }
  })
  on('session.messages', () => ({ value: [] }))
  on('session.cwd', () => ({ value: '/work/app' }))
  on('ui.close', () => ({ value: undefined }))
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  await $.command.run({ ...COMMAND, command: 'handoff', args: '' })
  await clock.advance(10)
  const ho = await $.ui.mount({ ...pane, requestId: 'usage-pro-handoff', props: { ...pane.props, title: 'Handoff' }, surface: 'desktop' })
  // The second press may find the button gone already: that is as good.
  await Promise.all([ho.press({ key: 'ho-confirm' }), ho.press({ key: 'ho-confirm' }).catch(() => undefined)])
  await clock.advance(10)
  expect(forks).toBe(1)
})

test('sync by hand only: nothing is published when a cloud session ends', { options: { syncFolder: '~/Drive/usage-pilot', syncMode: 'manual' } }, async ($, on) => {
  const files = new Map([[TRANSCRIPT, `${reply('a', NOW - HOUR, 200_000)}\n`]])
  const { clock } = world(on, files, { CLAUDE_CODE_REMOTE: 'true', CLAUDE_CODE_REMOTE_SESSION_ID: 'cse_01' })
  plainTurns($, on, 1_000)
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(40 * 60_000)
  await $.session.end({ reason: 'prompt_input_exit', sessionId: 's1', resume: { id: 's1' } })
  expect([...files.keys()].filter(path => path.startsWith(DRIVE))).toEqual([])
})

test('Cowork publishes a turn soon after it, though it has no transcripts', { options: { syncFolder: '/mnt/drive/up', resourceProfile: 'efficient' } }, async ($, on) => {
  const files = new Map([['/mnt/drive/up/x.txt', 'x']])
  const { clock } = world(on, files, { CLAUDE_CODE_ENTRYPOINT: 'local-agent', HOSTNAME: 'claude', CLAUDE_CODE_WORKSPACE_HOST_PATHS: 'C:\\Users\\Ann\\Documents' })
  on('tool.register', (_, e) => ({ value: { tool: `mcp__usage-pro__${e.name}` } }))
  const turn = plainTurns($, on, 1_000)
  await $.session.start({ cwd: '/sessions/abc', surface: 'desktop', isInteractive: true })
  await clock.advance(3_600)
  await turn('t1')
  await clock.advance(60_000)
  expect(published(files, '/mnt/drive/up')).toBe(1)
  await turn('t2')
  await clock.advance(2 * 60_000)
  expect(published(files, '/mnt/drive/up')).toBe(2)
})

test('a limit warning comes earlier by the reserve, and one reading makes one', { options: { reservePercent: 30 } }, async ($, on) => {
  const { clock, toasts } = world(on, new Map())
  on('session.measure', (_, e) => ({ changed: e.changed }))
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  toasts.length = 0
  const measure = (percentUsed: number) =>
    $.session.measure({ context: { window: 1_000_000, tokens: 1_000, percent: 0 }, rateLimits: [{ kind: 'five_hour', percentUsed, resetsAt: new Date(NOW + 2 * HOUR).toISOString() }], changed: ['rateLimits'] })
  await measure(40)
  expect(toasts).toEqual([])
  await measure(70)
  expect(toasts.length).toBe(1)
  expect(toasts[0]?.startsWith('5-hour limit at 70% (you keep 30% in reserve), resets in ')).toBe(true)
  expect(toasts[0]?.endsWith('Lower the effort or save big tasks for later.')).toBe(true)
  await measure(92)
  expect(toasts.length).toBe(1)
})

for (const showBand of [true, false]) {
  test(`the terminal's status line ${showBand ? 'shows with the bar' : 'is off with the bar'}`, { options: { showBand } }, async ($, on) => {
    const { clock } = world(on, new Map(), {}, { surface: 'terminal' })
    const shown: unknown[] = []
    on('ui.status', (_, e) => {
      shown.push(e.text)

      return { value: undefined }
    })
    await $.session.start({ cwd: '/work/app', surface: 'terminal', isInteractive: true })
    await clock.advance(61_000)
    expect(shown.length > 0).toBe(showBand)
  })
}

test('what routing picked for a prompt goes to that prompt and to no other', ROUTED('apply', { preflight: 'always' }), async ($, on) => {
  const { clock } = world(on, new Map())
  const { sent, ask } = routedChat($, on)
  on('ui.close', () => ({ value: undefined }))
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  // Routed to Sonnet, then held in the preflight pane.
  await $.prompt.submit({ text: 'rename the function foo to bar', wait: false, origin: { kind: 'composer' } })
  await clock.advance(10)
  await ask('!!design the architecture for the whole sync service and migrate all of it')
  expect(sent).toEqual(['claude-opus-5-5@medium'])
})

test('a rating is for a turn of this chat', ROUTED('shadow'), async ($, on) => {
  const other = { id: 'other', at: NOW - HOUR, kind: 'edit', complexity: 1, confidence: 1, chars: 9, from: 'claude-opus-5-5', to: 'claude-opus-5-5', effort: 'medium', mode: 'shadow', applied: false, reasons: [], outcome: { usd: 1, steps: 1, ms: 1, model: 'claude-opus-5-5', input: 1, output: 1, read: 0, write: 0 } }
  const store = new Map<string, unknown>([['decisions', [other]]])
  const { clock } = world(on, new Map(), {}, { store })
  const { ask } = routedChat($, on)
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  const rate = async () => said(await $.command.run({ ...COMMAND, command: 'usage-pro', args: 'rate bad' }))
  expect((await rate()).startsWith('There is no finished turn with a routing decision in this chat')).toBe(true)
  await ask('rename the function foo to bar')
  expect((await rate()).startsWith('Rated bad: ')).toBe(true)
  expect((store.get('decisions') as { id: string; rating?: string }[]).map(d => [d.id === 'other', d.rating])).toEqual([[true, undefined], [false, 'bad']])
})

test('reports read their words as they were meant, and know this chat', { options: { edition: 'pro' } }, async ($, on) => {
  const files = new Map([[TRANSCRIPT, `${reply('a', NOW - HOUR, 200_000)}\n${reply('b', NOW - 9 * 24 * HOUR, 50_000)}\n`]])
  const { clock } = world(on, files)
  const turn = plainTurns($, on, 1_000)
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(3_500)
  const pro = async (args: string) => said(await $.command.run({ ...COMMAND, command: 'usage-pro', args }))
  expect((await pro('whatif Today')).includes('Today cost $4.00')).toBe(true)
  expect((await pro('whatif yesterday')).includes('Usage: /usage-pro whatif')).toBe(true)
  expect(await pro('parallel 4 50k')).toBe(await pro('parallel 4 50'))
  expect((await pro('parallel four')).includes('Usage: /usage-pro parallel')).toBe(true)
  expect((await pro('projects')).includes('/usage-pro map')).toBe(false)
  expect((await pro('prompt - rename the function foo\n- write the tests for it\n- update the changelog')).includes('This prompt holds 3 tasks.')).toBe(true)
  await pro('template save tasks - one\n- two')
  expect((await pro('warm')).includes('Keep-warm is off')).toBe(true)
  await pro('chat keepwarm on')
  expect((await pro('warm')).includes('(set for this chat)')).toBe(true)
  for (const id of ['t1', 't2', 't3']) await turn(id, 'medium')
  expect((await pro('efforts')).includes('medium: 3 turns')).toBe(true)
})

test("a rule of one's own holds on the figures its report shows: all devices", { options: { edition: 'pro', syncFolder: '~/Drive/usage-pilot', ownRules: 'when today_usd >= 6 say SLOWDOWN' } }, async ($, on) => {
  const files = new Map([
    [TRANSCRIPT, `${reply('a', NOW - HOUR, 250_000)}\n`],
    [`${DRIVE}/usage-pilot-laptop.json`, JSON.stringify(LAPTOP)],
  ])
  const { clock, toasts } = world(on, files)
  const turn = plainTurns($, on, 10)
  await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
  await clock.advance(4_000)
  await turn('t1')
  expect(toasts.some(t => t.includes('SLOWDOWN'))).toBe(true)
})

for (const hasOwnMark of [false, true]) {
  test(`undoing an import gives back this plugin's own count, ${hasOwnMark ? 'its own archive included' : 'the part the old store held too'}`, async ($, on) => {
    const first = `${reply('a', NOW - 3 * HOUR, 200_000)}\n`
    const archive = agg('/work/app', [[H - 3, 0, 1, 0, 200_000, 0, 0, 0, 4_000_000]])
    const mark = { [hash(TRANSCRIPT)]: first.length }
    const old = { 'scan-v1': { v: 2, files: { '@archive:/work/app': archive, '@archive:/work/x': agg('/work/x', [[H - 900, 0, 1, 0, 50_000, 0, 0, 0, 1_000_000]]) }, gone: mark } }
    const files = new Map([
      [TRANSCRIPT, hasOwnMark ? first : `${first}${reply('b', NOW - HOUR, 50_000)}\n`],
      [OLD_STORE, JSON.stringify(old)],
    ])
    const store = new Map<string, unknown>(hasOwnMark ? [['scan-v1', { v: 2, files: { '@archive:/work/app': archive }, gone: mark }]] : [])
    const { clock } = world(on, files, {}, { store })
    const own = () => Object.values((store.get('scan-v1') as { files: Record<string, { rows: number[][] }> }).files).reduce((n, a) => n + a.rows.reduce((m, r) => m + (r[8] ?? 0), 0), 0) / 1e6
    await $.session.start({ cwd: '/work/app', surface: 'desktop', isInteractive: true })
    await clock.advance(3_500)
    const before = own()
    expect(before).toBe(hasOwnMark ? 4 : 5)
    await $.command.run({ ...COMMAND, command: 'usage-import', args: '' })
    expect(said(await $.command.run({ ...COMMAND, command: 'usage-import', args: 'apply' })).startsWith('Imported')).toBe(true)
    expect(said(await $.command.run({ ...COMMAND, command: 'usage-import', args: 'undo' })).startsWith('Took the imported usage back out')).toBe(true)
    expect(own()).toBe(before)
  })
}
