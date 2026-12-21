// Usage Pilot for Codex and any other MCP client: a local MCP server over stdio.
// It reads the same files the Claude Code plugin reads (Claude Code transcripts,
// Codex and Gemini CLI logs, chat exports the person names) with the same
// counting code, which scripts/make-plugins.mjs copies from hooks/ into lib/.
//
// No dependency, no network, nothing written: every tool only reads. The
// edition comes from USAGE_PILOT_EDITION (lite or pro), which the plugin's
// .mcp.json sets.

import { closeSync, openSync, readSync, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { createInterface } from 'node:readline'
import { dayKey, tok, usd } from './lib/fmt.mjs'
import { guessNote, modelLabel, parseCustomRates, ratesFor, setCustomRates } from './lib/pricing.mjs'
import { exportReport, scanProviderFiles } from './lib/provider-files.mjs'
import { providerLines, providerName } from './lib/providers.mjs'
import { asCache, readTranscript, summarize } from './lib/scan.mjs'

const VERSION = '2.0.0-alpha.5'
const EDITION = process.env.USAGE_PILOT_EDITION === 'pro' ? 'pro' : 'lite'
const BRAND = EDITION === 'pro' ? 'Usage Pilot Pro' : 'Usage Pilot Lite'

// Prices of one's own, as the plugin's "Custom prices" setting takes them: model=input/output/read[@YYYY-MM-DD]; …
const custom = parseCustomRates(String(process.env.USAGE_PILOT_PRICES ?? ''))
setCustomRates(custom.revisions)

// ------------------------------------------------------------ the disk, as the plugin engine offers it

const slash = path => path.replace(/\\/g, '/')
const HOME = slash(homedir())

function cleanPath(raw) {
  const path = slash(String(raw ?? '').trim().replace(/^(["'])(.*)\1$/, '$2'))
  if (path === '~') return HOME
  if (path.startsWith('~/')) return `${HOME}${path.slice(1)}`

  return path.replace(/\/+$/, '')
}

function list(path) {
  try {
    return readdirSync(path, { withFileTypes: true }).map(d => {
      const full = `${path}/${d.name}`
      const isLink = d.isSymbolicLink()
      let size = 0
      let mtimeMs = 0
      try {
        const s = statSync(full)
        size = s.size
        mtimeMs = s.mtimeMs
      } catch {
        // A file gone while listing is listed without a size.
      }

      return { name: d.name, kind: d.isDirectory() ? 'dir' : d.isFile() ? 'file' : 'other', size, mtimeMs, isLink }
    })
  } catch {
    return []
  }
}

/** A byte range decoded as UTF-8, a split character at either end replaced, as the engine's `fs.read` answers. */
function read(path, offset, length) {
  const fd = openSync(path, 'r')
  try {
    const buf = Buffer.alloc(length)
    const got = readSync(fd, buf, 0, length, offset)

    return buf.subarray(0, got).toString('utf8')
  } finally {
    closeSync(fd)
  }
}

function stat(path) {
  try {
    const s = statSync(path)

    return { kind: s.isDirectory() ? 'dir' : s.isFile() ? 'file' : 'other', size: s.size, mtimeMs: s.mtimeMs }
  } catch {
    return undefined
  }
}

const disk = { list: async path => list(path), read: async (path, offset, length) => read(path, offset, length) }

// ------------------------------------------------------------ Claude Code transcripts

const claudeDir = () => cleanPath(process.env.CLAUDE_CONFIG_DIR || '~/.claude')

function listJsonl(dir, depth, out) {
  for (const entry of list(dir)) {
    const path = `${dir}/${entry.name}`
    if (entry.kind === 'file' && entry.name.endsWith('.jsonl')) out.push({ path, size: entry.size, mtimeMs: entry.mtimeMs })
    else if (entry.kind === 'dir' && !entry.isLink && depth > 0 && entry.name !== 'memory') listJsonl(path, depth - 1, out)
  }

  return out
}

/** Kept for the life of this server, so a second question reads only what was appended since. */
let claudeCache = asCache(undefined)

async function claudeHistory(now) {
  const root = `${claudeDir()}/projects`
  const found = listJsonl(root, 3, [])
  const next = { v: 2, files: {}, gone: {} }
  for (const f of found) {
    const was = claudeCache.files[f.path]
    try {
      next.files[f.path] = await readTranscript((offset, length) => disk.read(f.path, offset, length), f.size, f.mtimeMs, was)
    } catch {
      if (was) next.files[f.path] = was
    }
  }
  claudeCache = next

  return { history: summarize(next, now, [], found.length), root, files: found.length }
}

/** Named where a figure holds a model this version has no price for. In this server prices are set in its environment. */
function guessLines() {
  const note = guessNote(new Set(Object.values(claudeCache.files).flatMap(f => f.models)))

  return note ? [note.replace('in "Custom prices"', 'in USAGE_PILOT_PRICES in this MCP server\'s environment')] : []
}

// ------------------------------------------------------------ other providers

const held = { codex: { v: 1, files: {} }, gemini: { v: 1, files: {} } }

function providerRoot(provider) {
  if (provider === 'codex') return cleanPath(process.env.CODEX_HOME || '~/.codex')

  return `${cleanPath(process.env.GEMINI_CLI_HOME || '~')}/.gemini`
}

// No price table is held for other providers: tokens only, unless the person priced a model, as in the plugin.
function customPrice(model, at) {
  const r = ratesFor(model, at)

  return r.isCustom ? r.rates : undefined
}

const PRICE_HINT = 'goes in the setting "Custom prices"'
const PRICE_HERE = 'goes in the environment variable USAGE_PILOT_PRICES of this MCP server (in Codex: under [mcp_servers.<name>.env] in config.toml)'

async function providerReport(provider, now) {
  const got = await scanProviderFiles(disk, provider, providerRoot(provider), now, held[provider])
  held[provider] = got.cache

  return providerLines(provider, got.cache, now, customPrice, got.note).map(line => line.replace(PRICE_HINT, PRICE_HERE))
}

// ------------------------------------------------------------ text

const figures = b => `${usd(b.usd)} · ${b.req.toLocaleString('en-US')} requests · ${tok(b.input + b.cacheRead + b.write5m + b.write1h)} in · ${tok(b.output)} out · cache saved ${usd(b.saved)}`

function claudeLines(h, files) {
  if (files === 0) return ['**Claude Code**: no transcripts found on this computer.']
  const lines = [
    `**Claude Code** (${files} transcripts on this computer, at API list prices; a subscription is billed by plan, not by these figures)`,
    `Today: ${figures(h.today)}`,
    `This week: ${figures(h.week)}`,
    `This month: ${figures(h.month)}`,
    `All time: ${figures(h.total)}`,
  ]
  const models = h.models.filter(m => m.req > 0).slice(0, EDITION === 'pro' ? 8 : 3)
  if (models.length > 0) lines.push(`Models: ${models.map(m => `${m.label} ${usd(m.usd)}`).join(' · ')}`)
  lines.push(...guessLines())

  return lines
}

const BY = {
  day: h => h.days,
  week: h => h.weeks,
  month: h => h.months,
  model: h => h.models,
  project: h => h.projects,
  session: h => h.sessions,
  hour: h => h.dayHours,
  weekday: h => h.weekdays,
}

function tableLines(rows, limit) {
  const shown = rows.filter(r => r.req > 0 || rows.length <= 14).slice(0, limit)
  if (shown.length === 0) return ['Nothing used in this view.']
  const lines = ['| | Cost | Requests | Input | Output | Cache read |', '| --- | ---: | ---: | ---: | ---: | ---: |']
  for (const r of shown) lines.push(`| ${r.label} | ${usd(r.usd)} | ${r.req.toLocaleString('en-US')} | ${tok(r.input)} | ${tok(r.output)} | ${tok(r.cacheRead)} |`)

  return lines
}

// ------------------------------------------------------------ the tools

const LITE_TOOLS = [
  {
    name: 'usage_summary',
    description:
      "The person's AI usage on this computer as text: Claude Code today, this week, this month and all time (requests, tokens, cache savings and cost at API list prices), and Codex's own token use with the limits Codex last reported. Call it when they ask how much they have used or have left.",
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
]

const PRO_TOOLS = [
  {
    name: 'usage_breakdown',
    description: 'Claude Code usage on this computer as a table, by day (last 14), week (last 8), month (last 6), model, project, session, hour of day or weekday (both over the last 30 days). Costs at API list prices.',
    inputSchema: {
      type: 'object',
      properties: {
        by: { type: 'string', enum: Object.keys(BY), description: 'What each row is.' },
        limit: { type: 'integer', minimum: 1, maximum: 100, description: 'How many rows at most (default 20).' },
      },
      required: ['by'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'provider_usage',
    description: 'Token use of other AI coding tools from their own logs on this computer: Codex (CODEX_HOME or ~/.codex) and Gemini CLI (~/.gemini), today, 7 and 30 days, by model, with the limits Codex last reported. Shown apart from Claude.',
    inputSchema: {
      type: 'object',
      properties: { provider: { type: 'string', enum: ['codex', 'gemini', 'all'], description: 'Which tool (default all).' } },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'export_usage',
    description: 'Reads a chat data export the person names and counts it: ChatGPT or claude.ai (conversations.json or its folder) or the Gemini Apps activity of a Google Takeout (MyActivity.json). Token figures are estimates from text length. No text is kept.',
    inputSchema: {
      type: 'object',
      properties: { path: { type: 'string', description: 'Absolute path to the export folder or JSON file.' } },
      required: ['path'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
]

const TOOLS = EDITION === 'pro' ? [...LITE_TOOLS, ...PRO_TOOLS] : LITE_TOOLS

async function runTool(name, args) {
  const now = Date.now()
  if (!TOOLS.some(t => t.name === name)) throw new Error(`${BRAND} has no tool named ${name}.`)
  if (name === 'usage_summary') {
    const { history, files } = await claudeHistory(now)
    const lines = [`${BRAND} · ${dayKey(now)}`, '', ...claudeLines(history, files), '', ...(await providerReport('codex', now))]
    if (custom.errors.length > 0) lines.push('', `USAGE_PILOT_PRICES left out: ${custom.errors.join('; ')}`)
    if (EDITION === 'lite') lines.push('', 'Breakdowns by day, model and project, Gemini CLI and chat exports are in Usage Pilot Pro.')

    return lines.join('\n')
  }
  if (name === 'usage_breakdown') {
    const by = String(args?.by ?? '')
    const pick = BY[by]
    if (!pick) throw new Error(`"by" must be one of ${Object.keys(BY).join(', ')}.`)
    const limit = Math.max(1, Math.min(100, Number(args?.limit) || 20))
    const { history, files } = await claudeHistory(now)
    if (files === 0) return 'No Claude Code transcripts were found on this computer.'
    let rows = pick(history)
    if (by === 'model') rows = rows.map(r => ({ ...r, label: modelLabel(r.key) || r.label }))

    return [`Claude Code by ${by} (${files} transcripts, at API list prices)`, '', ...tableLines(rows, limit), ...guessLines().flatMap(line => ['', line])].join('\n')
  }
  if (name === 'provider_usage') {
    const which = args?.provider === 'codex' || args?.provider === 'gemini' ? [args.provider] : ['codex', 'gemini']
    const lines = []
    for (const provider of which) lines.push(...(await providerReport(provider, now)), '')

    return lines.join('\n').trim()
  }
  if (name === 'export_usage') {
    const path = cleanPath(args?.path)
    if (!/^(\/|[A-Za-z]:\/)/.test(path)) throw new Error('Give the absolute path of the export folder or JSON file.')
    const found = stat(path)
    if (!found) throw new Error('The export could not be opened: check the path.')

    return (await exportReport(disk, path, found, now)).join('\n')
  }
  throw new Error(`Unknown tool ${name}.`)
}

// ------------------------------------------------------------ MCP over stdio (newline-delimited JSON-RPC)

const send = message => process.stdout.write(`${JSON.stringify(message)}\n`)
const reply = (id, result) => send({ jsonrpc: '2.0', id, result })
const fail = (id, code, message) => send({ jsonrpc: '2.0', id, error: { code, message } })

async function handle(msg) {
  const { id, method, params } = msg
  const isRequest = id !== undefined && id !== null
  if (method === 'initialize') {
    return reply(id, {
      protocolVersion: typeof params?.protocolVersion === 'string' ? params.protocolVersion : '2025-06-18',
      capabilities: { tools: { listChanged: false } },
      serverInfo: { name: EDITION === 'pro' ? 'usage-pilot-pro' : 'usage-pilot-lite', title: BRAND, version: VERSION },
      instructions: `${BRAND} reads AI usage from files on this computer (Claude Code transcripts, Codex logs${EDITION === 'pro' ? ', Gemini CLI logs and chat exports' : ''}). Every tool only reads and makes no network request. Costs are at API list prices and are estimates where a tool says so.`,
    })
  }
  if (!isRequest) return
  if (method === 'ping') return reply(id, {})
  if (method === 'tools/list') return reply(id, { tools: TOOLS })
  if (method === 'tools/call') {
    try {
      const text = await runTool(params?.name, params?.arguments ?? {})

      return reply(id, { content: [{ type: 'text', text }] })
    } catch (e) {
      return reply(id, { content: [{ type: 'text', text: e instanceof Error ? e.message : String(e) }], isError: true })
    }
  }
  if (method === 'resources/list') return reply(id, { resources: [] })
  if (method === 'prompts/list') return reply(id, { prompts: [] })

  return fail(id, -32601, `Method not found: ${method}`)
}

// One at a time, in order: a scan is not started twice over the same cache.
let queue = Promise.resolve()
createInterface({ input: process.stdin }).on('line', line => {
  if (!line.trim()) return
  let msg
  try {
    msg = JSON.parse(line)
  } catch {
    return fail(null, -32700, 'Parse error')
  }
  queue = queue.then(() => handle(msg)).catch(e => {
    if (msg?.id !== undefined) fail(msg.id, -32603, e instanceof Error ? e.message : String(e))
  })
})
