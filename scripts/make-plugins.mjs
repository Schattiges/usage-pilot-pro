// Makes the published plugins from this source: plugins/usage-pilot-pro and
// plugins/usage-pilot-lite for Claude Code and Cowork (each a copy of hooks/ and
// types/ with the plugin id set, and a manifest of its own without the Edition
// setting: a published plugin is one edition for good), and
// plugins/usage-pilot-pro-codex and plugins/usage-pilot-lite-codex for Codex and
// other MCP clients (codex/server.mjs, the counting code from hooks/ turned into
// JavaScript, a skill) with their marketplace in .agents/plugins. Needs Node 22.13
// or later, for its TypeScript stripping.
//
//   node scripts/make-plugins.mjs          writes both folders
//   node scripts/make-plugins.mjs --check  fails if they are not up to date
//
// Run it after any change under hooks/, types/, codex/ or .claude-plugin/plugin.json.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const DEV = 'usage-pro'
const isCheck = process.argv.includes('--check')

const EDITIONS = [
  {
    id: 'usage-pilot-pro',
    brand: 'Usage Pilot Pro',
    description:
      'Usage Pilot Pro, the full edition: live limits and cache timer, cost per reply, what each of your devices used, token and cost stats, keep-warm, preflight, handoff, plus insights, over seventy local reports, routing, a request and tool log, backups, profiles and diagnostics. Made for strong computers. Imports your history from Usage Pilot.',
    codex:
      'Usage Pilot Pro for Codex and other MCP clients: Claude Code and Codex usage, cost and limits from the files on this computer, with tables by day, week, month, model, project and session, Gemini CLI logs, and ChatGPT, claude.ai and Google Takeout exports. Reads only; no network.',
  },
  {
    id: 'usage-pilot-lite',
    brand: 'Usage Pilot Lite',
    description:
      'Usage Pilot Lite, the small edition: live limits and cache timer, cost per reply, what each of your devices used, token and cost stats, keep-warm, preflight and handoff. Runs lean, made for weak laptops. Imports your history from Usage Pilot.',
    codex:
      'Usage Pilot Lite for Codex and other MCP clients: Claude Code and Codex usage, cost and the limits Codex last reported, from the files on this computer. Reads only; no network.',
  },
]

/** The places the plugin id stands as a literal: state atoms, the state's type, the tool's name, and the id itself. */
function withId(text, id) {
  return text
    .replaceAll(`plugin: '${DEV}'`, `plugin: '${id}'`)
    .replaceAll(`    '${DEV}': {`, `    '${id}': {`)
    .replaceAll(`mcp__${DEV}__`, `mcp__${id}__`)
    .replaceAll(`PLUGIN_ID: string = '${DEV}'`, `PLUGIN_ID: string = '${id}'`)
}

function filesFor(edition) {
  const out = new Map()
  for (const folder of ['hooks', 'types']) {
    for (const name of readdirSync(join(root, folder)).sort()) {
      out.set(`${folder}/${name}`, withId(readFileSync(join(root, folder, name), 'utf8'), edition.id))
    }
  }
  const manifest = JSON.parse(readFileSync(join(root, '.claude-plugin/plugin.json'), 'utf8'))
  manifest.name = edition.id
  manifest.description = edition.description
  delete manifest.userConfig.edition
  out.set('.claude-plugin/plugin.json', `${JSON.stringify(manifest, null, 2)}\n`)
  out.set('.claude-plugin/icon.png', readFileSync(join(root, '.claude-plugin/icon.png')))
  out.set('LICENSE', readFileSync(join(root, 'LICENSE'), 'utf8'))
  out.set(
    'README.md',
    `# ${edition.brand}\n\nThis folder is made by \`scripts/make-plugins.mjs\` from the source at the top of the repository: change the source there, not here. What the plugin does, its commands and what leaves your computer are in the [README](../../README.md) there; the license is [MIT](LICENSE).\n\n## Install\n\n\`\`\`text\n/plugin install ${edition.id} --marketplace Schattiges/usage-pilot-pro\n\`\`\`\n`,
  )

  return out
}

