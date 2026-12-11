// Plans by provider: what each costs a period, and the offers on it (a free
// week, a cheaper first months). All of it is what the person wrote into the
// setting "Plans": nothing is looked up, and no price is guessed.

import { dayKey } from './fmt'

const DAY = 86_400_000

/** An offer: `price` holds until the end of the day `until` names (kept as the start of the day after). */
export type Phase = { price: number; until: number }
export type Plan = { provider: string; name: string; price: number; phases: Phase[] }

/** The provider a plan's name belongs to, so "Claude Pro", "ChatGPT Plus" and "Codex" find their usage. */
export function providerOf(name: string): string {
  const n = name.toLowerCase()
  if (/claude|anthropic/.test(n)) return 'claude'
  if (/chatgpt|openai|codex|gpt/.test(n)) return 'chatgpt'
  if (/gemini|google/.test(n)) return 'gemini'

  return n.replace(/\s+/g, ' ').trim()
}

const priceOf = (word: string): number | undefined => {
  const w = word.trim().toLowerCase()
  if (w === 'free' || w === 'gratis' || w === 'kostenlos') return 0
  const m = /^\$?\s*(\d+(?:\.\d+)?)\s*(?:usd|\$)?$/.exec(w)

  return m ? Number(m[1]) : undefined
}

const dayAfter = (text: string): number | undefined => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text)
  if (!m) return undefined
  const start = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])).getTime()

  // A day the calendar does not have (02-31) would roll over into another one.
  return Number.isFinite(start) && dayKey(start) === text ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]) + 1).getTime() : undefined
}

/**
 * Reads the setting: `Claude Pro=20, free until 2026-12-18; ChatGPT=20, 10 until 2027-03-01; Gemini=free`.
 * One plan per `;` or line: a name, its usual price a period, then any offers, each a price (or "free") and the last day it holds.
 */
export function parsePlans(text: string): { plans: Plan[]; errors: string[] } {
  const plans: Plan[] = []
  const errors: string[] = []
  for (const entry of text.split(/[;\n]+/).map(s => s.trim()).filter(Boolean).slice(0, 12)) {
    const eq = entry.indexOf('=')
    const name = eq > 0 ? entry.slice(0, eq).replace(/[^\p{L}\p{N} .+-]/gu, '').trim().slice(0, 40) : ''
    const [base = '', ...offers] = eq > 0 ? entry.slice(eq + 1).split(',').map(s => s.trim()) : []
    const price = priceOf(base)
    if (!name || price === undefined) {
      errors.push(`"${entry.slice(0, 60)}" is no plan: write a name, =, and a price or "free" (Claude Pro=20)`)
      continue
    }
    const phases: Phase[] = []
    for (const offer of offers.filter(Boolean)) {
      const m = /^(.+?)\s+(?:until|bis|through)\s+(\S+)$/i.exec(offer)
      const offered = m ? priceOf(m[1] ?? '') : undefined
      const until = m ? dayAfter(m[2] ?? '') : undefined
      if (offered === undefined || until === undefined) errors.push(`"${offer.slice(0, 60)}" is no offer: write a price or "free", then "until" and a day (free until 2026-12-18)`)
      else phases.push({ price: offered, until })
    }
    const provider = providerOf(name)
    if (plans.some(p => p.provider === provider)) errors.push(`"${name}" is a second plan for ${provider}: the first one counts`)
    else plans.push({ provider, name, price, phases: phases.sort((a, b) => a.until - b.until) })
  }

  return { plans, errors }
}

/** What a plan costs at `t`, the offer that makes it so, and what it costs once that offer has ended. */
export function priceAt(plan: Plan, t: number): { price: number; until?: number; then?: number } {
  const i = plan.phases.findIndex(p => p.until > t)
  const phase = plan.phases[i]
  if (!phase) return { price: plan.price }

  return { price: phase.price, until: phase.until, then: plan.phases[i + 1]?.price ?? plan.price }
}

/** A plan's price as it is written on the plan: $20, $19.99. */
const usd = (n: number): string => `$${Number.isInteger(n) ? n : n.toFixed(2)}`
const priced = (n: number): string => (n === 0 ? 'free' : `${usd(n)} a period`)
const daysLeft = (until: number, t: number): number => Math.max(1, Math.ceil((until - t) / DAY))

/** One line for a plan: what holds now, until when, and what follows. */
export function planLine(plan: Plan, t: number): string {
  const now = priceAt(plan, t)
  if (now.until === undefined) return `**${plan.name}**: ${priced(now.price)}.`
  const left = daysLeft(now.until, t)

  return `**${plan.name}**: ${priced(now.price)} until ${dayKey(now.until - 1)} (${left} day${left === 1 ? '' : 's'} left), then ${priced(now.then ?? plan.price)}.`
}

export function planLines(plans: readonly Plan[], errors: readonly string[], t: number): string[] {
  if (plans.length === 0 && errors.length === 0) {
    return ['No plan is set. Write yours into the setting "Plans", with any offer on it: Claude Pro=20, free until 2026-12-18; ChatGPT=20, 10 until 2027-03-01; Gemini=free.']
  }
  const lines = plans.map(p => planLine(p, t))
  const now = plans.reduce((sum, p) => sum + priceAt(p, t).price, 0)
  const later = plans.reduce((sum, p) => sum + p.price, 0)
  if (plans.length > 0) lines.push(now === later ? `Together: ${priced(now)}.` : `Together: ${priced(now)} now, ${priced(later)} once every offer has ended.`)
  lines.push(...errors.map(e => `In the setting "Plans": ${e}.`))
  if (plans.length > 0) lines.push('These are the prices you wrote down, per billing period. Nothing is looked up, and a plan\'s own limits are not known here.')

  return lines
}

/** The offers that end within `days`, soonest first: what a person wants to hear before the price changes. */
export function endingOffers(plans: readonly Plan[], t: number, days = 3): { key: string; text: string }[] {
  const out: { until: number; key: string; text: string }[] = []
  for (const plan of plans) {
    const now = priceAt(plan, t)
    if (now.until === undefined || now.until - t > days * DAY || now.then === now.price) continue
    const left = daysLeft(now.until, t)
    out.push({
      until: now.until,
      // Said once when it comes near and once on its last day.
      key: `${plan.provider}:${now.until}:${left <= 1 ? 'last' : 'soon'}`,
      text: `${plan.name} is ${now.price === 0 ? 'free' : `at ${usd(now.price)}`} ${left <= 1 ? 'for the last day today' : `for ${left} more days`} (until ${dayKey(now.until - 1)}): after that it is ${priced(now.then ?? plan.price)}. Cancel before then if you do not want that.`,
    })
  }

  return out.sort((a, b) => a.until - b.until).map(({ key, text }) => ({ key, text }))
}
