import { expect, test } from 'claude-code/testing'

import { adaptiveTopics, bandConfig, declared, freshnessLines, levelOf, parseHotkeys, parseSetup, resetPlan, searchLines, settingsLines, setupLines, sourceLines, statusLines } from '../hooks/face'
import { explain } from '../hooks/help'
import { coverage, detectLang, GLOSSARY_DE, tr } from '../hooks/i18n'

const NOW = new Date(2026, 10, 18, 12).getTime()
const MINUTE = 60_000

test('the bar shows what the size says, or your own list in your order, and names what it cannot show', () => {
  expect(bandConfig('', '', '', '')).toEqual({ mode: 'standard', items: ['ctx', 'limits', 'cache', 'session', 'today', 'devices'], palette: 'default', keys: {}, errors: [] })
  expect(bandConfig('compact', '', 'mono', '').items).toEqual(['ctx', 'limits', 'cache'])
  expect(bandConfig('advanced', '', 'calm', '').items).toEqual(['ctx', 'limits', 'cache', 'session', 'today', 'month', 'budget', 'devices', 'model'])
  const own = bandConfig('compact', 'Cache, limits; cache weather', 'neon', 'stats=s')
  expect([own.mode, own.items, own.palette, own.keys]).toEqual(['compact', ['cache', 'limits'], 'default', { stats: 's' }])
  expect(own.errors).toEqual(['"weather" is nothing the bar can show: ctx, limits, cache, session, today, month, devices, model, budget are'])
})

test('a key is one digit, lowercase letter or mark, and two buttons do not share one', () => {
  expect(parseHotkeys('preflight=p, handoff=h; stats=/')).toEqual({ keys: { preflight: 'p', handoff: 'h', stats: '/' }, errors: [] })
  expect(parseHotkeys('stats=S handoff=ctrl+h menu=m preflight=1 handoff=1')).toEqual({
    keys: { preflight: '1' },
    errors: [
      '"S" is no key for stats: use one digit, lowercase letter or punctuation mark',
      '"ctrl+h" is no key for handoff: use one digit, lowercase letter or punctuation mark',
      '"menu" is no button: preflight, handoff and stats are',
      '"1" is set for both preflight and handoff: handoff is left without a key',
    ],
  })
})

test('a level is told by colour, by colour only where it matters, or by a sign and no colour at all', () => {
  expect([levelOf(50, 'default'), levelOf(75, 'default'), levelOf(95, 'default')]).toEqual([{ color: 'success', mark: '' }, { color: 'warning', mark: '' }, { color: 'error', mark: '' }])
  expect([levelOf(50, 'calm'), levelOf(95, 'calm')]).toEqual([{ color: undefined, mark: '' }, { color: 'error', mark: '' }])
  expect([levelOf(50, 'mono'), levelOf(75, 'mono'), levelOf(95, 'mono')]).toEqual([{ mark: '' }, { mark: '!' }, { mark: '!!' }])
})

const MANIFEST = JSON.stringify({
  userConfig: {
    keepWarm: { title: 'Keep the cache warm', description: 'Pings while you are away.', default: false },
    monthlyBudgetUsd: { title: 'Monthly budget', description: 'A warning in API prices.', default: 0 },
    syncToken: { title: 'Sync token', description: 'A GitHub token.', sensitive: true },
    deviceName: { title: 'Device name', description: 'What this device is called.', default: '' },
  },
})

