// Release notes from the changelog, and the checks a release must pass.
//
//   node scripts/release-notes.mjs            prints the notes of the manifest's version
//   node scripts/release-notes.mjs 2.0.0      prints the notes of that version
//   node scripts/release-notes.mjs --check    fails if the manifest, the two published
//                                             plugins and the changelog disagree on the version
//   node scripts/release-notes.mjs --check --tag v2.0.0
//                                             also fails if the tag is not that version
//   node scripts/release-notes.mjs --channel  prints "beta" for a pre-release version, else "stable"

import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const args = process.argv.slice(2)
const read = path => readFileSync(join(root, path), 'utf8')
const versionOf = path => JSON.parse(read(path)).version

/** A version with a hyphen (2.0.0-alpha.1) is a pre-release and goes to the beta channel only. */
export const channelOf = version => (version.includes('-') ? 'beta' : 'stable')

/** The changelog's section for one version, without its heading; undefined where there is none. */
export function notesFor(changelog, version) {
  const lines = changelog.replace(/\r\n/g, '\n').split('\n')
  const isHeading = line => /^## /.test(line)
  const start = lines.findIndex(line => isHeading(line) && line.slice(3).trim().split(/\s+/)[0] === version)
  if (start < 0) return undefined
  let end = lines.findIndex((line, i) => i > start && isHeading(line))
  if (end < 0) end = lines.length

  return lines.slice(start + 1, end).join('\n').trim()
}

function fail(message) {
  console.error(message)
  process.exit(1)
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === join(process.argv[1])
if (isMain) {
  const manifest = versionOf('.claude-plugin/plugin.json')
  const named = args.find(a => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--tag')
  const version = named ?? manifest

  if (args.includes('--channel')) {
    console.log(channelOf(version))
  } else if (args.includes('--check')) {
    for (const id of ['usage-pilot-pro', 'usage-pilot-lite']) {
      const held = versionOf(`plugins/${id}/.claude-plugin/plugin.json`)
      if (held !== manifest) fail(`plugins/${id} is at ${held}, the source at ${manifest}. Run: node scripts/make-plugins.mjs`)
    }
    // The version the plugin itself reports (in diagnostics and in a device file) is a constant in the source.
    const said = /const VERSION = '([^']+)'/.exec(read('hooks/register.tsx'))?.[1]
    if (said !== manifest) fail(`hooks/register.tsx says VERSION ${said}, the manifest ${manifest}`)
    if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(manifest)) fail(`"${manifest}" is not a version like 2.0.0 or 2.0.0-beta.1`)
    const notes = notesFor(read('CHANGELOG.md'), manifest)
    if (notes === undefined) fail(`CHANGELOG.md has no section "## ${manifest}"`)
    if (!notes) fail(`The section "## ${manifest}" in CHANGELOG.md is empty`)
    const tag = args.includes('--tag') ? args[args.indexOf('--tag') + 1] : undefined
    if (tag !== undefined && tag !== `v${manifest}`) fail(`The tag is ${tag}, the manifest says v${manifest}`)
    console.log(`${manifest} (${channelOf(manifest)}): the manifest, the source, both plugins and the changelog agree`)
  } else {
    const notes = notesFor(read('CHANGELOG.md'), version)
    if (!notes) fail(`CHANGELOG.md has no notes for ${version}`)
    const lead =
      channelOf(version) === 'beta'
        ? `**Pre-release.** Install it from the \`beta\` channel: add the marketplace as \`Schattiges/usage-pilot-pro#beta\`.\n\n`
        : ''
    console.log(`${lead}${notes}`)
  }
}
