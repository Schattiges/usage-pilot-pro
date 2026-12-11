// Made by scripts/make-plugins.mjs from hooks/provider-files.ts: change it there.
import { hash } from './fmt.mjs'
import { dayFolders, exportLines, exportReplies, fileKey, parseCodex, parseGemini, providerName } from './providers.mjs'
                                                                          

                                                                                 
                                        
                                       
             
                                                   
                                                                         
 

const CHUNK = 2 * 1024 * 1024
const BUDGET = 48 * 1024 * 1024
const DAY = 86_400_000
const utf8 = new TextEncoder()

// The host decodes each byte range on its own. Reread a split UTF-8 character
// from its first byte before appending the next piece.
async function piece(disk      , file      , offset        , budget        ) {
  const length = Math.min(CHUNK, file.size - offset, budget)
  const raw = await disk.read(file.path, offset, length)
  const text = offset + length < file.size ? raw.replace(/\uFFFD+$/, '') : raw
  const bytes = utf8.encode(text).length
  if (!bytes || bytes > length) throw new Error('Log changed during reading or could not be decoded as UTF-8')

  return { text, bytes, length }
}

async function readWhole(disk      , file      ) {
  const parts           = []
  let offset = 0
  while (offset < file.size) {
    const part = await piece(disk, file, offset, CHUNK)
    offset += part.bytes
    parts.push(part.text)
  }

  return parts.join('')
}

async function signature(disk      , path        , at        )                  {
  if (!at) return ''
  const length = Math.min(at, 512)
  const first = await disk.read(path, 0, length)
  const last = at === length ? '' : await disk.read(path, at - length, length)

  return hash(JSON.stringify([first, last]))
}

export async function scanProviderFiles(disk      , provider               , root        , now        , held              ) {
  const files         = []
  const addFiles = (folder        , entries                  , match        ) => {
    const names = new Set(entries.filter(e => e.kind === 'file' && !e.isLink).map(e => e.name))
    for (const entry of entries) {
      if (entry.kind !== 'file' || entry.isLink || !match.test(entry.name)) continue
      // Gemini may leave the legacy snapshot alongside its JSONL migration.
      if (provider === 'gemini' && (entry.mtimeMs < now - 35 * DAY || names.has(`${entry.name}l`))) continue
      files.push({ ...entry, path: `${folder}/${entry.name}` })
    }
  }
  if (provider === 'codex') {
    for (const day of dayFolders(now, 35)) {
      const folder = `${root}/sessions/${day}`
      addFiles(folder, await disk.list(folder), /\.jsonl$/)
    }
  } else {
    for (const project of await disk.list(`${root}/tmp`)) {
      if (project.kind !== 'dir' || project.isLink) continue
      const chats = `${root}/tmp/${project.name}/chats`
      const entries = await disk.list(chats)
      addFiles(chats, entries, /^session-.*\.jsonl?$/)
      // Current Gemini CLI keeps subagent sessions one level below chats/.
      for (const entry of entries) {
        if (entry.kind !== 'dir' || entry.isLink) continue
        const folder = `${chats}/${entry.name}`
        addFiles(folder, await disk.list(folder), /\.jsonl?$/)
      }
    }
  }
  files.sort((a, b) => b.mtimeMs - a.mtimeMs || a.path.localeCompare(b.path))
  const cache               = { v: 1, files: {} }
  let budget = BUDGET
  let isPartial = false
  for (const file of files) {
    const key = fileKey(file.path)
    const was = held.files[key]
    if (was && was.size === file.size && was.mtimeMs === file.mtimeMs && (provider === 'gemini' || (was.signature !== undefined && was.at === file.size))) {
      cache.files[key] = was
      continue
    }
    if (was) cache.files[key] = was
    if (budget <= 0 || (provider === 'gemini' && file.size > budget)) {
      isPartial = true
      continue
    }
    try {
      if (provider === 'gemini') {
        budget -= file.size
        const agg = parseGemini(await readWhole(disk, file), file.path.endsWith('.jsonl'))
        if (agg) cache.files[key] = { ...agg, size: file.size, mtimeMs: file.mtimeMs }
        else isPartial = true
        continue
      }

      let agg                         = was
      if (was && (was.size > file.size || was.at > file.size || was.signature === undefined || was.signature !== await signature(disk, file.path, was.at))) {
        agg = undefined
        delete cache.files[key]
      }
      let offset = agg?.at ?? 0
      let carry = ''
      while (offset < file.size && budget > 0) {
        const part = await piece(disk, file, offset, budget)
        budget -= part.length
        const combined = carry + part.text
        const parsed = parseCodex(combined, agg)
        agg = parsed.agg
        carry = combined.slice(parsed.taken)
        offset += part.bytes
        agg.at = offset - utf8.encode(carry).length
      }
      if (offset < file.size) isPartial = true
      if (agg) cache.files[key] = { ...agg, size: file.size, mtimeMs: file.mtimeMs, signature: await signature(disk, file.path, agg.at) }
    } catch {
      isPartial = true
    }
  }

  const name = providerName(provider)
  const note = files.length === 0 ? `No ${name} session log was found for this report.`
    : isPartial ? `Some ${name} logs could not be fully read within the per-report limit or were unavailable. Figures may be incomplete.` : ''

  return { cache, note }
}

