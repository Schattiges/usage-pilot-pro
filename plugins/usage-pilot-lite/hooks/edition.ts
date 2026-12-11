// Two editions of one plugin. Light is the original's scope, kept small: the
// band, the stats pane, devices, preflight and handoff. Pro adds everything
// the successor grows on top. Fixes and safety controls belong to both.
//
// A Pro feature is gated here and nowhere else: a hook, a command or a tab asks
// `has(edition, feature)`, so Light subscribes to nothing it does not show.

export type Edition = 'light' | 'pro'

export const EDITIONS = ['light', 'pro'] as const

export const BRAND: Record<Edition, string> = { light: 'Usage Pilot Lite', pro: 'Usage Pilot Pro' }

/**
 * This build's plugin id. This source is the development build, which holds both editions and a switch. The two
 * published plugins, `usage-pilot-pro` and `usage-pilot-lite`, are copies of it with the id set
 * (scripts/make-plugins.mjs), and each is one edition for good.
 */
export const PLUGIN_ID: string = 'usage-pilot-lite'

export const PUBLISHED: Record<Edition, string> = { light: 'usage-pilot-lite', pro: 'usage-pilot-pro' }

/** The edition a published plugin is. The development build has none fixed: its setting and `/edition` choose. */
export function fixedEdition(id: string): Edition | undefined {
  return id === PUBLISHED.pro ? 'pro' : id === PUBLISHED.light ? 'light' : undefined
}

/** The plugins of this family whose store a fresh install of `id` takes over: the other edition, and the build before the split. */
export function predecessors(id: string): string[] {
  return [PUBLISHED.pro, PUBLISHED.light, 'usage-pro'].filter(other => other !== id)
}

export function asEdition(value: unknown): Edition {
  return String(value ?? '').trim().toLowerCase() === 'pro' ? 'pro' : 'light'
}

/** What Pro adds. The key is what code asks for; the text is what a person reads. */
export const PRO_FEATURES = {
  insights: 'Insights tab: spend pace and month-end forecast, budget pace, what a turn here usually costs',
  missCauses: 'Cache miss detective: the likely cause of every cold start (idle past the lifetime, model switch, compaction, resumed chat)',
  overhead: "Plugin overhead: what keep-warm pings, preflight checks and handoffs cost, apart from your own usage",
  profiles: 'Settings profiles: /usage-profile exports and imports your settings as a portable file, without secrets',
  diagnostics: 'Diagnostics: /usage-diagnostics shows a redacted report first, and saves exactly what was shown',
} as const

export type Feature = keyof typeof PRO_FEATURES

/** What both editions share, for the comparison `/edition` prints. */
export const SHARED_FEATURES = [
  'The same totals, costs and cache figures: Light runs lean for a weak laptop, Pro at full pace for a strong computer (the setting "Resource profile")',
  'Usage bar: context, limits, cache timer, session and today cost',
  'Stats pane: now, context, devices, days, weeks, months, patterns, models, projects, chats, tips',
  'Device sync through a shared folder or a private gist',
  'Preflight, auto effort, handoff and keep-warm (the ones that call a model start off or ask first)',
  'Import from Usage Pilot (/usage-import) and the emergency stop (/usage-stop)',
] as const

export const has = (edition: Edition, _feature: Feature): boolean => edition === 'pro'

/** What `/edition` answers: which one runs, and what the other would change. */
export function editionReport(edition: Edition, isFixed = false): string {
  const pro = Object.values(PRO_FEATURES).map(text => `- ${text}`)

  return [
    `${BRAND[edition]} is running (edition: ${edition}).`,
    '',
    'Both editions:',
    ...SHARED_FEATURES.map(text => `- ${text}`),
    '',
    edition === 'pro' ? 'Pro adds (on now):' : 'Pro adds (off in Light):',
    ...pro,
    '',
    isFixed
      ? `The two editions are two plugins. For the other one, install ${PUBLISHED[edition === 'pro' ? 'light' : 'pro']} and turn this one off: it takes your history over at its first start.`
      : edition === 'pro'
        ? '/edition light switches to the small edition, which also runs lean. Nothing is deleted: the history is the same in both.'
        : '/edition pro switches everything on and runs at full pace. Nothing in Pro calls a model or the network by itself.',
  ].join('\n')
}
