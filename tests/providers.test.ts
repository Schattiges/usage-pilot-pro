import { expect, test } from 'claude-code/testing'

import { asForeign, chatGptLines, chatGptReplies, dayFolders, exportLines, exportReplies, fileKey, parseCodex, parseGemini, providerLines } from '../hooks/providers'
import type { ForeignCache } from '../hooks/providers'
import { exportReport, scanProviderFiles } from '../hooks/provider-files'

const NOW = new Date(2026, 10, 18, 12).getTime()
const HOUR = 3_600_000

// The lines are shaped as Codex writes them (checked against a real log's field names); the values are made up.
const usage = (id: string, at: number, model: string, u: { in: number; cached: number; out: number; reasoning: number }) =>
  JSON.stringify({
    timestamp: new Date(at).toISOString(),
    ordinal: 1,
    type: 'token_usage_record',
    payload: { thread_id: 't', turn_id: 'u', session_id: 's', response_id: id, model, usage: { input_tokens: u.in, cached_input_tokens: u.cached, cache_write_input_tokens: 0, output_tokens: u.out, reasoning_output_tokens: u.reasoning, total_tokens: u.in + u.out } },
  })
const limits = (at: number, primary: number, secondary: number) =>
  JSON.stringify({
    timestamp: new Date(at).toISOString(),
    type: 'event_msg',
    payload: { type: 'token_count', info: {}, rate_limits: { primary: { used_percent: primary, window_minutes: 300, resets_at: Math.round((NOW + HOUR) / 1000) }, secondary: { used_percent: secondary, window_minutes: 10_080, resets_at: Math.round((NOW - HOUR) / 1000) } } },
  })
const message = JSON.stringify({ timestamp: new Date(NOW).toISOString(), type: 'response_item', payload: { type: 'message', content: 'a secret the user typed, with "token_usage_record" quoted in it' } })

test('only the token lines of a Codex log are read, each response once, with cached and reasoning tokens split out', () => {
  const text = [usage('r1', NOW - HOUR, 'gpt-x', { in: 1_000, cached: 900, out: 500, reasoning: 100 }), message, 'not json at all', usage('r1', NOW - HOUR, 'gpt-x', { in: 1_000, cached: 900, out: 500, reasoning: 100 }), usage('r2', NOW, 'gpt-x', { in: 2_000, cached: 0, out: 300, reasoning: 0 }), ''].join('\n')
  const { agg, taken } = parseCodex(text)
  expect(taken).toBe(text.length)
  expect(agg.models).toEqual(['gpt-x'])
  // An hour ago: 1 request, 100 fresh input, 400 plain output, 900 cached, 100 reasoning. Now: 1 request, 2,000 in, 300 out.
  expect(agg.rows).toEqual([
    [Math.floor((NOW - HOUR) / HOUR), 0, 1, 100, 400, 900, 0, 100],
    [Math.floor(NOW / HOUR), 0, 1, 2_000, 300, 0, 0, 0],
  ])
  expect(agg.ids).toEqual(['r1', 'r2'])
  // Nothing of a message is kept.
  expect(JSON.stringify(agg).includes('secret')).toBe(false)
})

test('a log is read in pieces: a line cut in two is taken once it is whole, and reading on adds only what is new', () => {
  const first = usage('r1', NOW, 'gpt-x', { in: 100, cached: 0, out: 10, reasoning: 0 })
  const second = usage('r2', NOW, 'gpt-x', { in: 200, cached: 0, out: 20, reasoning: 0 })
  const whole = `${first}\n${second}\n`
  const cut = first.length + 40
  const a = parseCodex(whole.slice(0, cut))
  expect(a.taken).toBe(first.length + 1)
  expect(a.agg.rows[0]?.slice(2, 5)).toEqual([1, 100, 10])
  const b = parseCodex(whole.slice(a.taken), a.agg)
  expect(b.agg.rows[0]?.slice(2, 5)).toEqual([2, 300, 30])
  // The piece read before is not counted again if it is read again, and the first reading is left as it was.
  expect(parseCodex(whole, b.agg).agg.rows[0]?.slice(2, 5)).toEqual([2, 300, 30])
  expect(a.agg.rows[0]?.slice(2, 5)).toEqual([1, 100, 10])
  expect(parseCodex('no newline yet').taken).toBe(0)
})