test('settings are listed where they differ, searched by name and description, and a secret shows only as set or not', () => {
  const all = declared(MANIFEST)
  expect(all.map(d => [d.key, d.isSecret])).toEqual([['keepWarm', false], ['monthlyBudgetUsd', false], ['syncToken', true], ['deviceName', false]])
  expect(declared('not json')).toEqual([])
  expect(settingsLines(all, {}, '')).toEqual(['All 4 settings are at their defaults. /usage-pro settings <word> searches them.'])
  const values = { keepWarm: true, monthlyBudgetUsd: 0, syncToken: 'ghp_secretsecretsecret', deviceName: 'Desk' }
  const changed = settingsLines(all, values, '')
  expect(changed.slice(0, 4)).toEqual(['3 of 4 settings differ from their default:', 'Keep the cache warm (keepWarm): true · default false', 'Sync token (syncToken): set', 'Device name (deviceName): Desk · default empty'])
  expect(changed.join('\n').includes('ghp_')).toBe(false)
  expect(settingsLines(all, values, 'BUDGET')).toEqual(['**Monthly budget** (monthlyBudgetUsd): 0 · default · A warning in API prices.'])
  expect(settingsLines(all, values, 'github')).toEqual(['**Sync token** (syncToken): set · changed by you · A GitHub token.'])
  expect(settingsLines(all, values, 'zzz')).toEqual(['No setting matches "zzz". /usage-pro settings lists the ones you changed.'])
  expect(sourceLines([{ name: 'Keep-warm', value: 'on', source: 'this chat' }])[0]).toBe('Keep-warm: on · from this chat')
})

test('a reset leaves secrets and this device alone, and says what it would change first', () => {
  const all = declared(MANIFEST)
  const plan = resetPlan(all, { keepWarm: true, monthlyBudgetUsd: 50, syncToken: 'x', deviceName: 'Desk' }, ['deviceName'])
  expect(plan.changes).toEqual([['keepWarm', false], ['monthlyBudgetUsd', 0]])
  expect(plan.lines.slice(0, 3)).toEqual(['A reset would set 2 settings back:', 'keepWarm: true → false', 'monthlyBudgetUsd: 50 → 0'])
  expect(resetPlan(all, { syncToken: 'x', deviceName: 'Desk' }, ['deviceName'])).toEqual({ changes: [], lines: ['Every setting a reset touches is at its default already.'] })
})

test('setup is two choices, can be skipped, and turns nothing else on', () => {
  expect(parseSetup('edition=pro budget=$50')).toEqual({ edition: 'pro', budget: 50, errors: [] })
  expect(parseSetup('budget=0')).toEqual({ budget: 0, errors: [] })
  expect(parseSetup('edition=max keepwarm=on').errors.length).toBe(2)
  const first = setupLines('', 'light', 0)
  expect(first[0]).toBe('**Setup** (Usage Pilot Lite is running, no budget set)')
  expect(first.some(l => l.startsWith('Skip: /usage-setup skip.'))).toBe(true)
  expect(setupLines('', 'pro', 50)[0]).toBe('**Setup** (Usage Pilot Pro is running, monthly budget $50.0)')
  expect(setupLines('advanced', 'light', 0)[0]).toBe('**Advanced setup**: everything below is off or at a safe default until you change it in the plugin settings.')
})

test('search finds by name before description, and says what it does not look at', () => {
  const all = [
    { kind: 'report', name: 'cache', text: 'cache health and reuse', go: '/usage-pro cache' },
    { kind: 'setting', name: 'Keep the cache warm', text: 'Pings while you are away.', go: '/usage-pro settings keepWarm' },
    { kind: 'figure', name: 'Cold start', text: 'A request that had to write the cache again.', go: '/usage-help explain cold start' },
    { kind: 'project', name: 'shop', text: '$5.00 over 2 requests', go: '/usage-pro query project=shop' },
  ]
  const hits = searchLines('cache', all)
  expect(hits.slice(0, 3)).toEqual([
    'report · **cache**: cache health and reuse · /usage-pro cache',
    'setting · **Keep the cache warm**: Pings while you are away. · /usage-pro settings keepWarm',
    'figure · **Cold start**: A request that had to write the cache again. · /usage-help explain cold start',
  ])
  expect(hits.at(-1)).toBe('Searched: commands, reports, figures, settings, and the names of your projects. No chat text is searched: none is kept.')
  expect(searchLines('x', all)).toEqual(['Give a word of two letters or more: /usage-pro search <word>.'])
  expect(searchLines('zebra', all)).toEqual(['Nothing is named or described with "zebra".'])
})

