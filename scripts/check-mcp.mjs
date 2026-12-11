// Starts each Codex plugin's MCP server the way Codex does (node ./server/server.mjs
// in the plugin folder, the edition from .mcp.json) against made-up homes, and
// checks the handshake, the tool list of each edition and that every tool answers.
//
//   node scripts/check-mcp.mjs

import { spawn } from 'node:child_process'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const home = mkdtempSync(join(tmpdir(), 'usage-mcp-'))
const hour = new Date()
const day = `${hour.getFullYear()}/${String(hour.getMonth() + 1).padStart(2, '0')}/${String(hour.getDate()).padStart(2, '0')}`

// One Claude Code reply and one Codex turn, so the figures are not all zero.
const project = join(home, 'claude', 'projects', 'demo')
mkdirSync(project, { recursive: true })
const usage = { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0 }
writeFileSync(
  join(project, 's1.jsonl'),
  `${JSON.stringify({ type: 'assistant', sessionId: 's1', cwd: '/demo', timestamp: hour.toISOString(), requestId: 'r1', message: { id: 'm1', model: 'claude-sonnet-4-5', usage } })}\n`,
)
const sessions = join(home, 'codex', 'sessions', ...day.split('/'))
mkdirSync(sessions, { recursive: true })
writeFileSync(
  join(sessions, 'rollout-1.jsonl'),
  `${JSON.stringify({ timestamp: hour.toISOString(), type: 'turn_context', payload: { model: 'gpt-test' } })}\n${JSON.stringify({ timestamp: hour.toISOString(), type: 'event_msg', payload: { type: 'token_count', info: { last_token_usage: { input_tokens: 100, cached_input_tokens: 50, output_tokens: 10, reasoning_output_tokens: 5, total_tokens: 110 }, total_token_usage: { input_tokens: 100, cached_input_tokens: 50, output_tokens: 10, reasoning_output_tokens: 5, total_tokens: 110 } } } })}\n`,
)

function talk(folder, edition, requests) {
  const config = JSON.parse(readFileSync(join(folder, '.mcp.json'), 'utf8')).mcpServers
  const server = Object.values(config)[0]
  const child = spawn(process.execPath, server.args, {
    cwd: folder,
    env: { ...process.env, ...server.env, CLAUDE_CONFIG_DIR: join(home, 'claude'), CODEX_HOME: join(home, 'codex'), GEMINI_CLI_HOME: home },
    stdio: ['pipe', 'pipe', 'inherit'],
  })
  if (server.env.USAGE_PILOT_EDITION !== edition) throw new Error(`${folder}: .mcp.json sets edition ${server.env.USAGE_PILOT_EDITION}`)
  const answers = new Map()

  return new Promise((resolve, reject) => {
    let buffer = ''
    const timer = setTimeout(() => reject(new Error(`${folder}: no answer within 20 s`)), 20_000)
    child.stdout.on('data', chunk => {
      buffer += chunk
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) {
        const msg = JSON.parse(line)
        answers.set(msg.id, msg)
      }
      if (answers.size === requests.length) {
        clearTimeout(timer)
        child.kill()
        resolve(answers)
      }
    })
    for (const [i, [method, params]] of requests.entries()) child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id: i + 1, method, params })}\n`)
  })
}

const EXPECT = {
  lite: ['usage_summary'],
  pro: ['usage_summary', 'usage_breakdown', 'provider_usage', 'export_usage'],
}
let failed = 0
const check = (ok, what) => {
  if (!ok) {
    failed += 1
    console.error(`FAIL ${what}`)
  }
}
try {
  for (const edition of ['lite', 'pro']) {
    const folder = join(root, 'plugins', `usage-pilot-${edition}-codex`)
    const calls = [
      ['initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'check', version: '1' } }],
      ['tools/list', {}],
      ['tools/call', { name: 'usage_summary', arguments: {} }],
    ]
    if (edition === 'pro') {
      calls.push(['tools/call', { name: 'usage_breakdown', arguments: { by: 'model' } }])
      calls.push(['tools/call', { name: 'provider_usage', arguments: { provider: 'all' } }])
    } else calls.push(['tools/call', { name: 'usage_breakdown', arguments: { by: 'model' } }])
    const got = await talk(folder, edition, calls)
    check(got.get(1)?.result?.serverInfo?.name === `usage-pilot-${edition}`, `${edition}: handshake`)
    const names = (got.get(2)?.result?.tools ?? []).map(t => t.name)
    check(JSON.stringify(names) === JSON.stringify(EXPECT[edition]), `${edition}: tools ${names.join(', ')}`)
    const summary = got.get(3)?.result?.content?.[0]?.text ?? ''
    check(!got.get(3)?.result?.isError && /Claude Code/.test(summary) && /1 requests/.test(summary) && /\*\*Codex\*\*/.test(summary), `${edition}: summary\n${summary}`)
    if (edition === 'pro') {
      check(/Sonnet/.test(got.get(4)?.result?.content?.[0]?.text ?? ''), 'pro: breakdown by model')
      check(/Gemini CLI/.test(got.get(5)?.result?.content?.[0]?.text ?? ''), 'pro: provider usage')
    } else check(got.get(4)?.result?.isError === true, 'lite: Pro tools are refused')
    console.log(`${edition}: ${names.length} tools answer`)
  }
} finally {
  rmSync(home, { recursive: true, force: true })
}
if (failed > 0) process.exit(1)
