// Context: what carrying on, compacting or handing off would cost, how good
// a handoff is, how fast the context grows, and what a prompt looks like
// before it is sent. Local arithmetic and text rules; no model is asked here.

import type { Bloat, TurnTag } from '../types'
import { dayKey, dur, tok, usd } from './fmt'
import { contextCost, priceOf } from './pricing'

// ------------------------------------------------------------ secrets

const SECRETS: readonly (readonly [string, RegExp])[] = [
  // A key whose end line was cut off is taken out to the end of the text: half a key is still a key.
  ['private key', /-----BEGIN [A-Z ]*PRIVATE KEY(?: BLOCK)?-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY(?: BLOCK)?-----|$)/g],
  // With a digit in it: sk_buff_queue_purge_reason is a name, not a key.
  ['API key', /\b(?:sk|pk|rk)[-_](?:ant-|proj-|live[-_]|test[-_])?(?=[A-Za-z0-9_-]*\d)[A-Za-z0-9_-]{20,}\b/g],
  ['GitLab token', /\bglpat-[A-Za-z0-9_-]{20,}/g],
  ['npm token', /\bnpm_[A-Za-z0-9]{36}\b/g],
  ['GitHub token', /\b(?:gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,})\b/g],
  ['AWS key', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/g],
  ['Slack token', /\b(?:xox[abprs]|xapp)-[A-Za-z0-9-]{10,}\b/g],
  ['Hugging Face token', /\bhf_[A-Za-z0-9]{30,}\b/g],
  ['Google key', /\bAIza[A-Za-z0-9_-]{30,}\b/g],
  ['JWT', /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g],
  ['bearer token', /\b(Bearer\s+)[A-Za-z0-9._~+/-]{20,}=*/gi],
  // Base64 mixes cases or holds a digit; "Basic authentication" is prose.
  ['basic auth', /\b(Basic\s+)(?=[A-Za-z0-9+/]*(?:\d|[a-z][A-Z]|=))[A-Za-z0-9+/]{12,}={0,2}/g],
  // The user may be empty (redis://:secret@host), and a password may hold # or ? unencoded.
  ['password in a URL', /(\b[a-z][a-z0-9+.-]{0,30}:\/\/[^\s:/@]{0,200}:)(?!\d{1,5}(?:[/?#\s]|$))[^\s/]{3,300}(@)/gi],
  // A quoted value is taken whole, words and all: a passphrase of several words is the shape this plugin recommends.
  ['secret value', /((?:passwor[dt]|kennwort|passwd|pwd|[_-]pass|secret|token|(?:api|access|private|encryption|signing)[_-]?key|client[_-]?secret|passphrase)(?:[_-]?(?:key|id|value))?(?:[_-]?base)?["']?\s*[=:]\s*)(["'])(?!\[redacted)[^"'\n]{6,}\2/gi],
  // As a command's flag, with a space where the others have = or a colon.
  ['secret value', /((?:--?(?:password|passwd|token|secret|passphrase|api[_-]?key|access[_-]?key)|\bcurl\b[^\n|;]{0,200}?\s-u)\s+)(?!\[redacted)(?=\S*[\d!@#$%^&*_+:-])\S{6,}/gi],
  // The name may be the end of a longer one (PGPASSWORD, accessToken, dbPassword).
  // A value after a credential's name counts only if it looks like one: a digit or symbol in it, and not one already taken out above.
  ['secret value', /((?:passwor[dt]|kennwort|passwd|pwd|[_-]pass|secret|token|(?:api|access|private|encryption|signing)[_-]?key|client[_-]?secret|passphrase)(?:[_-]?(?:key|id|value))?(?:[_-]?base)?["']?\s*[=:]\s*["']?)(?!\[redacted|[\/~.])(?=[^\s"',;]*[\d!@#$%^&*_+-])[^\s"',;]{6,}/gi],
]

/**
 * Takes likely credentials out of a text before it is shown, kept, exported
 * or handed on. What a key was for stays readable; the value does not.
 */
export function redactSecrets(text: string): { text: string; count: number; kinds: string[] } {
  let out = text
  let count = 0
  const kinds = new Set<string>()
  for (const [name, re] of SECRETS) {
    out = out.replace(re, (...found: unknown[]) => {
      count += 1
      kinds.add(name)
      // What a pattern keeps around the value (a name before it, an @ after it) are its groups: they come before the offset.
      const groups = found.slice(1, found.findIndex(x => typeof x === 'number'))
      const [lead, tail] = groups.map(g => (typeof g === 'string' ? g : ''))

      return `${lead ?? ''}[redacted ${name}]${tail ?? ''}`
    })
  }

  return { text: out, count, kinds: [...kinds] }
}

// ------------------------------------------------------------ handoff quality

const PARTS: readonly (readonly [string, RegExp])[] = [
  ['the goal', /^#+\s*.*\b(goal|ziel|objective)/im],
  ['decisions made', /^#+\s*.*\b(decision|entscheid|agreed|constraints?)/im],
  ['the current state', /^#+\s*.*\b(state|status|stand|progress|done|completed)/im],
  ['files changed', /^#+\s*.*\b(files?|dateien|changes|changed)/im],
  ['open questions', /^#+\s*.*\b(open|unknown|question|risk|offen|unklar)/im],
  ['next steps', /^#+\s*.*\b(next|todo|to do|pending|remaining|nächste)/im],
]

export type Quality = { score: number; missing: string[]; notes: string[] }

/** Whether a handoff says what the next chat needs: each part it should have, and what would trip the reader up. */
export function handoffQuality(text: string): Quality {
  const missing = PARTS.filter(([, re]) => !re.test(text)).map(([name]) => name)
  const notes: string[] = []
  const words = text.trim().split(/\s+/).length
  if (words < 80) notes.push(`it is only ${words} words long`)
  if (words > 2_500) notes.push(`it is ${words} words long: the new chat pays to re-read all of it on every request`)
  if (!/(?<![\w.-])[\w.-]{1,200}\.\w{1,6}\b|[\\/][\w.-]{1,200}[\\/]/.test(text)) notes.push('it names no file or path, so the next chat has to find its way again')
  if (/\b(as discussed|as above|see above|wie besprochen|siehe oben|the previous message)\b/i.test(text)) notes.push('it points at this conversation, which the next chat cannot see')
  if (/\b(TODO|TBD|\?\?\?)\b/.test(text) && missing.includes('next steps')) notes.push('it has loose TODO marks but no list of next steps')

  return { score: Math.max(0, Math.round(((PARTS.length - missing.length) / PARTS.length) * 100) - notes.length * 10), missing, notes }
}

export function qualityLines(q: Quality): string[] {
  return [
    `Handoff check: ${q.score} of 100.` + (q.missing.length === 0 && q.notes.length === 0 ? ' It has every part the next chat needs.' : ''),
    ...(q.missing.length > 0 ? [`Missing: ${q.missing.join(', ')}.`] : []),
    ...q.notes.map(n => `Watch out: ${n}.`),
    'Checked by rules on headings and wording: it cannot tell whether what is written is right.',
  ]
}

/** A person's own sections for the handoff, added to the built-in request. */
export function withTemplate(prompt: string, template: string): string {
  const sections = template.split(/[,;\n]+/).map(s => s.trim()).filter(Boolean).slice(0, 12)
  if (sections.length === 0) return prompt

  return `${prompt}\n\nUse exactly these sections, in this order, instead of the ones above:\n${sections.map(s => `## ${s.replace(/^#+\s*/, '').slice(0, 80)}`).join('\n')}`
}

// ------------------------------------------------------------ carry on, compact or hand off

export type ContextFacts = {
  contextTokens: number
  model: string
  ttl: '5m' | '1h'
  isWarm: boolean
  /** Tokens a turn usually adds to the context, and requests a turn usually makes. */
  growth: number
  steps: number
  /** How many more turns the chat is expected to run. */
  turns: number
  /** What a fresh chat starts with besides the handoff: system prompt and tools. */
  baseTokens: number
}

export type Way = { name: 'carry on' | 'compact' | 'hand off'; usd: number; first: number; note: string }

/** What one turn costs at a context of `tokens` that is warm: every request re-reads it, and the turn writes what it adds. */
const turnAt = (f: ContextFacts, tokens: number): number =>
  f.steps * contextCost(tokens, f.model, f.ttl).warm + priceOf(f.ttl === '1h' ? { write1h: f.growth } : { write5m: f.growth }, f.model)

const run = (f: ContextFacts, start: number): number => {
  let sum = 0
  for (let i = 0; i < f.turns; i++) sum += turnAt(f, start + i * f.growth)

  return sum
}

/**
 * The cost of the next `turns` turns each way. Compaction is taken to leave a
 * fifth of the context and a handoff about 3,000 tokens over what a fresh
 * chat starts with; both are assumptions, and said to be.
 */
export function ways(f: ContextFacts): Way[] {
  const here = contextCost(f.contextTokens, f.model, f.ttl)
  const read = f.isWarm ? here.warm : here.cold
  const summary = (out: number) => read + priceOf({ output: out }, f.model)
  const compactTo = Math.max(f.baseTokens, Math.round(f.contextTokens * 0.2))
  const handTo = f.baseTokens + 3_000
  const cold = (tokens: number) => contextCost(tokens, f.model, f.ttl).cold - contextCost(tokens, f.model, f.ttl).warm

  return [
    { name: 'carry on', first: f.isWarm ? 0 : here.cold - here.warm, usd: (f.isWarm ? 0 : here.cold - here.warm) + run(f, f.contextTokens), note: 'keeps everything, and every request re-reads all of it' },
    { name: 'compact', first: summary(4_000) + cold(compactTo), usd: summary(4_000) + cold(compactTo) + run(f, compactTo), note: `stays in this chat with a summary of about ${tok(compactTo)} tokens; details can be lost` },
    { name: 'hand off', first: summary(2_500) + cold(handTo), usd: summary(2_500) + cold(handTo) + run(f, handTo), note: `a fresh chat of about ${tok(handTo)} tokens that knows only what the handoff says` },
  ]
}

/** After how many requests a handoff has paid for itself, if ever. */
export function breakEven(f: ContextFacts): { requests: number; transition: number; perRequest: number } | undefined {
  const hand = ways(f)[2]
  const now = contextCost(f.contextTokens, f.model, f.ttl).warm
  const after = contextCost(f.baseTokens + 3_000, f.model, f.ttl).warm
  const perRequest = now - after
  if (!hand || perRequest <= 0) return undefined
  const transition = hand.first - (f.isWarm ? 0 : contextCost(f.contextTokens, f.model, f.ttl).cold - now)

  return { requests: Math.max(1, Math.ceil(transition / perRequest)), transition, perRequest }
}

export function waysLines(f: ContextFacts): string[] {
  if (f.contextTokens < 20_000) return [`The context is ${tok(f.contextTokens)} tokens: small enough that carrying on is the cheapest way.`]
  const all = ways(f)
  const best = [...all].sort((a, b) => a.usd - b.usd)[0]
  const even = breakEven(f)
  const lines = [`The next ${f.turns} turns (${f.steps} requests each, the context growing ${tok(f.growth)} a turn), from ${tok(f.contextTokens)} tokens now:`]
  for (const w of all) lines.push(`${w.name === best?.name ? '**' : ''}${w.name}${w.name === best?.name ? '**' : ''}: about ${usd(w.usd)}${w.first > 0.005 ? `, ${usd(w.first)} of it up front` : ''} · ${w.note}`)
  lines.push(
    even
      ? `A handoff costs about ${usd(even.transition)} to make and saves ${usd(even.perRequest)} on every request after it: it has paid for itself after ${even.requests} request${even.requests === 1 ? '' : 's'}.`
      : 'A handoff would not make requests cheaper here.',
  )
  lines.push('Estimates at list prices. That a compaction leaves a fifth and a fresh chat starts small are assumptions; what each loses in detail cannot be priced.')

  return lines
}

/** Whether to say "hand off now": only when it pays back well within the turns still expected. */
export function handoffAdvice(f: ContextFacts): string | undefined {
  const even = breakEven(f)
  if (!even || f.contextTokens < 60_000) return undefined
  const left = f.turns * f.steps

  return even.requests * 3 <= left ? `A handoff would pay for itself after about ${even.requests} requests (${usd(even.perRequest)} saved on each after that). /handoff writes one; /usage-pro context compares the ways.` : undefined
}

// ------------------------------------------------------------ growth and efficiency

export type Growth = { perTurn: number; low: number; high: number; turns: number }

/** How fast the context grows, from the sizes seen at the end of each turn. */
export function growth(turns: readonly TurnTag[]): Growth | undefined {
  const sizes = turns.map(t => t.ctx).filter((x): x is number => typeof x === 'number' && x > 0)
  const steps: number[] = []
  for (let i = 1; i < sizes.length; i++) {
    const d = (sizes[i] ?? 0) - (sizes[i - 1] ?? 0)
    // A drop is a compaction, not growth.
    if (d >= 0) steps.push(d)
  }
  if (steps.length < 3) return undefined
  const s = [...steps].sort((a, b) => a - b)
  const at = (q: number) => s[Math.min(s.length - 1, Math.floor(q * s.length))] ?? 0

  return { perTurn: Math.round(steps.reduce((a, b) => a + b, 0) / steps.length), low: at(0.25), high: at(0.75), turns: steps.length }
}

export function growthLines(turns: readonly TurnTag[], contextTokens: number, window: number, budget: number): string[] {
  const g = growth(turns)
  if (!g) return ['Context growth: needs four finished turns in this chat first.']
  // No growth is no end: "in about 0 turns" would say the opposite.
  const until = (limit: number, per: number): string => (limit <= contextTokens ? '0' : per > 0 ? String(Math.floor((limit - contextTokens) / per)) : 'many more')
  const lines = [`The context grows by about ${tok(g.perTurn)} tokens a turn (half of the turns between ${tok(g.low)} and ${tok(g.high)}; from ${g.turns} turns of this chat).`]
  if (window > 0) lines.push(`At that pace the window of ${tok(window)} is full in about ${until(window, g.perTurn)} turns (between ${until(window, g.high)} and ${until(window, g.low)}).`)
  if (budget > 0) lines.push(contextTokens >= budget ? `Your context budget of ${tok(budget)} is passed: the chat is at ${tok(contextTokens)}.` : `Your context budget of ${tok(budget)} is reached in about ${until(budget, g.perTurn)} turns.`)
  lines.push('A forecast from this chat alone: one large file read changes it at once.')

  return lines
}

/** How much of what every request re-reads is doing work, as one explainable figure. */
export function efficiencyLines(turns: readonly TurnTag[], contextTokens: number, outputTokens: number, requests: number, bloat: Bloat | null): string[] {
  if (requests < 3 || contextTokens <= 0) return ['Context efficiency: needs three requests in this chat first.']
  const perRequest = outputTokens / requests
  const ratio = contextTokens / Math.max(1, perRequest)
  const hit = turns.length > 0 ? turns.slice(-20).reduce((s, t) => s + t.hit, 0) / Math.min(20, turns.length) : 0
  const big = bloat ? bloat.items.filter(i => i.tokens > bloat.total * 0.05).length : 0
  const score = Math.max(0, Math.min(100, Math.round(100 - Math.log10(Math.max(10, ratio)) * 18 + hit * 30 - big * 4)))

  return [
    `Context efficiency: **${score} of 100**.`,
    `Each request re-reads ${tok(contextTokens)} tokens and writes about ${tok(Math.round(perRequest))}: ${Math.round(ratio)} tokens read for each one written.`,
    `${Math.round(hit * 100)}% of prompt tokens came from the cache over the last turns` + (bloat ? `; ${big} single item${big === 1 ? '' : 's'} hold more than 5% of the context each.` : '. Measure the context (Context tab) to see what fills it.'),
    'A high ratio is normal late in a long chat; a handoff or compaction resets it.',
  ]
}

// ------------------------------------------------------------ what changed in the context

export function bloatDiff(before: Bloat | null, after: Bloat | null): string[] {
  if (!after) return ['The context has not been measured yet: open the Context tab and press Measure.']
  if (!before) return [`Measured once, at ${tok(after.total)} tokens. Measure again later to see what changed.`]
  const kinds = new Map(before.kinds.map(k => [k.kind, k.tokens]))
  const there = new Set(after.kinds.map(k => k.kind))
  // A kind that is not listed any more is gone, unless the list is full and it only fell off its end.
  const gone = after.kinds.length < 12 ? before.kinds.filter(k => !there.has(k.kind)) : []
  const moved = [...after.kinds.map(k => ({ kind: k.kind, diff: k.tokens - (kinds.get(k.kind) ?? 0) })), ...gone.map(k => ({ kind: k.kind, diff: -k.tokens }))]
    .filter(k => Math.abs(k.diff) >= 500)
    .sort((a, b) => Math.abs(b.diff) - Math.abs(a.diff))
  const total = after.total - before.total
  const lines = [`Between the last two measurements (${dur(after.at - before.at)} apart) the context went from ${tok(before.total)} to ${tok(after.total)} tokens (${total >= 0 ? '+' : '−'}${tok(Math.abs(total))}).`]
  for (const k of moved.slice(0, 8)) lines.push(`${k.kind}: ${k.diff >= 0 ? '+' : '−'}${tok(Math.abs(k.diff))}`)
  if (moved.length === 0) lines.push('No kind of content changed by more than 500 tokens.')
  lines.push('Sizes by kind only: no message text is kept for this.')

  return lines
}

/** Context that looks avoidable. Each is a hint with its reason; the work may have needed it. */
export function wasteLines(bloat: Bloat | null, dismissed: readonly string[] = []): string[] {
  if (!bloat) return ['The context has not been measured yet: open the Context tab and press Measure.']
  const lines: string[] = []
  const seen = new Map<string, { n: number; tokens: number }>()
  for (const item of bloat.items) {
    const held = seen.get(item.label) ?? { n: 0, tokens: 0 }
    seen.set(item.label, { n: held.n + 1, tokens: held.tokens + item.tokens })
  }
  for (const [label, x] of seen) {
    if (x.n >= 2 && x.tokens >= 4_000 && !dismissed.includes(`again:${label.slice(0, 40)}`)) lines.push(`"${label.slice(0, 60)}" is in the context ${x.n} times (${tok(x.tokens)} tokens): the same thing read again. [again:${label.slice(0, 40)}]`)
  }
  for (const item of bloat.items) {
    if (item.tokens >= Math.max(15_000, bloat.total * 0.15) && !dismissed.includes(`big:${item.label.slice(0, 40)}`)) lines.push(`"${item.label.slice(0, 60)}" alone is ${tok(item.tokens)} tokens (${Math.round((item.tokens / bloat.total) * 100)}% of the context). [big:${item.label.slice(0, 40)}]`)
  }
  if (lines.length === 0) return ['Nothing in the measured context looks avoidable.']
  lines.push('These are hints: the work may have needed each of them. Nothing is removed for you. /usage-pro contextdiff dismiss <the tag in brackets> stops one showing in this chat.')

  return lines.slice(0, 10)
}

export type Compaction = { at: number; before: number; after: number }

export function compactionLines(list: readonly Compaction[], model: string, ttl: '5m' | '1h'): string[] {
  if (list.length === 0) return ['No compaction has happened in this chat.']
  const lines = list.slice(-6).map(c => {
    const kept = c.before > 0 ? Math.round((c.after / c.before) * 100) : 0
    const saved = contextCost(Math.max(0, c.before - c.after), model, ttl).warm

    return `Compacted from ${tok(c.before)} to ${tok(c.after)} tokens (${kept}% kept): each request after it reads ${usd(saved)} less, and the first one wrote the summary to the cache anew.`
  })
  lines.push('What the summary dropped cannot be seen from here: only the sizes are reported.')

  return lines
}

// ------------------------------------------------------------ a prompt before it is sent

/** About how many tokens a text is. An estimate: the provider's own count comes only with the reply. */
export function promptSize(text: string): { tokens: number; chars: number; words: number } {
  const chars = text.length
  // Prose runs near four characters a token; code, digits and non-Latin text run shorter.
  const dense = (text.match(/[^\sA-Za-z]/g) ?? []).length / Math.max(1, chars)

  return { tokens: Math.ceil(chars / (dense > 0.3 ? 3 : 4)), chars, words: text.trim() ? text.trim().split(/\s+/).length : 0 }
}

/** What a prompt leaves open that the answer depends on. Questions to ask yourself, from rules. */
export function clarifyLines(prompt: string): string[] {
  const text = prompt.trim()
  const out: string[] = []
  if (/^(fix|change|improve|update|do|make)\s+(it|this|that)\b|^(mach|ändere|verbessere)\s+(es|das)\b/i.test(text)) out.push('What exactly is "it"? Name the file, function or behaviour.')
  if (/\b(better|nicer|cleaner|faster|improve|optimi[sz]e|besser|schöner|schneller)\b/i.test(text) && !/\b(so that|because|by|until|measured|damit|weil|bis)\b/i.test(text)) out.push('Better by what measure? Say what done looks like.')
  if (/\b(fix|bug|error|crash|fehler|geht nicht)\b/i.test(text) && !/(error|exception|trace|expected|actual|instead|statt|erwartet)\s*[:=]|`|"/i.test(text)) out.push('What happens, and what should happen instead? An error text or the steps help.')
  if (text.length > 40 && /\b(implement|build|create|add|baue|erstelle)\b/i.test(text) && !/\b(test|tests|verify|check|prüf)/i.test(text)) out.push('How will it be checked? Say whether tests are wanted.')
  if (/\b(some|a few|several|etc|and so on|usw|einige)\b/i.test(text)) out.push('"Some" and "etc." leave the list open: name the items.')

  return out
}

/** Whether a prompt holds several tasks that could run apart. */
export function splitLines(prompt: string): string[] {
  const items = prompt.split(/(?:^|\n)\s*(?:[-*•]|\d+[.)])\s+/).slice(1).map(s => s.trim()).filter(s => s.length > 8)
  const chained = prompt.split(/\b(?:and then|after that|then also|danach|und dann|anschliessend|anschließend)\b/i).filter(s => s.trim().length > 12)
  const parts = items.length >= 3 ? items : chained.length >= 3 ? chained : []
  if (parts.length < 3) return ['This prompt reads as one task: nothing to split.']
  const linked = /\b(then|after|once|using the|based on|danach|nachdem|sobald)\b/i.test(prompt)

  return [
    `This prompt holds ${parts.length} tasks.`,
    linked ? 'They read as steps that build on each other: keep them in one chat, one after another, so each sees the last one\'s result.' : 'They read as independent: each could run in its own chat or subagent with a small context, instead of all carrying the whole.',
    `Splitting saves context when the parts share little: ${parts.length} small chats re-read less than one large one.`,
  ]
}

/** What changed between a prompt and its rewrite, word by word, for reading before it is used. */
export function promptDiff(before: string, after: string): string[] {
  const a = before.trim().split(/\s+/)
  const b = after.trim().split(/\s+/)
  if (a.join(' ') === b.join(' ')) return ['No change.']
  // Longest common subsequence over words; a prompt is short enough for the plain table.
  if (a.length * b.length > 400_000) return [`Rewritten: ${a.length} words before, ${b.length} after (too long to compare word by word).`]
  const lcs = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      const row = lcs[i]
      if (row) row[j] = a[i] === b[j] ? (lcs[i + 1]?.[j + 1] ?? 0) + 1 : Math.max(lcs[i + 1]?.[j] ?? 0, row[j + 1] ?? 0)
    }
  }
  const out: string[] = []
  let cut: string[] = []
  let add: string[] = []
  const flush = () => {
    if (cut.length > 0) out.push(`− ${cut.join(' ')}`)
    if (add.length > 0) out.push(`+ ${add.join(' ')}`)
    cut = []
    add = []
  }
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i] === b[j]) {
      flush()
      i++
      j++
    } else if (j < b.length && (i >= a.length || (lcs[i]?.[j + 1] ?? 0) >= (lcs[i + 1]?.[j] ?? 0))) {
      add.push(b[j++] ?? '')
    } else {
      cut.push(a[i++] ?? '')
    }
  }
  flush()

  return [`${a.length} words before, ${b.length} after.`, ...out.slice(0, 40)]
}

// ------------------------------------------------------------ preflight: calibration

export type Calibration = { at: number; predicted: number; actual: number; steps: number }

export function asCalibration(held: unknown): Calibration[] {
  return Array.isArray(held) ? (held as Calibration[]).filter(c => c && Number.isFinite(c.predicted) && c.predicted > 0 && Number.isFinite(c.actual) && c.actual > 0).slice(-60) : []
}

/** By how much preflight's estimates miss, from the turns that followed them. */
export function calibrate(list: readonly Calibration[]): { factor: number; n: number; spread: number; confidence: 'none' | 'low' | 'fair' | 'good' } {
  if (list.length < 3) return { factor: 1, n: list.length, spread: 0, confidence: 'none' }
  const ratios = list.map(c => c.actual / c.predicted).sort((a, b) => a - b)
  const at = (q: number) => ratios[Math.min(ratios.length - 1, Math.floor(q * ratios.length))] ?? 1
  const factor = at(0.5)
  const spread = at(0.75) / Math.max(1e-9, at(0.25))

  return { factor, n: list.length, spread, confidence: list.length >= 10 && spread < 2 ? 'good' : list.length >= 5 && spread < 4 ? 'fair' : 'low' }
}

export function calibrationLines(list: readonly Calibration[]): string[] {
  const c = calibrate(list)
  if (c.confidence === 'none') return [`Preflight has ${c.n} estimate${c.n === 1 ? '' : 's'} with a known outcome: three are needed before it corrects itself. Until then its figures are uncalibrated guesses.`]
  const way = c.factor > 1.15 ? `run low: turns cost ${c.factor.toFixed(1)}× what was estimated` : c.factor < 0.87 ? `run high: turns cost ${(1 / c.factor).toFixed(1)}× less than estimated` : 'are about right'

  return [
    `Preflight's estimates ${way} (median of ${c.n} turns).`,
    `Confidence: ${c.confidence}. Half of the turns land within a factor of ${c.spread.toFixed(1)} of each other.`,
    // The range an estimate is shown with runs from 0.55 to 1.9 times its figure: how often the turn landed inside it.
    `${list.filter(x => x.actual >= x.predicted * 0.55 && x.actual <= x.predicted * 1.9).length} of ${list.length} turns cost what the estimate's range said, before any correction.`,
    ...list.slice(-5).reverse().map(x => `${dayKey(x.at)}: estimated ${usd(x.predicted)}, cost ${usd(x.actual)} over ${x.steps} request${x.steps === 1 ? '' : 's'}`),
    'New estimates are corrected by that factor. Kept on this computer as numbers only: no prompt is stored for it.',
  ]
}

/** Whether a preflight check is worth its own cost for this prompt. */
export function preflightWorth(turnUsd: number, helperUsd: number, complexity: number): { isWorth: boolean; why: string } {
  if (complexity <= 1) return { isWorth: false, why: 'the prompt is small: a check costs more than it can save' }
  if (turnUsd < helperUsd * 5) return { isWorth: false, why: `the turn is estimated at ${usd(turnUsd)}, and the check itself costs about ${usd(helperUsd)}` }

  return { isWorth: true, why: `the turn is estimated at ${usd(turnUsd)}, the check at about ${usd(helperUsd)}: a better effort or prompt can save more than that` }
}
