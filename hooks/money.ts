// Money views: the billing period, what a subscription is worth at API prices,
// the same usage at other prices, where the cost went, pace against a limit.
// All of it is arithmetic on what the plugin already counted. Every figure
// is an API-equivalent estimate and is labelled so: none is a bill.

import type { Bucket, History, LimitWindow } from '../types'
import { clock, dayKey, dur, pct, usd, windowMs, windowName } from './fmt'
import { CURRENT, FAMILIES, modelLabel, priceOf } from './pricing'

const DAY = 86_400_000

// ------------------------------------------------------------ billing period

export type Period = { start: number; end: number; days: number; elapsedDays: number }

/** The day of a month a period turns over on, held to the month's length: the 31st is the 30th in April. */
const turn = (year: number, month: number, day: number): Date => new Date(year, month, Math.min(day, new Date(year, month + 1, 0).getDate()))

/**
 * The billing period `now` lies in, for a cycle that starts on `day` of each
 * month, in local time. Built from calendar dates, so a short month and a
 * change of the clocks leave it whole.
 */
export function billingPeriod(now: number, day: number): Period {
  const on = Math.min(31, Math.max(1, Math.round(day) || 1))
  const d = new Date(now)
  let start = turn(d.getFullYear(), d.getMonth(), on)
  if (start.getTime() > now) start = turn(d.getFullYear(), d.getMonth() - 1, on)
  const end = turn(start.getFullYear(), start.getMonth() + 1, on)
  const days = Math.round((end.getTime() - start.getTime()) / DAY)

  return { start: start.getTime(), end: end.getTime(), days, elapsedDays: Math.max(0, (now - start.getTime()) / DAY) }
}

// ------------------------------------------------------------ subscription

export type Roi = { value: number; price: number; multiple: number; projected: number; projectedMultiple: number; daysLeft: number }

/** What the period's usage would have cost at API prices, against what the plan costs. */
export function roi(periodUsd: number, price: number, period: Period): Roi {
  // The first hours of a period say little of its pace.
  const projected = period.elapsedDays < 0.5 ? periodUsd : (periodUsd / period.elapsedDays) * period.days

  return {
    value: periodUsd,
    price,
    multiple: price > 0 ? periodUsd / price : 0,
    projected,
    projectedMultiple: price > 0 ? projected / price : 0,
    daysLeft: Math.max(0, Math.ceil(period.days - period.elapsedDays)),
  }
}

/** Prices to compare the same period against: positive numbers from a list like "20, 100, 200". */
export function planPrices(text: string): number[] {
  return [...new Set(text.split(/[,;\s]+/).map(Number).filter(n => Number.isFinite(n) && n > 0 && n < 100_000))].slice(0, 6)
}

export function roiLines(hist: History, now: number, price: number, billingDay: number, compare: readonly number[], isEverywhere: boolean, planNote = ''): string[] {
  const period = billingPeriod(now, billingDay)
  // A history summed for another period (the period just turned, or the billing day changed) is not shown under this one's name.
  if (hist.period && hist.period.start !== period.start) return [`A new billing period began on ${dayKey(period.start)}: its figures follow once the history has been read again (a few minutes at most).`]
  const spent = hist.period ? hist.period.usd : hist.month.usd
  const r = roi(spent, price, period)
  const scope = isEverywhere ? ' across your devices' : ''
  const lines = [
    `This billing period (since ${dayKey(period.start)}, ${r.daysLeft} day${r.daysLeft === 1 ? '' : 's'} left)${scope}: ${usd(r.value)} at API list prices.`,
  ]
  if (price > 0) {
    lines.push(
      `Your plan costs ${usd(price)} a period: that usage is ${r.multiple.toFixed(1)}× its price so far` +
        (period.elapsedDays >= 0.5 ? `, and about ${r.projectedMultiple.toFixed(1)}× (${usd(r.projected)}) by the end at this pace.` : '.'),
    )
  } else if (planNote) {
    // Free for now (a trial, an offer): there is no price to hold the usage against, and that is said.
    lines.push(`Your plan costs nothing now: that usage is what the offer is worth to you so far.`)
  } else {
    lines.push('Set "Subscription price" or "Plans" in the plugin settings to see what your plan is worth against this.')
  }
  if (planNote) lines.push(planNote)
  const others = compare.filter(p => p !== price)
  if (others.length > 0) {
    lines.push(`The same period against other prices: ${others.map(p => `${usd(p)} → ${(spent / p).toFixed(1)}×`).join(' · ')}. A cheaper plan also has lower limits, which this cannot see.`)
  }
  lines.push('API-equivalent value, worked out from token counts: not what you were billed, and a plan is not priced by tokens.')

  return lines
}