// ------------------------------------------------------------ Codex (and any MCP client)

/** The counting code the MCP server shares with the Claude plugin, turned into plain JavaScript. */
const CORE = ['fmt', 'pricing', 'scan', 'providers', 'provider-files']

function coreFiles() {
  const out = new Map()
  for (const name of CORE) {
    const source = readFileSync(join(root, 'hooks', `${name}.ts`), 'utf8')
    const js = stripTypeScriptTypes(source, { mode: 'strip' })
      // Type-only imports are gone; what is left are relative imports, which Node wants with their extension.
      .replace(/from '(\.\/[^']+)'/g, "from '$1.mjs'")
    if (/from '\.\.\//.test(js)) throw new Error(`hooks/${name}.ts imports a value from outside hooks/`)
    out.set(`server/lib/${name}.mjs`, `// Made by scripts/make-plugins.mjs from hooks/${name}.ts: change it there.\n${js}`)
  }

  return out
}

function codexFilesFor(edition, version, core) {
  const id = `${edition.id}-codex`
  const isPro = edition.id.endsWith('-pro')
  const out = new Map(core)
  out.set('server/server.mjs', readFileSync(join(root, 'codex/server.mjs'), 'utf8').replace("'__VERSION__'", `'${version}'`))
  const proTools = isPro
    ? [
        '- `usage_breakdown`: Claude Code as a table by `day`, `week`, `month`, `model`, `project`, `session`, `hour` or `weekday`.',
        '- `provider_usage`: Codex and Gemini CLI from their own logs (`provider`: `codex`, `gemini` or `all`).',
        '- `export_usage`: counts a ChatGPT, claude.ai or Google Takeout (Gemini) data export at a path the person gives.',
        '',
      ].join('\n')
    : '\nBreakdowns by day, model or project, Gemini CLI and chat exports are in Usage Pilot Pro: say so when asked for them.\n\n'
  out.set(
    'skills/usage-pilot/SKILL.md',
    readFileSync(join(root, 'codex/SKILL.md'), 'utf8')
      .replaceAll('__BRAND__', edition.brand)
      .replaceAll('__SERVER__', edition.id)
      .replace('__PRO_DESC__', isPro ? ', Gemini CLI and chat exports' : '')
      .replace('__PRO_TOOLS__\n', proTools)
      .replace('__PRO_EXPORT__', isPro ? ', except what an export holds' : ''),
  )
  out.set(
    '.mcp.json',
    `${JSON.stringify(
      {
        mcpServers: {
          [edition.id]: {
            command: 'node',
            args: ['./server/server.mjs'],
            cwd: '.',
            env: { USAGE_PILOT_EDITION: isPro ? 'pro' : 'lite' },
            env_vars: ['HOME', 'USERPROFILE', 'CODEX_HOME', 'CLAUDE_CONFIG_DIR', 'GEMINI_CLI_HOME'],
            startup_timeout_sec: 20,
            tool_timeout_sec: 120,
          },
        },
      },
      null,
      2,
    )}\n`,
  )
  out.set(
    '.codex-plugin/plugin.json',
    `${JSON.stringify(
      {
        name: id,
        version,
        description: edition.codex,
        author: { name: 'Schattiges' },
        homepage: 'https://github.com/Schattiges/usage-pilot-pro',
        repository: 'https://github.com/Schattiges/usage-pilot-pro',
        license: 'MIT',
        keywords: ['tokens', 'usage', 'limits', 'cost', 'codex', 'claude'],
        skills: './skills/',
        mcpServers: './.mcp.json',
        interface: {
          displayName: edition.brand,
          shortDescription: isPro ? 'AI usage, cost and limits, in depth' : 'AI usage, cost and limits at a glance',
          longDescription: edition.codex,
          developerName: 'Schattiges',
          category: 'Productivity',
          capabilities: ['Read'],
          websiteURL: 'https://github.com/Schattiges/usage-pilot-pro',
          defaultPrompt: ['How much did I use today?'],
          composerIcon: './assets/icon.png',
          logo: './assets/icon.png',
        },
      },
      null,
      2,
    )}\n`,
  )
  out.set('assets/icon.png', readFileSync(join(root, '.claude-plugin/icon.png')))
  out.set('LICENSE', readFileSync(join(root, 'LICENSE'), 'utf8'))
  out.set(
    'README.md',
    `# ${edition.brand} for Codex\n\nThis folder is made by \`scripts/make-plugins.mjs\` from the source at the top of the repository: change the source there, not here. What it does is in the [README](../../README.md#codex-chatgpt-and-other-mcp-clients) there; the license is [MIT](LICENSE).\n\n## Install\n\n\`\`\`text\ncodex plugin marketplace add Schattiges/usage-pilot-pro\n\`\`\`\n\nThen run \`codex\`, open \`/plugins\` and install **${edition.brand}**. It needs Node.js 18 or later on the PATH.\n`,
  )

  return { id, files: out }
}

