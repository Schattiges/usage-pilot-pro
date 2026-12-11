// Makes the two published plugins from this source: plugins/usage-pilot-pro and
// plugins/usage-pilot-lite. Each is a copy of hooks/ and types/ with the plugin
// id set, and a manifest of its own without the Edition setting (a published
// plugin is one edition for good).
//
//   node scripts/make-plugins.mjs          writes both folders
//   node scripts/make-plugins.mjs --check  fails if they are not up to date
//
// Run it after any change under hooks/, types/ or .claude-plugin/plugin.json.

import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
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
  },
  {
    id: 'usage-pilot-lite',
    brand: 'Usage Pilot Lite',
    description:
      'Usage Pilot Lite, the small edition: live limits and cache timer, cost per reply, what each of your devices used, token and cost stats, keep-warm, preflight and handoff. Runs lean, made for weak laptops. Imports your history from Usage Pilot.',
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

const same = (a, b) => (Buffer.isBuffer(a) ? Buffer.isBuffer(b) && a.equals(b) : a === b)
let stale = 0
for (const edition of EDITIONS) {
  const target = join(root, 'plugins', edition.id)
  const files = filesFor(edition)
  // The id must have landed everywhere it stands: a build with the development id left in it would share nothing.
  const hooks = files.get('hooks/register.tsx')
  if (hooks.includes(`plugin: '${DEV}'`) || !files.get('types/index.d.ts').includes(`'${edition.id}': {`) || !files.get('hooks/edition.ts').includes(`PLUGIN_ID: string = '${edition.id}'`)) {
    console.error(`${edition.id}: the plugin id was not set everywhere`)
    process.exit(1)
  }
  if (isCheck) {
    for (const [name, content] of files) {
      const path = join(target, name)
      const held = existsSync(path) ? readFileSync(path, Buffer.isBuffer(content) ? undefined : 'utf8') : undefined
      if (held === undefined || !same(content, held)) {
        console.error(`${edition.id}/${name} is not up to date`)
        stale += 1
      }
    }
    continue
  }
  rmSync(target, { recursive: true, force: true })
  for (const [name, content] of files) {
    mkdirSync(dirname(join(target, name)), { recursive: true })
    writeFileSync(join(target, name), content)
  }
  console.log(`${edition.id}: ${files.size} files`)
}
if (isCheck && stale > 0) {
  console.error('Run: node scripts/make-plugins.mjs')
  process.exit(1)
}
if (isCheck) console.log('plugins/ is up to date')