test('the limits Codex last reported are kept with their age, and a window that has reset is not shown at its old figure', () => {
  const text = [limits(NOW - 2 * HOUR, 10, 20), limits(NOW - 10 * 60_000, 34, 80), usage('r1', NOW, 'gpt-x', { in: 1_000_000, cached: 0, out: 1_000_000, reasoning: 0 }), ''].join('\n')
  const cache: ForeignCache = { v: 1, files: { a: { ...parseCodex(text).agg, size: text.length } } }
  const plain = providerLines('codex', cache, NOW, () => undefined, '')
  expect(plain[0]).toBe('**Codex** (read from its own logs on this computer; last used 2026-11-18)')
  expect(plain[1]).toBe('Today: 1 request · in 1.00M + 0 cached · out 1.00M + 0 reasoning')
  expect(plain[4]).toBe('gpt-x: 1 request · in 1.00M + 0 cached · out 1.00M + 0 reasoning')
  expect(plain[5]).toBe('Its first limit (5-hour): 34% used, resets in 1h 00m · as Codex last reported it, 10m 00s ago')
  expect(plain[6]).toBe('Its second limit (7-day): has reset since it was last read; it stood at 80% · as Codex last reported it, 10m 00s ago')
  // No price is guessed: tokens are shown, and a price is only what the person set.
  expect(plain[7]?.startsWith('No price is set for gpt-x, so tokens are shown and no cost')).toBe(true)
  expect(plain.join('\n').includes('$')).toBe(false)
  const priced = providerLines('codex', cache, NOW, () => ({ input: 2, output: 8, read: 0.2, write5m: 2.5, write1h: 4 }), '')
  expect(priced[1]).toBe('Today: 1 request · in 1.00M + 0 cached · out 1.00M + 0 reasoning · $10.0')
  expect(priced.some(l => l.startsWith('No price is set'))).toBe(false)
  expect(priced.at(-1)).toBe('Reasoning tokens are reported by Codex itself and shown apart from the other output. Counted apart from Claude: none of this is added to your Claude limits, budgets or totals.')
  expect(providerLines('codex', { v: 1, files: {} }, NOW, () => undefined, 'No Codex log was found under your home folder.')).toEqual(['Codex: no usage found in its logs of the last 35 days. No Codex log was found under your home folder.'])
  const onlyLimits = { v: 1 as const, files: { a: parseCodex(`${limits(NOW, 12, 30)}\n`).agg } }
  expect(providerLines('codex', onlyLimits, NOW, () => undefined, '').join('\n').includes('12% used')).toBe(true)
})

test('legacy Codex snapshots count confirmed increments, while response records take precedence', () => {
  const amount = (input: number) => ({ input_tokens: input, output_tokens: input / 10 })
  const snapshot = (total: number, last: number) => JSON.stringify({ timestamp: new Date(NOW).toISOString(), type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: amount(total), last_token_usage: amount(last) } } })
  const model = JSON.stringify({ timestamp: new Date(NOW).toISOString(), type: 'turn_context', payload: { model: 'gpt-legacy' } })
  const legacy = parseCodex([model, snapshot(100, 100), snapshot(100, 100), snapshot(300, 200), snapshot(300, 500), ''].join('\n')).agg
  expect(legacy.models).toEqual(['gpt-legacy'])
  expect(legacy.rows[0]?.slice(2, 5)).toEqual([2, 300, 30])
  const modern = usage('r1', NOW, 'gpt-current', { in: 100, cached: 40, out: 50, reasoning: 20 })
  expect(parseCodex(`${modern}\n${snapshot(500, 200)}\n`, legacy).agg.rows[0]?.slice(2)).toEqual([1, 60, 30, 40, 0, 20])
})

test('Codex resumes after a UTF-8 chunk boundary and waits for an incomplete JSONL record', async () => {
  const folder = `/codex/sessions/${dayFolders(NOW, 1)[0]}`
  const path = `${folder}/rollout.jsonl`
  const first = usage('r1', NOW, 'gpt-x', { in: 100, cached: 0, out: 10, reasoning: 0 })
  const second = usage('r2', NOW, 'gpt-x', { in: 200, cached: 0, out: 20, reasoning: 0 })
  const log = `${' '.repeat(2 * 1024 * 1024 - 1)}é\n${first}\r\n`
  const encoder = new TextEncoder()
  let bytes = encoder.encode(log + second.slice(0, 50))
  let mtimeMs = NOW
  const disk = {
    list: async (dir: string) => dir === folder ? [{ kind: 'file', name: 'rollout.jsonl', size: bytes.length, mtimeMs }] : [],
    read: async (_path: string, offset: number, length: number) => new TextDecoder().decode(bytes.slice(offset, offset + length)),
  }
  const before = await scanProviderFiles(disk, 'codex', '/codex', NOW, { v: 1, files: {} })
  expect(before.cache.files[fileKey(path)]?.at).toBe(encoder.encode(log).length)
  expect(before.cache.files[fileKey(path)]?.rows[0]?.slice(2, 5)).toEqual([1, 100, 10])
  bytes = encoder.encode(`${log}${second}\n`)
  mtimeMs += 1
  const after = await scanProviderFiles(disk, 'codex', '/codex', NOW, before.cache)
  expect(after.cache.files[fileKey(path)]?.at).toBe(bytes.length)
  expect(after.cache.files[fileKey(path)]?.rows[0]?.slice(2, 5)).toEqual([2, 300, 30])
  bytes = encoder.encode(`${log}${second.replace('r2', 'r3').replace('200', '400')}\n`)
  mtimeMs += 1
  const replaced = await scanProviderFiles(disk, 'codex', '/codex', NOW, after.cache)
  expect(replaced.cache.files[fileKey(path)]?.rows[0]?.slice(2, 5)).toEqual([2, 500, 30])
})