// ------------------------------------------------------------ budgets

/** The month's budget with what last month left unspent, where rollover is on. */
export function monthBudget(hist: History | null, budget: number, isRollover: boolean): { budget: number; carried: number } {
  if (!hist || budget <= 0 || !isRollover) return { budget, carried: 0 }
  const last = hist.months[1]
  const carried = last && last.req > 0 ? Math.max(0, budget - last.usd) : 0

  return { budget: budget + carried, carried }
}

// ------------------------------------------------------------ what if

// The current models with a known price, dearest first: a scenario is never worked out at a guessed one.
const SCENARIOS: readonly string[] = FAMILIES.map(f => CURRENT[f]).reverse()

/** The same tokens at another model's rates. A scenario worked out now, apart from the stored cost. */
export function reprice(b: Bucket, model: string): number {
  return priceOf({ input: b.input, output: b.output, read: b.cacheRead, write5m: b.write5m, write1h: b.write1h }, model, undefined, 0)
}

export function whatIfLines(b: Bucket, label: string): string[] {
  if (b.req === 0 || b.usd <= 0) return [`No usage ${label} to reprice.`]
  const change = (to: number) => {
    const diff = Math.round((to / b.usd - 1) * 100)

    return diff === 0 ? 'the same' : `${diff > 0 ? '+' : '−'}${Math.abs(diff)}%`
  }
  const lines = [`${label[0]?.toUpperCase()}${label.slice(1)} cost ${usd(b.usd)} as counted. The same tokens:`]
  for (const model of SCENARIOS) {
    const at = reprice(b, model)
    lines.push(`all at ${modelLabel(model)} rates: ${usd(at)} (${change(at)})`)
  }
  // Without a cache its reads would be fresh input, and its writes too: those cost more than input.
  const uncached = b.usd + b.saved - (b.premium ?? 0)
  const net = uncached - b.usd
  lines.push(`without the prompt cache: about ${usd(uncached)} (${change(uncached)}); the cache ${net >= 0 ? `saved ${usd(net)}` : `cost ${usd(-net)} more than it saved`}${b.premium ? ', its writes counted' : ''}.`)
  lines.push('Scenarios at today\'s list prices, without long-prompt tiers. A cheaper model may need more tokens for the same work.')

  return lines
}

// ------------------------------------------------------------ where the cost went

export type CostSplit = { input: number; output: number; cacheRead: number; cacheWrite: number }

export function splitLines(split: CostSplit | undefined, label: string): string[] {
  const sum = split ? split.input + split.output + split.cacheRead + split.cacheWrite : 0
  if (!split || sum <= 0) return [`No usage ${label} to break down.`]
  const part = (name: string, n: number) => `${name} ${usd(n)} (${Math.round((n / sum) * 100)}%)`

  return [
    `${label[0]?.toUpperCase()}${label.slice(1)}: ${part('output', split.output)} · ${part('cache reads', split.cacheRead)} · ${part('cache writes', split.cacheWrite)} · ${part('uncached input', split.input)}.`,
  ]
}

// ------------------------------------------------------------ pace against a limit

export type LimitPace = { kind: string; used: number; elapsed: number; ratio: number; perHourLeft?: number }

/** How far through a limit window the usage is, against how far through its time. */
export function limitPace(w: LimitWindow, now: number, reservePercent = 0): LimitPace | undefined {
  const length = windowMs(w.kind)
  const resets = w.resetsAt ? Date.parse(w.resetsAt) : NaN
  if (w.isAwaiting || length === undefined || !Number.isFinite(resets) || resets <= now) return undefined
  const elapsed = Math.min(1, Math.max(0, 1 - (resets - now) / length))
  const room = Math.max(0, 100 - reservePercent - w.percentUsed)
  const hoursLeft = (resets - now) / 3_600_000

  return { kind: w.kind, used: w.percentUsed, elapsed, ratio: elapsed > 0.02 ? w.percentUsed / 100 / elapsed : 0, perHourLeft: hoursLeft > 0 ? room / hoursLeft : undefined }
}

export function paceLine(w: LimitWindow, now: number, reservePercent = 0): string | undefined {
  const p = limitPace(w, now, reservePercent)
  if (!p) return undefined
  const state = p.elapsed <= 0.02 ? 'the window has just begun' : p.ratio > 1.25 ? `${p.ratio.toFixed(1)}× the even pace: it runs out before the reset if this goes on` : p.ratio < 0.8 ? 'under the even pace' : 'about the even pace'
  const room = p.perHourLeft !== undefined ? ` An even pace from here is ${p.perHourLeft < 1 ? p.perHourLeft.toFixed(1) : Math.round(p.perHourLeft)}% an hour${reservePercent > 0 ? `, keeping your ${reservePercent}% reserve` : ''}.` : ''

  return `${windowName(w.kind)}: ${pct(p.used)} used with ${Math.round(p.elapsed * 100)}% of its time gone, ${state}.${room}`
}