test('status and freshness say what runs and how old each source is, and a stale figure is called stale', () => {
  const status = statusLines({ isTurnRunning: false, cache: 'warm, 4m 00s left', keepWarm: 'off', scan: 'done 1m 00s ago, 12 files', sync: 'off', isStopped: true, edition: 'Usage Pilot Pro', routing: 'off', heldNotices: 2 })
  expect(status[0]).toBe('Usage Pilot Pro · idle · the emergency stop is on: nothing here calls a model or the network by itself')
  expect(status.at(-1)).toBe('Notices held back in this chat: 2 (/usage-notices lists them)')
  const fresh = freshnessLines(
    [
      { name: 'Limits', at: NOW - 2 * MINUTE, kind: 'reported', staleAfterMs: 10 * MINUTE },
      { name: 'Other devices', at: NOW - 3 * 60 * MINUTE, kind: 'reported', note: 'as each device last published', staleAfterMs: 60 * MINUTE },
      { name: 'Context measurement', at: 0, kind: 'estimated', note: 'press Measure in the Context tab', staleAfterMs: MINUTE },
    ],
    NOW,
  )
  expect(fresh.slice(0, 3)).toEqual(['Limits: current, 2m 00s old · reported', 'Other devices: stale, 3h 00m old · reported · as each device last published', 'Context measurement: missing · press Measure in the Context tab'])
})

test('the adaptive dashboard picks what stands out, the most pressing first, and the plain pace when nothing does', () => {
  const calm = { limitPercent: 10, coldStarts: 0, contextTokens: 20_000, contextWindow: 200_000, budgetShare: 0, devices: 1, requests: 1 }
  expect(adaptiveTopics(calm)).toEqual([{ topic: 'pace', why: 'nothing stands out: the plain pace' }])
  expect(adaptiveTopics({ ...calm, limitPercent: 85, budgetShare: 0.9, coldStarts: 3, contextTokens: 160_000, devices: 3, requests: 40 }).map(x => x.topic)).toEqual(['resets', 'pace', 'cache', 'context'])
  expect(adaptiveTopics({ ...calm, devices: 2, requests: 9 }).map(x => x.topic)).toEqual(['sync', 'score'])
})

test('the language is the setting, else the system, else English, and a text with no translation stays English', () => {
  expect(detectLang('auto', [undefined, 'de_CH.UTF-8'])).toBe('de')
  expect(detectLang('', ['C.UTF-8', 'POSIX', 'fr_FR:de_DE:en'])).toBe('de')
  expect(detectLang('auto', ['fr_FR.UTF-8', undefined])).toBe('en')
  expect(detectLang('en', ['de_DE'])).toBe('en')
  expect(detectLang('de', [])).toBe('de')
  expect(detectLang('klingon', ['de_DE'])).toBe('en')
  expect([tr('de', 'today'), tr('de', 'Stats'), tr('en', 'today'), tr('de', 'no such text')]).toEqual(['heute', 'Statistik', 'today', 'no such text'])
  expect(coverage('de', ['today', 'no such text'])).toBe(1)
  // The glossary answers in German and is found by a German or an English word.
  expect(explain('Kaltstart', GLOSSARY_DE)[0]?.startsWith('**Kaltstart**: Eine Anfrage, die den Kontext neu in den Cache schreiben musste')).toBe(true)
  expect(explain('cold start', GLOSSARY_DE)[0]?.startsWith('**Kaltstart**')).toBe(true)
  expect(explain('cold start')[0]?.startsWith('**Cold start**')).toBe(true)
  expect(explain('', GLOSSARY_DE).length).toBe(Object.keys(GLOSSARY_DE).length)
})
