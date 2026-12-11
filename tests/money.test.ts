import { expect, test } from 'claude-code/testing'

import { explain, featureLines, networkLines } from '../hooks/help'
import { asCurrency, billingPeriod, inCurrency, limitPace, monthBudget, paceLine, planPrices, reprice, roi, roiLines, splitLines, unusualDay, whatIfLines } from '../hooks/money'
import { isQuiet, noticeLines, quietHours } from '../hooks/notices'
import { summarize } from '../hooks/scan'
import type { ScanCache } from '../hooks/scan'
import type { Bucket, History } from '../types'

const DAY = 86_400_000
const HOUR = 3_600_000
const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime()

const bucket = (more: Partial<Bucket> = {}): Bucket => ({ req: 0, input: 0, output: 0, cacheRead: 0, write5m: 0, write1h: 0, usd: 0, saved: 0, ...more })

test('a billing period follows the calendar: short months, a day that does not exist, the turn of the year (03.02)', async () => {
  const day = (t: number) => new Date(t).toLocaleDateString('en-CA')
  const p = billingPeriod(at(2026, 12, 10), 15)
  expect([day(p.start), day(p.end), p.days]).toEqual(['2026-11-15', '2026-12-15', 30])
  // The 31st in a month without one is its last day, and February has its own length.
  const feb = billingPeriod(at(2027, 2, 20), 31)
  expect([day(feb.start), day(feb.end), feb.days]).toEqual(['2027-01-31', '2027-02-28', 28])
  const jan = billingPeriod(at(2027, 1, 3), 15)
  expect([day(jan.start), day(jan.end)]).toEqual(['2026-12-15', '2027-01-15'])
  // On the day itself the new period has begun; nonsense falls back to the 1st.
  expect(day(billingPeriod(at(2026, 12, 15, 0), 15).start)).toBe('2026-12-15')
  expect(day(billingPeriod(at(2026, 12, 10), Number.NaN).start)).toBe('2026-12-01')
})

test('what a plan is worth is the period at API prices against its price, and labelled as such (03.01, 03.03)', async () => {
  const period = billingPeriod(at(2026, 12, 10), 1)
  const r = roi(450, 100, period)
  expect([r.multiple, Math.round(r.projected), r.daysLeft]).toEqual([4.5, Math.round((450 / period.elapsedDays) * 31), 22])
  // In the first hours of a period there is no pace to project from.
  expect(roi(5, 100, billingPeriod(at(2026, 12, 1, 3), 1)).projected).toBe(5)
  expect(planPrices('20, 100;200 x -5 100')).toEqual([20, 100, 200])

  const hist = { month: bucket({ usd: 999 }), period: { start: period.start, end: period.end, usd: 450, req: 10 } } as unknown as History
  const lines = roiLines(hist, at(2026, 12, 10), 100, 1, [20, 100, 200], false)
  expect(lines[0]).toBe('This billing period (since 2026-12-01, 22 days left): $450.0 at API list prices.')
  expect(lines[1]?.startsWith('Your plan costs $100.0 a period: that usage is 4.5× its price so far, and about ')).toBe(true)
  expect(lines[2]).toBe('The same period against other prices: $20.0 → 22.5× · $200.0 → 2.3×. A cheaper plan also has lower limits, which this cannot see.')
  expect(lines[3]).toBe('API-equivalent value, worked out from token counts: not what you were billed, and a plan is not priced by tokens.')
  // With no price set it says how to set one, and never invents one.
  expect(roiLines(hist, at(2026, 12, 10), 0, 1, [], false)[1]).toBe('Set "Subscription price" or "Plans" in the plugin settings to see what your plan is worth against this.')
})