// ------------------------------------------------------------ an unusual day

/** Today against the person's own usual day: said only with a week of days to compare with. */
export function unusualDay(hist: History): string | undefined {
  const earlier = hist.days.slice(1).filter(d => d.usd > 0).map(d => d.usd).sort((a, b) => a - b)
  if (earlier.length < 7) return undefined
  const median = earlier[Math.floor(earlier.length / 2)] ?? 0
  const today = hist.today.usd
  if (median <= 0 || today < 2 || today < 3 * median) return undefined

  return `**Today is ${(today / median).toFixed(1)}× your usual day**: ${usd(today)} against a median of ${usd(median)} over your last ${earlier.length} active days.`
}

// ------------------------------------------------------------ a second currency

export type Currency = { code: string; rate: number }

/** A currency the person set by hand, with its rate to one US dollar. Nothing is fetched. */
export function asCurrency(code: unknown, rate: unknown): Currency | undefined {
  const c = String(code ?? '').trim().toUpperCase()
  const r = Number(rate)

  return /^[A-Z]{3}$/.test(c) && c !== 'USD' && Number.isFinite(r) && r > 0 && r < 100_000 ? { code: c, rate: r } : undefined
}

export function inCurrency(n: number, c: Currency): string {
  const v = n * c.rate

  return `${c.code} ${v >= 1000 ? Math.round(v).toLocaleString('en-US') : v.toFixed(2)}`
}

// ------------------------------------------------------------ reset planner

/** When each limit resets and how much room there is until then. An old reading is said to be old. */
export function resetLines(limits: readonly LimitWindow[], now: number, reservePercent: number, readingAgeMs: number): string[] {
  if (limits.length === 0) return ['The app has reported no usage limit in this session yet: one shows after the first reply.']
  const lines: string[] = []
  // A window without a reset time (one awaiting fresh data) sorts last, not anywhere.
  const resetAt = (w: LimitWindow): number => {
    const at = Date.parse(w.resetsAt ?? '')

    return Number.isFinite(at) ? at : Infinity
  }
  for (const w of [...limits].sort((a, b) => (resetAt(a) === resetAt(b) ? 0 : resetAt(a) < resetAt(b) ? -1 : 1))) {
    const resets = w.resetsAt ? Date.parse(w.resetsAt) : NaN
    const name = windowName(w.kind)
    if (w.isAwaiting) {
      lines.push(`${name}: has reset. A fresh figure comes with the next reply${w.lastPercent !== undefined ? ` (it stood at ${pct(w.lastPercent)} before)` : ''}.`)
    } else if (!Number.isFinite(resets)) {
      lines.push(`${name}: ${pct(w.percentUsed)} used. The app gave no reset time for it.`)
    } else if (resets <= now) {
      lines.push(`${name}: the reset time has passed (${clock(resets)}); the next reply shows the new figure.`)
    } else {
      const room = Math.max(0, 100 - reservePercent - w.percentUsed)
      const day = dayKey(resets) === dayKey(now) ? '' : ` on ${dayKey(resets)}`
      lines.push(
        `${name}: ${pct(w.percentUsed)} used, resets at ${clock(resets)}${day} (in ${dur(resets - now)}). Room until then: ${pct(room)}${reservePercent > 0 ? ` after your ${reservePercent}% reserve` : ''}.` +
          (room <= 5 ? ' Big tasks are better started after the reset.' : ''),
      )
    }
  }
  if (readingAgeMs > 30 * 60_000) lines.push(`These figures are ${dur(readingAgeMs)} old: the app reports limits only with a reply, so usage elsewhere since then is not in them.`)

  return lines
}

// ------------------------------------------------------------ untracked usage

/** What one closed limit window came to: the percent the account reported against the cost seen on this side. */
export type WindowRatio = { kind: string; at: number; usdPerPoint: number }

export function withRatio(held: unknown, kind: string, at: number, usd: number, percent: number): WindowRatio[] {
  const list = Array.isArray(held) ? (held as WindowRatio[]).filter(r => r && typeof r.kind === 'string' && Number.isFinite(r.usdPerPoint) && r.usdPerPoint > 0) : []
  // A window with too little in it says nothing about the usual ratio.
  if (percent < 10 || usd <= 0) return list

  // Every open chat sees the same window close: it is one window, noted once.
  if (list.some(r => r.kind === kind && Math.abs(r.at - at) < 30 * 60_000)) return list
  const next = [...list, { kind, at, usdPerPoint: usd / percent }]
  // The last twelve of each kind: the short window closes several times a day and would otherwise push the weekly ones out.
  const seen = new Map<string, number>()

  return next.reverse().filter(r => {
    const n = (seen.get(r.kind) ?? 0) + 1
    seen.set(r.kind, n)

    return n <= 12
  }).reverse()
}

