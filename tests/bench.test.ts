import { expect, test } from 'claude-code/testing'

import { parseFilter, sumRange } from '../hooks/analytics'
import { redactSecrets } from '../hooks/context'
import { open, seal, sha256, utf8 } from '../hooks/crypt'
import { parseCodex } from '../hooks/providers'
import { parseTranscript, summarize } from '../hooks/scan'
import type { ScanCache } from '../hooks/scan'

// Budgets for the work this plugin does most, over fixtures of a fixed size. They are set several times above
// what this computer needs, so they catch a change that makes something many times slower, not a busy machine.
// The measured times are in the test's name when it fails. vault/TOOLING.md lists the budgets and how to run this.

const NOW = new Date(2026, 10, 18, 12).getTime()
const HOUR = 3_600_000

function timed<T>(budgetMs: number, what: string, run: () => T): T {
  const started = performance.now()
  const out = run()
  const took = performance.now() - started
  expect(`${what}: ${took <= budgetMs ? 'within' : `${Math.round(took)} ms, over`} the budget of ${budgetMs} ms`).toBe(`${what}: within the budget of ${budgetMs} ms`)

  return out
}

const reply = (i: number) =>
  JSON.stringify({
    type: 'assistant',
    timestamp: new Date(NOW - i * 60_000).toISOString(),
    requestId: `req_${i}`,
    sessionId: 's1',
    cwd: '/work/app',
    message: { id: `msg_${i}`, model: i % 3 ? 'claude-opus-5-5' : 'claude-sonnet-5-5', usage: { input_tokens: 10, output_tokens: 500, cache_read_input_tokens: 100_000, cache_creation_input_tokens: 2_000 } },
  })

test('a transcript of 2,000 replies is read within its budget, and counts every reply once', () => {
  const text = `${Array.from({ length: 2_000 }, (_, i) => reply(i)).join('\n')}\n`
  const agg = timed(1_500, `reading ${Math.round(text.length / 1024)} KiB of transcript`, () => parseTranscript(text, text.length, NOW))
  expect(agg.rows.reduce((s, r) => s + (r[2] ?? 0), 0)).toBe(2_000)
})

const cache = (): ScanCache => {
  const files: ScanCache['files'] = {}
  for (let f = 0; f < 200; f++) {
    files[`f${f}`] = {
      size: 1,
      mtimeMs: 1,
      sessionId: `s${f}`,
      cwd: `/work/project-${f % 20}`,
      last: NOW,
      models: ['claude-opus-5-5', 'claude-sonnet-5-5'],
      rows: Array.from({ length: 60 }, (_, i) => [Math.floor(NOW / HOUR) - f * 30 - i, i % 2, 3, 100, 2_000, 150_000, 4_000, 0, 250_000]),
    }
  }

  return { v: 2, files }
}

test('400 days of usage in 200 chats are summed and filtered within their budgets', () => {
  const c = cache()
  const hist = timed(1_500, 'summing 12,000 hour rows', () => summarize(c, NOW, [], 0))
  expect(hist.total.req).toBe(200 * 60 * 3)
  const sum = timed(800, 'filtering 12,000 hour rows', () => sumRange(c, parseFilter('range=30d model=opus', NOW), cwd => cwd.split('/').pop() ?? ''))
  expect(sum.total.req > 0 && sum.total.req < hist.total.req).toBe(true)
})

test('a device file of 200 KiB is encrypted and opened within its budget', () => {
  const key = sha256(utf8('key'))
  const nonce = new Uint8Array(12).fill(1)
  const plain = utf8('{"rows":[1,2,3,4,5,6,7,8]}'.repeat(8_000))
  const sealed = timed(3_000, `sealing ${Math.round(plain.length / 1024)} KiB`, () => seal(key, nonce, plain, utf8('bound')))
  const opened = timed(3_000, `opening ${Math.round(plain.length / 1024)} KiB`, () => open(key, nonce, sealed, utf8('bound')))
  expect(opened?.length).toBe(plain.length)
})

test('a handoff of 20,000 words is checked for credentials, and 2 MiB of another tool\'s log is passed over, within their budgets', () => {
  const handoff = 'The parser reads rows from the scan cache and folds them by hour. '.repeat(1_700)
  const clean = timed(600, `checking ${Math.round(handoff.length / 1024)} KiB for credentials`, () => redactSecrets(handoff))
  expect(clean.count).toBe(0)
  // Mostly long lines that are no usage: they are passed over without being parsed.
  const noise = JSON.stringify({ timestamp: new Date(NOW).toISOString(), type: 'response_item', payload: { type: 'message', content: 'x'.repeat(20_000) } })
  const usage = JSON.stringify({ timestamp: new Date(NOW).toISOString(), type: 'token_usage_record', payload: { response_id: 'r', model: 'gpt-x', usage: { input_tokens: 10, cached_input_tokens: 5, cache_write_input_tokens: 0, output_tokens: 3, reasoning_output_tokens: 1, total_tokens: 13 } } })
  const log = `${Array.from({ length: 100 }, (_, i) => (i % 10 === 0 ? usage.replace('"r"', `"r${i}"`) : noise)).join('\n')}\n`
  const parsed = timed(800, `passing over ${Math.round(log.length / 1024)} KiB of another tool's log`, () => parseCodex(log))
  expect(parsed.agg.rows[0]?.[2]).toBe(10)
})