test('the summary counts the billing period and shares each cost out by price class (03.02, 03.10)', async () => {
  const now = at(2026, 12, 10)
  // Opus 5.5: one request this period, one before it began on the 5th.
  const row = (t: number) => [Math.floor(t / HOUR), 0, 1, 1_000_000, 100_000, 2_000_000, 0, 0, 0]
  const cache: ScanCache = { v: 2, files: { a: { size: 1, mtimeMs: 1, sessionId: 's', cwd: '/w', last: now, models: ['claude-opus-5-5'], rows: [row(now - DAY), row(at(2026, 12, 2))] } } }
  const one = 3.5
  for (const r of cache.files.a?.rows ?? []) r[8] = one * 1e6
  const hist = summarize(cache, now, [], 0, billingPeriod(now, 5))
  expect([hist.period?.req, hist.period?.usd.toFixed(4)]).toEqual([1, one.toFixed(4)])
  const split = hist.split?.month
  // The parts add up to what was counted, to the cent.
  expect(((split?.input ?? 0) + (split?.output ?? 0) + (split?.cacheRead ?? 0) + (split?.cacheWrite ?? 0)).toFixed(4)).toBe(hist.month.usd.toFixed(4))
  expect(splitLines(split, 'this month')[0]?.startsWith('This month: output $')).toBe(true)
  expect(splitLines(undefined, 'this month')).toEqual(['No usage this month to break down.'])
})

test('what-if reprices the same tokens and never changes what was counted (03.12)', async () => {
  const b = bucket({ req: 10, input: 1_000_000, output: 200_000, cacheRead: 5_000_000, usd: 9, saved: 19 })
  // 1M input at $4, 200k output at $20, 5M cache reads at $0.20: what the table says for Opus 5.5.
  expect(reprice(b, 'claude-opus-5-5')).toBe(9)
  expect(reprice(b, 'claude-haiku-5-5') < reprice(b, 'claude-sonnet-5-5')).toBe(true)
  const lines = whatIfLines(b, 'this month')
  expect(lines[0]).toBe('This month cost $9.00 as counted. The same tokens:')
  expect(lines.find(l => l.startsWith('all at Opus 5.5 rates'))).toBe('all at Opus 5.5 rates: $9.00 (the same)')
  expect(lines.find(l => l.startsWith('without the prompt cache'))).toBe('without the prompt cache: about $28.0 (+211%); the cache saved $19.0.')
  expect(b.usd).toBe(9)
  expect(whatIfLines(bucket(), 'today')).toEqual(['No usage today to reprice.'])
})

test('pace against a limit: usage against the time gone, with the reserve taken off (03.06, 03.07)', async () => {
  const now = at(2026, 12, 10)
  // A 5-hour window with 1 hour gone and 50% used: 2.5 times the even pace.
  const fast = { kind: 'five_hour', percentUsed: 50, resetsAt: new Date(now + 4 * HOUR).toISOString() }
  const p = limitPace(fast, now, 10)
  expect([p?.elapsed.toFixed(2), p?.ratio.toFixed(1), p?.perHourLeft]).toEqual(['0.20', '2.5', 10])
  expect(paceLine(fast, now, 10)).toBe(
    '5-hour limit: 50% used with 20% of its time gone, 2.5× the even pace: it runs out before the reset if this goes on. An even pace from here is 10% an hour, keeping your 10% reserve.',
  )
  // A window that reset, one with no reset time, and one already past say nothing.
  expect(paceLine({ kind: 'five_hour', percentUsed: 0, isAwaiting: true, resetsAt: fast.resetsAt }, now)).toBe(undefined)
  expect(paceLine({ kind: 'five_hour', percentUsed: 10 }, now)).toBe(undefined)
  expect(paceLine({ kind: 'five_hour', percentUsed: 10, resetsAt: new Date(now - 1).toISOString() }, now)).toBe(undefined)
})