/**
 * Usage the account counted that was not seen here. Each limit window has a
 * usual cost per percentage point, learned from earlier windows. A window
 * that is well below it used up percent somewhere this plugin does not see:
 * another device that is not synced, claude.ai, or another app on the plan.
 */
export function untrackedLines(ratios: readonly WindowRatio[], limits: readonly LimitWindow[], windows: Record<string, Bucket>): string[] {
  const lines: string[] = []
  for (const w of limits) {
    if (w.isAwaiting || w.percentUsed < 10) continue
    const past = ratios.filter(r => r.kind === w.kind).map(r => r.usdPerPoint).sort((a, b) => a - b)
    const name = windowName(w.kind)
    if (past.length < 3) {
      lines.push(`${name}: not enough closed windows yet to know your usual cost per percent (${past.length} of 3).`)
      continue
    }
    const usual = past[Math.floor(past.length / 2)] ?? 0
    const seen = windows[w.kind]?.usd ?? 0
    const expected = seen / usual
    const gap = w.percentUsed - expected
    lines.push(
      gap >= 10 && expected < w.percentUsed * 0.6
        ? `${name}: the account reports ${pct(w.percentUsed)}, but what was seen here (${usd(seen)}) usually comes to about ${pct(Math.round(expected))}. **Roughly ${Math.round(gap)} points were likely used elsewhere**: a device that is not synced, claude.ai, or another app on the plan.`
        : `${name}: ${pct(w.percentUsed)} reported, about ${pct(Math.round(expected))} expected from what was seen here (${usd(seen)}): no sign of usage elsewhere.`,
    )
  }
  if (lines.length === 0) return ['No limit window has enough usage in it to compare yet.']
  lines.push('Inferred from your own earlier windows (median cost per percent), so it is a hint, not a measurement.')

  return lines
}

// ------------------------------------------------------------ project budgets

/** Monthly budgets by project, from a setting like "app=50, site=20". */
export function projectBudgets(text: string): Record<string, number> {
  const out: Record<string, number> = {}
  for (const part of text.split(/[,;\n]+/)) {
    // "$5" and "5 usd" are the same budget as "5"; a name must have something in it.
    const m = /^\s*(\S.*?)\s*=\s*\$?\s*([\d.]+)\s*(?:usd|\$)?\s*$/i.exec(part)
    const n = Number(m?.[2])
    if (m?.[1] && Number.isFinite(n) && n > 0) out[m[1].toLowerCase()] = n
  }

  return out
}

export type ProjectSpend = { label: string; usd: number; budget: number; share: number }

/** The budget key a project answers to: its label as shown, else its folder name without the " (parent)" two folders of one name get. */
export function budgetKey(label: string, keys: Record<string, unknown> | ReadonlyMap<string, unknown>): string | undefined {
  const has = (k: string) => (keys instanceof Map ? keys.has(k) : Object.prototype.hasOwnProperty.call(keys, k))
  const full = label.toLowerCase()
  if (has(full)) return full
  const bare = full.replace(/ \([^()]*\)$/, '')

  return bare !== full && has(bare) ? bare : undefined
}

export function projectSpend(hist: History, budgets: Record<string, number>): ProjectSpend[] {
  return (hist.monthProjects ?? [])
    .filter(p => budgetKey(p.label, budgets) !== undefined)
    .map(p => {
      const budget = budgets[budgetKey(p.label, budgets) ?? ''] ?? 0

      return { label: p.label, usd: p.usd, budget, share: budget > 0 ? p.usd / budget : 0 }
    })
}

export function projectBudgetLines(hist: History, budgets: Record<string, number>): string[] {
  const names = Object.keys(budgets)
  if (names.length === 0) return ['No project budget is set. Add them in the setting "Project budgets", for example: app=50, site=20 (USD a month, by project folder name).']
  const spent = projectSpend(hist, budgets)
  const lines = spent.map(p => `${p.label}: ${usd(p.usd)} of ${usd(p.budget)} this month (${Math.round(p.share * 100)}%)${p.share >= 1 ? ' · **reached**' : p.share >= 0.8 ? ' · close' : ''}`)
  const idle = names.filter(n => !spent.some(p => budgetKey(p.label, budgets) === n))
  if (idle.length > 0) lines.push(`No usage this month for: ${idle.join(', ')}.`)
  lines.push('At API list prices. A budget warns; it does not block.')

  return lines
}