test('Gemini counts usage once across duplicate message records, with thoughts and tools separate', () => {
  const gemini = { id: 'g1', type: 'gemini', timestamp: new Date(NOW).toISOString(), model: 'gemini-x', tokens: { input: 100, cached: 80, output: 15, thoughts: 35, tool: 10 }, content: 'PRIVATE GEMINI TEXT' }
  const user = { ...gemini, id: 'u1', type: 'user' }
  const json = JSON.stringify({ messages: [user, gemini] })
  const jsonl = [user, { ...gemini, tokens: null }, gemini, { $set: { messages: [gemini] } }, { $rewindTo: 'g1' }, { ...gemini, id: 'unfinished' }].map(row => JSON.stringify(row)).join('\n')
  for (const agg of [parseGemini(json, false), parseGemini(jsonl, true)]) {
    expect(agg?.models).toEqual(['gemini-x'])
    expect(agg?.rows[0]?.slice(2)).toEqual([1, 20, 15, 80, 0, 35, 10])
    expect(JSON.stringify(agg).includes('PRIVATE')).toBe(false)
  }
})

test('ChatGPT export counts only dated visible replies on the selected branch, once across files', () => {
  const msg = (role: string, hidden = false) => ({ author: { role }, create_time: NOW / 1_000, recipient: 'all', metadata: { model_slug: 'gpt-x', is_visually_hidden_from_conversation: hidden }, content: 'PRIVATE CHATGPT TEXT' })
  const json = JSON.stringify([{ current_node: 'selected', mapping: {
    user: { parent: 'user', message: msg('user') },
    selected: { parent: 'hidden', message: msg('assistant') },
    abandoned: { parent: 'user', message: msg('assistant') },
    hidden: { parent: 'tool', message: msg('assistant', true) },
    tool: { parent: 'user', message: { ...msg('assistant'), recipient: 'tool' } },
  } }])
  const replies = new Map<string, { at: number; model: string }>()
  expect(chatGptReplies(json, replies)).toBe(true)
  expect(chatGptReplies(json, replies)).toBe(true)
  expect(chatGptReplies('{}', replies)).toBe(false)
  expect(chatGptLines(replies, NOW)[1]).toBe('Today: 1 visible assistant reply')
  expect(chatGptLines(replies, NOW)[4]).toBe('gpt-x: 1 visible assistant reply')
  expect(JSON.stringify([...replies]).includes('PRIVATE')).toBe(false)
})

test('a claude.ai export and a Gemini Takeout are told from their content; text is measured, never kept', () => {
  const at = new Date(NOW - HOUR).toISOString()
  const old = new Date(NOW - 90 * 24 * HOUR).toISOString()
  const claude = JSON.stringify([{ uuid: 'c1', name: 'PRIVATE TITLE', chat_messages: [
    { uuid: 'm1', sender: 'human', created_at: at, text: 'PRIVATE QUESTION' },
    { uuid: 'm2', sender: 'assistant', created_at: at, text: 'P'.repeat(4_000) },
    { uuid: 'm3', sender: 'assistant', created_at: old, text: '', content: [{ type: 'text', text: 'P'.repeat(400) }] },
    { uuid: 'm4', sender: 'assistant', created_at: 'no date', text: 'PRIVATE' },
  ] }])
  const takeout = JSON.stringify([
    { header: 'Gemini Apps', title: 'Prompted PRIVATE PROMPT', time: at, products: ['Gemini Apps'] },
    { header: 'Gemini Apps', title: 'Prompted PRIVATE PROMPT', time: at, products: ['Gemini Apps'] },
    { header: 'Search', title: 'Searched for PRIVATE', time: at, products: ['Search'] },
  ])
  const chatgpt = JSON.stringify([{ current_node: 'a', mapping: { a: { message: { id: 'x1', author: { role: 'assistant' }, create_time: NOW / 1_000, content: { content_type: 'text', parts: ['P'.repeat(800), { text: 'P'.repeat(400) }] }, metadata: { model_slug: 'gpt-x' } } } } }])
  const replies = new Map<string, { at: number; model: string }>()
  expect(exportReplies(claude, replies)).toBe('claude')
  expect(exportReplies(claude, replies)).toBe('claude')
  expect(exportReplies(takeout, replies)).toBe('gemini')
  expect(exportReplies(chatgpt, replies)).toBe('chatgpt')
  expect(exportReplies('[{"a":1}]', replies)).toBe(undefined)
  expect(exportReplies('{"conversations":[]}', replies)).toBe(undefined)
  expect(exportReplies('not json', replies)).toBe(undefined)
  expect(JSON.stringify([...replies]).includes('PRIVATE')).toBe(false)
  expect(JSON.stringify([...replies]).includes('PPPP')).toBe(false)

  const c = exportLines('claude', replies, NOW)
  expect(c[0]).toBe('**Claude (claude.ai)** (from the selected data export)')
  expect(c[1]).toBe('Today: 1 assistant reply · about 1.0k tokens of text')
  expect(c[3]).toBe('30 days: 1 assistant reply · about 1.0k tokens of text')
  // The export names no model, so no model line; the whole export is summed apart from the last 30 days.
  expect(c[4]?.startsWith('In the whole export: 2 assistant replies · about 1.1k tokens of text, from ')).toBe(true)
  expect(c[5]?.includes('estimates from the length of the visible text')).toBe(true)
  const g = exportLines('gemini', replies, NOW)
  expect(g[1]).toBe('Today: 1 prompt')
  expect(g.at(-1)?.includes('Tokens, costs and live account limits are unavailable')).toBe(true)
  expect(exportLines('chatgpt', replies, NOW)[1]).toBe('Today: 1 visible assistant reply · about 300 tokens of text')
})

