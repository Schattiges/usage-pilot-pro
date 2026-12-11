// Notices: what the plugin says unasked. Each has a category that can be
// muted and a severity; quiet hours hold back all but the urgent ones.

import { clock } from './fmt'

export type Notice = { at: number; category: string; severity: 'info' | 'warning' | 'urgent'; text: string; isShown: boolean }

export const CATEGORIES = ['cache', 'limits', 'budget', 'context', 'turn', 'sync', 'info'] as const

/** Quiet hours from a setting like "22-7": the hour they start and the hour they end, or nothing. */
export function quietHours(text: string): { from: number; to: number } | undefined {
  const m = /^\s*(\d{1,2})\s*[-–]\s*(\d{1,2})\s*$/.exec(text)
  if (!m) return undefined
  const from = Number(m[1])
  const to = Number(m[2])

  return from <= 23 && to <= 23 && from !== to ? { from, to } : undefined
}

/** Whether `hour` (0 to 23, local) lies in the quiet hours, which may run past midnight. */
export function isQuiet(quiet: { from: number; to: number } | undefined, hour: number): boolean {
  if (!quiet) return false

  return quiet.from < quiet.to ? hour >= quiet.from && hour < quiet.to : hour >= quiet.from || hour < quiet.to
}

/** The latest notices, newest first, with what became of each. */
export function noticeLines(notices: readonly Notice[]): string[] {
  if (notices.length === 0) return ['No notices in this session yet.']

  return [...notices]
    .reverse()
    .slice(0, 30)
    .map(n => `${clock(n.at)} · ${n.category}${n.severity === 'info' ? '' : ` · ${n.severity}`}${n.isShown ? '' : ' · held back'}: ${n.text}`)
}
