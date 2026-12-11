// Help that needs no model: what each figure means, what leaves this
// computer, and which features are on. Plain text for /usage-help.

import type { Edition } from './edition'
import { BRAND } from './edition'

/** Each figure the plugin shows: what it is, where it comes from, and how far to trust it. */
export const GLOSSARY: readonly (readonly [string, string, string])[] = [
  ['cost', 'API-equivalent cost', 'Tokens counted from your transcripts, priced at API list prices. An estimate: on a subscription it is what the same usage would cost on the API, not what you pay.'],
  ['saved', 'Cache savings', 'What cache reads cost less than the same tokens as fresh input, at the model that read them. Measured from token counts; the price is the list price.'],
  ['hit rate', 'Cache hit rate', 'The share of prompt tokens read from the cache: cache reads over reads, writes and uncached input. Measured.'],
  ['cold start', 'Cold start', 'A request that had to write the context to the cache again, because the cache had run out or the prompt in front of it changed. Its extra cost is the write less the read it would have been.'],
  ['ttl', 'Cache lifetime (TTL)', 'How long a cache write lives without being read: five minutes or an hour. Taken from the app where it reports it, else from what your requests wrote.'],
  ['timer', 'Cache timer', 'Time until the cache runs out. The clock is the app\'s own where it reports one, else it starts at the last request that read or wrote the cache: then it is inferred, and says so.'],
  ['limit', 'Usage limit window', 'The 5-hour and 7-day windows of your plan, as the app reports them in percent. After a reset the figure shows "new" until the app reports a fresh one.'],
  ['reserve', 'Limit reserve', 'A part of each limit you set aside. Warnings and keep-warm treat the limit as full that much earlier. Local only: the provider does not know of it.'],
  ['pace', 'Pace', 'Usage so far against the time gone in a window or month, and where it lands if it goes on. A forecast from your own days, shown with what it is based on.'],
  ['keep-warm', 'Keep-warm ping', 'A tiny request that reads the cache so it does not run out while you are away. It costs a cache read. Off unless you turn it on; in smart mode it is sent only while it is expected to cost less than the cold start it avoids.'],
  ['break-even', 'Break-even', 'The point where more keep-warm pings, or a handoff, would cost more than what they save. Past it the plugin stops or says so.'],
  ['overhead', 'Plugin overhead', 'What this plugin\'s own model calls cost: keep-warm pings, preflight checks, auto effort and handoffs. Counted once, where each is made.'],
  ['context', 'Context size', 'The tokens every request re-reads. Reported by the app. The larger it is, the more each turn and each cold start costs.'],
  ['handoff', 'Handoff', 'A summary of this chat written by a model so you can go on in a fresh one with a small context. It is a model call and asks first.'],
  ['preflight', 'Preflight', 'A check of your prompt before it is sent: effort, plan, cost and a better wording. A model call; it runs when you ask, unless you set it to always.'],
  ['roi', 'Subscription value', 'The billing period\'s API-equivalent cost against your plan\'s price. It says what the usage would have cost on the API; a plan is not priced by tokens.'],
  ['confidence', 'Measured, reported, inferred, estimated', 'Measured: counted from token figures. Reported: the app said so. Inferred: worked out from other facts. Estimated: a forecast. Each figure that is not measured is labelled.'],
]

/**
 * The entries that match a word, or all of them. With a second language the
 * entry shows in it, and the word is looked for in both.
 */
export function explain(word: string, other?: Record<string, readonly [string, string]>): string[] {
  const q = word.trim().toLowerCase()
  const has = (text: string | undefined) => (text ?? '').toLowerCase().includes(q)
  const hits = q ? GLOSSARY.filter(([key, name, text]) => key.includes(q) || has(name) || has(text) || has(other?.[key]?.[0]) || has(other?.[key]?.[1])) : GLOSSARY
  if (hits.length === 0) return [`Nothing here explains "${word.trim()}". /usage-help glossary lists every figure.`]

  return hits.map(([key, name, text]) => `**${other?.[key]?.[0] ?? name}**: ${other?.[key]?.[1] ?? text}`)
}

export type NetworkFacts = {
  isStopped: boolean
  keepWarm: boolean
  preflight: string
  autoEffort: boolean
  target: string
  hasToken: boolean
  isEncrypted: boolean
}

/** Everything that can leave this computer, and whether it does now. */
export function networkLines(f: NetworkFacts): string[] {
  const on = (is: boolean) => (f.isStopped ? 'held by /usage-stop' : is ? 'on' : 'off')

  return [
    'Counting, pricing, forecasts, the import and every report run on this computer from files already here. Nothing is sent for them, and there is no telemetry.',
    `Keep-warm pings: ${on(f.keepWarm)}. Each is one small request to your model provider, through the app, with your chat's cached context.`,
    `Preflight: ${f.isStopped && f.preflight !== 'prefix' ? 'held by /usage-stop' : f.preflight}. A check sends your prompt and recent context to the helper model, through the app.`,
    `Auto effort: ${on(f.autoEffort)}. It asks the helper model once per prompt.`,
    'Handoff: only when you start one. It sends the chat to a model to summarise.',
    f.target === 'folder'
      ? `Device sync: ${on(true)}, to a folder you chose. This plugin writes one file per device there; whether that folder goes online is your sync tool's doing.`
      : f.target === 'gist'
        ? `Device sync: ${on(true)}, to a private GitHub gist (api.github.com) with the token from the secret setting.`
        : `Device sync: off${f.hasToken ? ' (a token is set but not used here)' : ''}.`,
    `What a device file holds: hourly token counts and costs per model, and the device's name. No prompts, no replies, no file paths, no project names, no token. With "Other providers" on, the same kind of counts for Codex and Gemini CLI go with it. More goes in only where you turned it on in "Sync: what to share".${f.isEncrypted ? ' It is encrypted with your passphrase before it is written.' : ' Set a sync passphrase to encrypt it.'}`,
    'Prices are a table inside the plugin; no price or exchange rate is looked up online.',
  ]
}

export type Feature = { name: string; edition: 'both' | 'pro'; state: string; how: string }

export function featureLines(edition: Edition, features: readonly Feature[], getPro = '/edition pro'): string[] {
  const lines = [`${BRAND[edition]} is running. What is on:`]
  for (const f of features) {
    const shut = f.edition === 'pro' && edition !== 'pro'
    lines.push(`${f.name}: ${shut ? 'Usage Pilot Pro only' : f.state} · ${shut ? getPro : f.how}`)
  }

  return lines
}

export const HELP = [
  '/usage-help glossary: what each figure means and how far to trust it',
  '/usage-help explain <word>: one figure, for example "cold start" or "reserve"',
  '/usage-help network: what can leave this computer, and whether it does now',
  '/usage-help features: what is on, and how to change it',
  '/usage-help commands: every command',
] as const
