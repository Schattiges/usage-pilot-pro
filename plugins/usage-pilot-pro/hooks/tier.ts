// How much work this plugin does in the background, by resource profile (09.07, 09.45, 10.30).
//
// Light is meant for weak laptops and Pro for strong computers, so the default profile,
// `auto`, follows the edition: Light runs `minimal`, Pro runs `full`. A profile set by hand
// wins. Totals, costs and cache figures are the same in every profile: only how often the
// plugin looks, how much it reads at once and how much detail it keeps change.
//
// The app tells a plugin nothing about the hardware, so `auto` also measures this plugin's
// own work: where a scan of the transcripts is slow, `full` steps down to `efficient` for
// the rest of the session. It never steps up past what the setting allows.

import type { Edition } from './edition'

export type Tier = 'minimal' | 'efficient' | 'full'

export const TIERS = ['minimal', 'efficient', 'full'] as const

export type Budget = {
  tier: Tier
  /** How often the bar's clock, the limits and keep-warm are looked at. */
  tickMs: number
  /** The first scan of the transcripts after a session starts. */
  firstScanMs: number
  /** The scan after a turn ended, once things are quiet (a shared Cowork device waits less). */
  afterTurnMs: number
  sharedAfterTurnMs: number
  /** A scan nobody asked for, at the latest this long after the last one. */
  rescanMs: number
  /** How much of a resumed chat's transcript is read to start the cache clock. */
  tailBytes: number
  /** After this many transcripts read in one scan, the scan yields for `pauseMs`, so the computer stays responsive. */
  pauseEvery: number
  pauseMs: number
  /** Requests and tool calls kept for this chat's explorer (Pro with technical detail only). */
  requestCap: number
  toolCap: number
  /** Whether the request and tool logs are kept at all. */
  keepsLogs: boolean
}

const BUDGETS: Record<Tier, Budget> = {
  // For a weak laptop: looks half as often, reads less at once, keeps no detail log.
  minimal: {
    tier: 'minimal',
    tickMs: 30_000,
    firstScanMs: 3_000,
    afterTurnMs: 45_000,
    sharedAfterTurnMs: 15_000,
    rescanMs: 30 * 60_000,
    tailBytes: 64 * 1024,
    pauseEvery: 4,
    pauseMs: 50,
    requestCap: 0,
    toolCap: 0,
    keepsLogs: false,
  },
  // The standard of Usage Pilot and of earlier versions.
  efficient: {
    tier: 'efficient',
    tickMs: 15_000,
    firstScanMs: 3_000,
    afterTurnMs: 20_000,
    sharedAfterTurnMs: 5_000,
    rescanMs: 10 * 60_000,
    tailBytes: 256 * 1024,
    pauseEvery: 12,
    pauseMs: 10,
    requestCap: 600,
    toolCap: 1_200,
    keepsLogs: true,
  },
  // For a strong computer: a livelier bar, fresher history and more detail kept.
  full: {
    tier: 'full',
    tickMs: 10_000,
    firstScanMs: 2_000,
    afterTurnMs: 10_000,
    sharedAfterTurnMs: 4_000,
    rescanMs: 5 * 60_000,
    tailBytes: 1024 * 1024,
    pauseEvery: 0,
    pauseMs: 0,
    requestCap: 2_000,
    toolCap: 4_000,
    keepsLogs: true,
  },
}

/** What the setting says: a tier by hand, or `auto`. Anything else is `auto`. */
export function asProfile(value: unknown): Tier | 'auto' {
  const v = String(value ?? '').trim().toLowerCase()
  if (v === 'light' || v === 'lite' || v === 'low') return 'minimal'
  if (v === 'strong' || v === 'high' || v === 'max') return 'full'

  return (TIERS as readonly string[]).includes(v) ? (v as Tier) : 'auto'
}

/** The tier a session runs: a tier set by hand, else the edition's own. */
export function tierFor(profile: Tier | 'auto', edition: Edition): Tier {
  if (profile !== 'auto') return profile

  return edition === 'pro' ? 'full' : 'minimal'
}

export const budget = (tier: Tier): Budget => BUDGETS[tier]

/** A scan slower than this, per changed transcript and in all, marks the computer as slow. */
export const SLOW_SCAN_MS = 6_000
export const SLOW_FILE_MS = 400

/**
 * Whether `auto` should step down after a scan: only from `full`, only where the scan was
 * slow on its own account (many files read slowly, not one big first import), and never
 * when the profile was set by hand.
 */
export function shouldStepDown(profile: Tier | 'auto', tier: Tier, tookMs: number, filesRead: number): boolean {
  if (profile !== 'auto' || tier !== 'full') return false
  if (!Number.isFinite(tookMs) || tookMs < SLOW_SCAN_MS) return false

  return filesRead > 0 && tookMs / filesRead > SLOW_FILE_MS
}

/** One line for /usage-pro status and the help: what the profile does here. */
export function tierLine(profile: Tier | 'auto', tier: Tier, isSteppedDown: boolean): string {
  const b = budget(tier)
  const how = profile === 'auto' ? `auto, ${isSteppedDown ? 'stepped down from full after a slow scan' : 'from the edition'}` : 'set by hand'
  const logs = b.keepsLogs ? `request log up to ${b.requestCap}` : 'no request or tool log'

  return `Resource profile: ${tier} (${how}). Looks every ${Math.round(b.tickMs / 1000)} s, rescans every ${Math.round(b.rescanMs / 60_000)} min, ${logs}.`
}