const EXPORT_FILE = /^(?:conversations(?:-\d+)?|MyActivity|My Activity)\.json$/i

/**
 * Reads a chat export the person selected: ChatGPT's or claude.ai's conversation
 * files, or the Gemini Apps activity of a Google Takeout. The kind is told from
 * the content. Nothing of it is stored: the report is worked out in memory.
 */
export async function exportReport(disk      , path        , stat          , now        )                    {
  const files         = []
  if (stat.kind === 'dir') {
    // A Takeout keeps the activity two folders down; the folder names follow the account's language, so both levels are looked at.
    const folders = [path]
    for (const entry of await disk.list(path)) {
      if (entry.kind !== 'dir' || entry.isLink || !/activity|aktivit|gemini|takeout/i.test(entry.name)) continue
      folders.push(`${path}/${entry.name}`)
      for (const inner of await disk.list(`${path}/${entry.name}`)) if (inner.kind === 'dir' && !inner.isLink && /gemini|activity|aktivit/i.test(inner.name)) folders.push(`${path}/${entry.name}/${inner.name}`)
    }
    for (const folder of folders.slice(0, 40)) {
      for (const f of await disk.list(folder)) if (f.kind === 'file' && !f.isLink && EXPORT_FILE.test(f.name)) files.push({ ...f, path: `${folder}/${f.name}` })
    }
  } else if (stat.kind === 'file' && /\.json$/i.test(path)) files.push({ ...stat, path })
  if (!files.length) {
    return [/\.zip$/i.test(path)
      ? 'That is the archive as downloaded. Extract it first, then select the extracted folder or its conversations.json.'
      : 'No export was found there. Select the extracted export folder or one of its JSON files: conversations.json from ChatGPT or claude.ai, or MyActivity.json from the Gemini Apps activity of a Google Takeout (exported as JSON).']
  }
  const replies = new Map                                       ()
  const kinds = new Set                                 ()
  let budget = BUDGET
  let loaded = 0
  for (const file of files.sort((a, b) => a.path.localeCompare(b.path))) {
    if (file.size > budget) continue
    budget -= file.size
    try {
      const kind = exportReplies(await readWhole(disk, file), replies)
      if (kind) {
        kinds.add(kind)
        loaded += 1
      }
    } catch {
      // A missing, unreadable or changed export contributes no replies.
    }
  }
  if (loaded === 0) return ['No readable chat export was found in the selection: it holds no ChatGPT or claude.ai conversations and no Gemini Apps activity as JSON, or it is over the 48 MiB read limit.']
  const lines = [...kinds].flatMap(kind => exportLines(kind, replies, now))
  if (loaded < files.length) lines.push(`Read ${loaded} of ${files.length} files. The rest were unreadable, unrecognized or over the 48 MiB read limit.`)

  return lines
}