test('rollover, an unusual day and a second currency are plain arithmetic on what was counted (03.18, 06.16, 03.22)', async () => {
  const months = [{ usd: 30, req: 5 }, { usd: 60, req: 9 }]
  expect(monthBudget({ months } as unknown as History, 100, true)).toEqual({ budget: 140, carried: 40 })
  expect(monthBudget({ months } as unknown as History, 100, false)).toEqual({ budget: 100, carried: 0 })
  // A month with no usage at all carries nothing: it may be a month before the tool was installed.
  expect(monthBudget({ months: [{ usd: 1, req: 1 }, { usd: 0, req: 0 }] } as unknown as History, 100, true).carried).toBe(0)

  const days = [20, 3, 4, 0, 5, 4, 3, 6, 5, 4].map(usd => ({ usd }))
  expect(unusualDay({ days, today: { usd: 20 } } as unknown as History)).toBe('**Today is 5.0× your usual day**: $20.0 against a median of $4.00 over your last 8 active days.')
  expect(unusualDay({ days, today: { usd: 6 } } as unknown as History)).toBe(undefined)
  expect(unusualDay({ days: days.slice(0, 4), today: { usd: 20 } } as unknown as History)).toBe(undefined)

  const chf = asCurrency(' chf ', '0.8')
  expect(chf).toEqual({ code: 'CHF', rate: 0.8 })
  expect(chf && inCurrency(12.5, chf)).toBe('CHF 10.00')
  expect([asCurrency('USD', 1), asCurrency('FRANKEN', 1), asCurrency('CHF', 0), asCurrency('CHF', 'x')]).toEqual([undefined, undefined, undefined, undefined])
})

test('quiet hours run past midnight, and the notice list says what was held back (08.16–08.19)', async () => {
  expect(quietHours('22-7')).toEqual({ from: 22, to: 7 })
  expect([quietHours(''), quietHours('25-3'), quietHours('7-7'), quietHours('soon')]).toEqual([undefined, undefined, undefined, undefined])
  const night = quietHours('22-7')
  expect([23, 3, 7, 12].map(h => isQuiet(night, h))).toEqual([true, true, false, false])
  expect([9, 12, 17].map(h => isQuiet(quietHours('9-17'), h))).toEqual([true, true, false])
  expect(isQuiet(undefined, 3)).toBe(false)
  expect(noticeLines([])).toEqual(['No notices in this session yet.'])
  const lines = noticeLines([
    { at: at(2026, 12, 10, 9), category: 'cache', severity: 'info', text: 'first', isShown: true },
    { at: at(2026, 12, 10, 10), category: 'limits', severity: 'urgent', text: 'second', isShown: false },
  ])
  expect(lines[0]?.endsWith('· limits · urgent · held back: second')).toBe(true)
  expect(lines[1]?.endsWith('· cache: first')).toBe(true)
})

test('help explains figures, says what leaves the computer, and what is on (08.15, 08.24, 08.27, 09.27)', async () => {
  expect(explain('reserve')[0]?.startsWith('**Limit reserve**: A part of each limit you set aside.')).toBe(true)
  expect(explain('zzz')).toEqual(['Nothing here explains "zzz". /usage-help glossary lists every figure.'])
  expect(explain('').length > 12).toBe(true)
  const off = networkLines({ isStopped: false, keepWarm: false, preflight: 'prefix', autoEffort: false, target: 'off', hasToken: false, isEncrypted: false })
  expect(off[0]).toBe('Counting, pricing, forecasts, the import and every report run on this computer from files already here. Nothing is sent for them, and there is no telemetry.')
  expect(off.some(l => l === 'Device sync: off.')).toBe(true)
  const stopped = networkLines({ isStopped: true, keepWarm: true, preflight: 'always', autoEffort: true, target: 'gist', hasToken: true, isEncrypted: true })
  expect(stopped.filter(l => l.includes('held by /usage-stop')).length).toBe(4)
  expect(stopped.some(l => l.endsWith('It is encrypted with your passphrase before it is written.'))).toBe(true)
  const light = featureLines('light', [
    { name: 'Keep-warm pings', edition: 'both', state: 'off', how: '/keepwarm on|off' },
    { name: 'Settings profiles', edition: 'pro', state: 'on', how: '/usage-profile' },
  ])
  expect(light).toEqual(['Usage Pilot Lite is running. What is on:', 'Keep-warm pings: off · /keepwarm on|off', 'Settings profiles: Usage Pilot Pro only · /edition pro'])
})