test('an export folder is searched for its files, a Takeout two folders down; an archive is named as one', async () => {
  const at = new Date(NOW - HOUR).toISOString()
  const files = new Map([
    ['/x/Takeout/My Activity/Gemini Apps/MyActivity.json', JSON.stringify([{ header: 'Gemini Apps', title: 'Prompted PRIVATE', time: at, products: ['Gemini Apps'] }])],
    ['/x/Takeout/My Activity/Search/MyActivity.json', JSON.stringify([{ header: 'Search', title: 'PRIVATE', time: at, products: ['Search'] }])],
    ['/x/claude/conversations.json', JSON.stringify([{ uuid: 'c', chat_messages: [{ uuid: 'm', sender: 'assistant', created_at: at, text: 'abcd' }] }])],
    ['/x/claude/users.json', 'PRIVATE'],
  ])
  const dir = { kind: 'dir', size: 0, mtimeMs: 0 }
  const disk = {
    list: async (path: string) => {
      const seen = new Map<string, { name: string; kind: string; size: number; mtimeMs: number }>()
      for (const [file, text] of files) {
        if (!file.startsWith(`${path}/`)) continue
        const [name = '', ...deeper] = file.slice(path.length + 1).split('/')
        seen.set(name, { name, kind: deeper.length ? 'dir' : 'file', size: text.length, mtimeMs: NOW })
      }

      return [...seen.values()]
    },
    read: async (path: string, offset: number, length: number) => (files.get(path) ?? '').slice(offset, offset + length),
  }
  const takeout = await exportReport(disk, '/x/Takeout', dir, NOW)
  expect(takeout[0]).toBe('**Gemini (web and app)** (from the selected data export)')
  expect(takeout[1]).toBe('Today: 1 prompt')
  expect(takeout.join('\n').includes('PRIVATE')).toBe(false)
  expect((await exportReport(disk, '/x/claude', dir, NOW))[1]).toBe('Today: 1 assistant reply · about 1 tokens of text')
  expect((await exportReport(disk, '/x/export.zip', { kind: 'file', size: 9, mtimeMs: 0 }, NOW))[0]?.startsWith('That is the archive as downloaded.')).toBe(true)
  expect((await exportReport(disk, '/x/empty', dir, NOW))[0]?.startsWith('No export was found there.')).toBe(true)
})

test('what is kept of a log is checked when read back, and its place is a hash, not a path', () => {
  expect(asForeign(undefined)).toEqual({ v: 1, files: {} })
  expect(asForeign({ v: 2, files: {} })).toEqual({ v: 1, files: {} })
  const good = { size: 10, at: 10, ids: ['r'], models: ['m'], rows: [[1, 0, 1, 2, 3, 4, 5, 6], [1, 0, 'x'], [1, 2]] }
  expect(asForeign({ v: 1, files: { a: good, b: { rows: 'x' }, c: null } })).toEqual({ v: 1, files: { a: { ...good, rows: [[1, 0, 1, 2, 3, 4, 5, 6]] } } })
  expect(fileKey('/home/ann/.codex/sessions/2026/11/18/a.jsonl').includes('ann')).toBe(false)
  expect(dayFolders(NOW, 3)).toEqual(['2026/11/18', '2026/11/17', '2026/11/16'])
  expect(dayFolders(new Date(2026, 2, 1, 12).getTime(), 2)).toEqual(['2026/03/01', '2026/02/28'])
})