const same = (a, b) => (Buffer.isBuffer(a) ? Buffer.isBuffer(b) && a.equals(b) : a === b)
let stale = 0

function writeOrCheck(id, target, files) {
  if (isCheck) {
    for (const [name, content] of files) {
      const path = join(target, name)
      const held = existsSync(path) ? readFileSync(path, Buffer.isBuffer(content) ? undefined : 'utf8') : undefined
      if (held === undefined || !same(content, held)) {
        console.error(`${id}/${name} is not up to date`)
        stale += 1
      }
    }
    return
  }
  rmSync(target, { recursive: true, force: true })
  for (const [name, content] of files) {
    mkdirSync(dirname(join(target, name)), { recursive: true })
    writeFileSync(join(target, name), content)
  }
  console.log(`${id}: ${files.size} files`)
}

const version = JSON.parse(readFileSync(join(root, '.claude-plugin/plugin.json'), 'utf8')).version
const core = coreFiles()
for (const edition of EDITIONS) {
  const { id, files } = codexFilesFor(edition, version, core)
  writeOrCheck(id, join(root, 'plugins', id), files)
}
writeOrCheck(
  'codex marketplace',
  join(root, '.agents/plugins'),
  new Map([
    [
      'marketplace.json',
      `${JSON.stringify(
        {
          name: 'usage-pilot-pro',
          interface: { displayName: 'Usage Pilot' },
          plugins: EDITIONS.map(edition => ({
            name: `${edition.id}-codex`,
            source: { source: 'local', path: `./plugins/${edition.id}-codex` },
            policy: { installation: 'AVAILABLE', authentication: 'ON_USE' },
            category: 'Productivity',
          })),
        },
        null,
        2,
      )}\n`,
    ],
  ]),
)

for (const edition of EDITIONS) {
  const target = join(root, 'plugins', edition.id)
  const files = filesFor(edition)
  // The id must have landed everywhere it stands: a build with the development id left in it would share nothing.
  const hooks = files.get('hooks/register.tsx')
  if (hooks.includes(`plugin: '${DEV}'`) || !files.get('types/index.d.ts').includes(`'${edition.id}': {`) || !files.get('hooks/edition.ts').includes(`PLUGIN_ID: string = '${edition.id}'`)) {
    console.error(`${edition.id}: the plugin id was not set everywhere`)
    process.exit(1)
  }
  writeOrCheck(edition.id, target, files)
}
if (isCheck && stale > 0) {
  console.error('Run: node scripts/make-plugins.mjs')
  process.exit(1)
}
if (isCheck) console.log('plugins/ is up to date')
