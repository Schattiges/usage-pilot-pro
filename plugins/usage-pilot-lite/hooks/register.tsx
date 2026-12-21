import { atom, read, update } from 'claude-code'
import type { EngineInterface, PromptSubmitAttachment, Register, RenderSurface, SessionMessage } from 'claude-code'

import type {
  Bloat,
  Bucket,
  CacheMiss,
  DeviceDoc,
  DocExtra,
  DeviceInfo,
  Devices,
  Handoff,
  History,
  LimitSample,
  LimitWindow,
  Live,
  Preflight,
  Prefs,
  Report,
  TurnTag,
} from '../types'
import {
  AUTO_LEVELS,
  cacheLine,
  cacheState,
  effortQuestion,
  measureContext,
  HANDOFF_PROMPT,
  KEEPALIVE_PROMPT,
  parseAnalysis,
  PREFLIGHT_SYSTEM,
  usageReport,
  preflightPrompt,
  ttlOf,
} from './brain'
import {
  asCalibration,
  bloatDiff,
  calibrate,
  calibrationLines,
  clarifyLines,
  compactionLines,
  efficiencyLines,
  growth,
  growthLines,
  handoffAdvice,
  handoffQuality,
  preflightWorth,
  promptDiff,
  promptSize,
  qualityLines,
  redactSecrets,
  splitLines as taskSplitLines,
  wasteLines,
  waysLines,
  withTemplate,
} from './context'
import type { Calibration, Compaction, ContextFacts } from './context'
import {
  activityLines,
  agentLines,
  asReqs,
  baselineLines,
  callKey,
  dashboardTopics,
  effortLines,
  explorerLines,
  exportText,
  heatLines,
  latencyLines,
  mcpLines,
  modelLines,
  parseExport,
  parseFilter,
  parseMetrics,
  periodDue,
  projectLines,
  rangeLines,
  replayLines,
  reportText,
  retryLines,
  scoreLines,
  sessionLines,
  successLines,
  sumRange,
  systemLines,
  toolLines,
  treeLines,
  usualRequestUsd,
} from './analytics'
import type { AgentNode, ReplayEvent, Req, Section, ToolUse } from './analytics'
import { asEnvelope, fromBase64, hex, isStrong, KDF_ROUNDS, keyRing, openText, passphraseBits, passphraseFrom, sealText, sha256, toBase64, utf8 } from './crypt'
import { asEdition, BRAND, editionReport, fixedEdition, has, PLUGIN_ID, predecessors, PUBLISHED } from './edition'
import { adaptiveTopics, bandConfig, declared, freshnessLines, parseSetup, resetPlan, searchLines, settingsLines, setupLines, sourceLines, statusLines } from './face'
import type { Declared, Findable } from './face'
import { detectLang, GLOSSARY_DE, tr } from './i18n'
import {
  adviceLines,
  asLog,
  asNotes,
  asSeen,
  asTasks,
  capabilityLines,
  classify as failureKind,
  contextMapLines,
  duplicateOf,
  fingerprint,
  forecastLines,
  learningLines,
  logLines,
  noteLines,
  ordered,
  parseGaps,
  parseMetrics as parseOwnMetrics,
  parseRules,
  progressLines,
  queueLines,
  ruleHolds,
  ruleLines,
  simulateLines,
  whenLines,
  whereLines,
  withMetrics,
} from './lab'
import type { LogEntry, Note, Progress, Scope, Seen, Task } from './lab'
import { asForeign, providerLines, providerName, shareOf, withShared } from './providers'
import type { LocalProvider, SharedUsage } from './providers'
import { endingOffers, parsePlans, planLine, planLines, priceAt } from './plans'
import { exportReport, scanProviderFiles } from './provider-files'
import type { Lang } from './i18n'
import {
  accountLines,
  addUsage,
  asAccounts,
  backupBody,
  deviceGroups,
  groupLines,
  mapRows,
  mappedProjects,
  mergeCal,
  mergeGaps,
  pickBackup,
  projectMap,
  readBackup,
  restorePlan,
  settingsOffer,
  sharedProjectLines,
  storageLines,
  syncCategories,
  syncLines,
  syncWait,
} from './fleet'
import type { Accounts, Backup } from './fleet'
import type { Edition } from './edition'
import { basename, cleanPath, clock, coldDur, dayKey, dur, hash, limitPct, monthKey, pct, shortDur, tok, usd, windowName, windowShort } from './fmt'
import { adoptable, asLayer, importPreview, isEmptyPlan, layerLine, LEGACY_KEY, OLD_PLUGIN, pickPredecessors, pickStores, planImport } from './importer'
import type { ImportPlan, LegacyLayer, StoreFile } from './importer'
import { confidenceLines, healthLines, netLines, reuseLines, reuseOf, switchLines, timelineLines, withEvent } from './cachepro'
import {
  asCurrency,
  billingPeriod,
  monthBudget,
  paceLine,
  planPrices,
  projectBudgetLines,
  projectBudgets,
  projectSpend,
  resetLines,
  roiLines,
  splitLines,
  untrackedLines,
  unusualDay,
  whatIfLines,
  withRatio,
} from './money'
import type { WindowRatio } from './money'
import { explain, featureLines, GLOSSARY, HELP, networkLines } from './help'
import { CATEGORIES, isQuiet, noticeLines, quietHours } from './notices'
import type { Notice } from './notices'
import { contextCost, costOf, CURRENT, EFFORTS, estimateTurn, forgetModels, guessNote, modelLabel, noteModel, parseCustomRates, ratesFor, savedBy, setCustomRates, withWrites } from './pricing'
import { causeText, diagnosticsReport, missCause, overheadLines, paceLines, PROFILE_FIELDS, profileDiff, profileSettings, readProfile, redact } from './pro'
import type { Profile } from './pro'
import {
  asCache,
  asLedger,
  carryOver,
  coarsen,
  countedTo,
  countedUpTo,
  fitCache,
  foldAll,
  latestTtl,
  merger,
  parseTranscript,
  readTranscript,
  SCAN_KEY,
  STORE_LIMIT,
  summarize,
  withLegacy,
} from './scan'
import type { FileAgg, Rows, ScanCache } from './scan'
import { DEFAULT_PREFS, EMPTY_LIVE } from './state'
import {
  devicesCache,
  devicesLine,
  devicesOf,
  exportCsv,
  identify,
  isSharedKind,
  plainName,
  emptyReport,
  push,
  RetryLater,
  rename,
  summarizeDevices,
  syncOnce,
  tombstone,
} from './sync'
import type { GistState, Target } from './sync'
import {
  allowlist,
  asDecisions,
  boundEffort,
  classify,
  escalationLines,
  failureSignals,
  historyLines,
  ladder,
  ladderFor,
  parallelLines,
  parseProfile,
  perfLines,
  profileLines,
  recommend,
  routeLines,
  savingsLines,
  weights,
} from './routing'
import type { Decision, ProjectProfile, Route } from './routing'
import { bandView, handoffView, preflightView, statsView } from './ui'
import { asGaps, decideWarm, withGap } from './warm'
import { asProfile, budget, shouldStepDown, tierFor, tierLine } from './tier'
import type { Tier } from './tier'

// Change a shape tag when that value's fields change: a value stored under an
// older tag then reads as the initial instead of meeting new code.
const liveAtom = atom({ plugin: 'usage-pilot-lite', key: 'live' } as const, EMPTY_LIVE, { shape: 'live-3' })
const historyAtom = atom({ plugin: 'usage-pilot-lite', key: 'history' } as const, null as History | null, {
  shape: 'history-2',
})
/** Every synced device folded together: what the period tabs show under "all devices". */
const allHistoryAtom = atom({ plugin: 'usage-pilot-lite', key: 'allHistory' } as const, null as History | null, {
  shape: 'history-2',
})
const devicesAtom = atom({ plugin: 'usage-pilot-lite', key: 'devices' } as const, null as Devices | null, {
  shape: 'devices-1',
})
const preflightAtom = atom({ plugin: 'usage-pilot-lite', key: 'preflight' } as const, null as Preflight | null, {
  shape: 'preflight-2',
})
const handoffAtom = atom({ plugin: 'usage-pilot-lite', key: 'handoff' } as const, null as Handoff | null, {
  shape: 'handoff-2',
})
const prefsAtom = atom({ plugin: 'usage-pilot-lite', key: 'prefs' } as const, DEFAULT_PREFS, { shape: 'prefs-3' })
const tabAtom = atom({ plugin: 'usage-pilot-lite', key: 'tab' } as const, 'now')
const nowAtom = atom({ plugin: 'usage-pilot-lite', key: 'now' } as const, 0)
const scanningAtom = atom({ plugin: 'usage-pilot-lite', key: 'scanning' } as const, '')
/** Whether Usage Pilot is still on in this session: then its bar is the one drawn, so the person never sees two. */
const pilotAtom = atom({ plugin: 'usage-pilot-lite', key: 'pilotOn' } as const, false)
const turnCostsAtom = atom({ plugin: 'usage-pilot-lite', key: 'turnCosts' } as const, [] as TurnTag[], {
  shape: 'turns-1',
})
const bloatAtom = atom({ plugin: 'usage-pilot-lite', key: 'bloat' } as const, null as Bloat | null, { shape: 'bloat-1' })
/** The diagnostic report last shown: what `save` writes is this, word for word. */
const reportAtom = atom({ plugin: 'usage-pilot-lite', key: 'report' } as const, null as Report | null, { shape: 'report-1' })

type Level = (typeof EFFORTS)[number]

// A pane's id carries the plugin's own id: the other edition, on beside this one, does not draw into it.
const STATS = `${PLUGIN_ID}-stats`
const PREFLIGHT = `${PLUGIN_ID}-preflight`
const HANDOFF = `${PLUGIN_ID}-handoff`
// Prompts a person typed: at the terminal, in the desktop app (an SDK host) or by Remote Control.
/** Whether a turn's text is the prompt it was sent as: the app may add to a prompt, never shorten it. */
const isSamePrompt = (text: string, prompt: string): boolean => text.trim() === prompt.trim() || (prompt.trim().length >= 12 && text.includes(prompt.trim().slice(0, 60)))
const PERSON = new Set(['composer', 'sdk', 'bridge'])
const HOUR = 3_600_000
const MINUTE = 60_000
const LEDGER_KEY = 'ledger-v1'
/** Where a token or folder given in the Devices tab or with /devices link is kept on this device. */
const LINK_KEY = 'sync-link'
/** The tool Claude reads the usage with where a person asks in words, as in Cowork. */
const REPORT_TOOL = 'mcp__usage-pilot-lite__usage_report'
/** The version a device file names where the manifest cannot be read. */
const VERSION = '2.0.0-alpha.5'
const CONTINUE = 'Continue this work from the handoff a previous chat wrote:\n\n'

/** One handoff as the list keeps it: when, where, how good, and which chats it joins. Never its text. */
type HandoffEntry = { at: number; project: string; chars: number; score: number; redacted: number; parent: string; child?: string; cwd: string }

const asHandoffs = (held: unknown): HandoffEntry[] =>
  Array.isArray(held) ? (held as HandoffEntry[]).filter(h => h && Number.isFinite(h.at) && typeof h.project === 'string').slice(-30) : []

// ---- notices: every unasked toast goes through here, so a category can be muted, quiet hours kept,
// a repeat dropped, and the last ones read again with /usage-notices. Answers to what a person just did do not.
const notices: Notice[] = []
const noticeCfg: { muted: Set<string>; quiet: ReturnType<typeof quietHours>; isDesktop: boolean; isChatQuiet: boolean; canNotify?: boolean; isSteppedBack?: boolean } = { muted: new Set(), quiet: undefined, isDesktop: false, isChatQuiet: false }

function say(
  $: Pick<EngineInterface, 'ui'>,
  category: string,
  text: string,
  severity: Notice['severity'] = 'info',
): void {
  // Lite beside Pro says nothing: Pro's notices are the ones shown.
  if (noticeCfg.isSteppedBack) return
  const at = Date.now()
  // Only a notice that was shown counts as said: one held back or dropped as a repeat does not start the ten minutes anew.
  const isRepeat = severity !== 'urgent' && notices.some(n => n.isShown && n.text === text && at - n.at < 10 * 60_000)
  // A safeguard is never silenced by quiet hours or a mute: an urgent notice always shows.
  const isHeld = severity !== 'urgent' && (noticeCfg.isChatQuiet || noticeCfg.muted.has(category) || noticeCfg.muted.has('all') || isQuiet(noticeCfg.quiet, new Date(at).getHours()))
  const isShown = !isRepeat && !isHeld
  notices.push({ at, category, severity, text, isShown })
  if (notices.length > 40) notices.shift()
  if (!isShown) return
  $.ui.toast(text)
  if (noticeCfg.isDesktop && severity !== 'info') {
    // Where no native notification can be raised the toast stands.
    $.ui.notify(text, { title: 'Usage' }).then(
      () => {
        noticeCfg.canNotify = true
      },
      () => {
        noticeCfg.canNotify = false
      },
    )
  }
}

const COMMANDS = [
  {
    name: 'usage-setup',
    description: 'Usage: a short setup you can skip, and open again any time',
    argumentHint: '[quick edition=light|pro budget=<usd> | advanced | skip]',
    immediate: true,
  },
  {
    name: 'usage-help',
    description: 'Usage: what each figure means, what leaves this computer, what is on',
    argumentHint: '[glossary | explain <word> | network | features | commands | <word>]',
    immediate: true,
  },
  {
    name: 'usage-notices',
    description: 'Usage: the notices of this session, with the ones held back',
    immediate: true,
  },
  {
    name: 'tokens',
    description: 'Usage: limits, cache timer, usage and cost stats, tips (export writes a CSV)',
    argumentHint: '[export]',
    immediate: true,
  },
  {
    name: 'devices',
    description: 'Usage: what each of your devices used, and syncing them',
    argumentHint: '[sync | link <folder> | unlink | name <name> | forget <name>]',
    immediate: true,
  },
  {
    name: 'preflight',
    description: 'Check a prompt before sending it: effort, plan, cost and an improved version',
    argumentHint: '[prompt]',
  },
  {
    name: 'handoff',
    description: 'Write a handoff and continue in a fresh chat to save tokens',
    argumentHint: '[what to focus on]',
  },
  { name: 'handoff-load', description: "Put this project's latest handoff into the prompt" },
  { name: 'cache', description: 'Usage: is the prompt cache hot, and what a cold start would cost', immediate: true },
  {
    name: 'keepwarm',
    description: 'Keep the prompt cache warm while idle (on/off)',
    argumentHint: '[on|off]',
    immediate: true,
  },
  {
    name: 'edition',
    description: 'Usage Pilot Lite or Usage Pilot Pro: which edition runs, what each holds, and switching',
    argumentHint: '[light|pro]',
    immediate: true,
  },
  {
    name: 'usage-import',
    description: 'Import your history and choices from Usage Pilot: shows a preview first',
    argumentHint: '[apply | undo | list | <number or file>]',
    immediate: true,
  },
  {
    name: 'usage-stop',
    description: 'Emergency stop: nothing here calls a model or the network by itself until resumed',
    argumentHint: '[resume]',
    immediate: true,
  },
] as const

/** Registered in Usage Pilot Pro only, and taken out again when the edition changes. */
const PRO_COMMANDS = [
  {
    name: 'usage-pro',
    description: 'Usage Pilot Pro: reports worked out on this computer (value, what-if, pace, keep-warm and more)',
    argumentHint: '[topic]',
    immediate: true,
  },
  {
    name: 'usage-profile',
    description: 'Usage Pilot Pro: export or import your settings as a portable file, without secrets',
    argumentHint: '[export | import <file> [apply]]',
    immediate: true,
  },
  {
    name: 'usage-diagnostics',
    description: 'Usage Pilot Pro: a redacted diagnostic report, shown before it is saved',
    argumentHint: '[save]',
    immediate: true,
  },
] as const

/** The commands Usage Pilot registers too: while it is still on, it keeps them. */
const SHARED_COMMANDS = new Set(['tokens', 'devices', 'preflight', 'handoff', 'handoff-load', 'cache', 'keepwarm'])
/** The edition this plugin is for good, where it is one of the two published ones. */
const FIXED_EDITION = fixedEdition(PLUGIN_ID)

/**
 * A fresh install takes over what the other edition, or the build before the two were split, kept on this
 * computer: the history, the import from Usage Pilot, the device's identity, what was learned. Once, into an
 * empty store only, and the store it reads is left as it is. Resolves the file it took over from.
 */
async function adoptStore($: EngineInterface, now: number): Promise<string | undefined> {
  if ((await $.store.get('adopted-from')) !== undefined) return undefined
  // Only where nothing is kept yet: a store in use is never written over.
  const isFresh = (await $.store.get('device')) === undefined && (await $.store.get(SCAN_KEY)) === undefined && (await $.store.get('prefs')) === undefined
  let from: string | undefined
  let count = 0
  if (isFresh) {
    const home = cleanPath((await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? '', '')
    const configured = await $.env.get('CLAUDE_CONFIG_DIR')
    const folder = `${configured ? cleanPath(configured, home) : `${home}/.claude`}/plugins/store`
    for (const file of pickPredecessors(await $.fs.list(folder).catch(() => []), folder, predecessors(PLUGIN_ID))) {
      const keys = adoptable(await $.fs.read(file.path).catch(() => ''))
      if (!keys) continue
      for (const [key, value] of Object.entries(keys)) {
        await $.store.set(key, value)
        count += 1
      }
      from = file.name
      break
    }
  }
  // Marked either way: the question is asked once, not at every start.
  await $.store.set('adopted-from', { from: from ?? '', at: now, keys: count })

  return from
}

const STARTING = 'Still starting: try again in a moment.'

type UsageRow = {
  model: string
  input_tokens: number
  output_tokens: number
  cache_read_input_tokens: number
  cache_creation_input_tokens: number
  ephemeral_5m_input_tokens?: number
  ephemeral_1h_input_tokens?: number
}

/** The work that outlives one dispatch, built in `session.start` over the session's engine. */
type Actions = {
  later(fn: () => Promise<unknown>): void
  /** A `.catch` handler that logs the failure under `area` and lets the work go on. */
  quiet(area: string): (err: unknown) => undefined
  runScan(): Promise<void>
  scheduleScan(): void
  /** What a session does last: where its machine may not outlive it, read and publish once more. */
  finish(): Promise<void>
  ledgerAdd(usage: UsageRow, t: number): void
  saveLedger(): Promise<void>
  measureContext(): Promise<void>
  tick(): Promise<void>
  startPreflight(text: string, files?: readonly PromptSubmitAttachment[]): Promise<void>
  retryPreflight(): Promise<void>
  /** The person's yes to a preflight check or a handoff that waited for it. */
  confirmPreflight(): Promise<void>
  confirmHandoff(): Promise<void>
  refreshUsage(): Promise<void>
  preflightFromComposer(): Promise<void>
  sendPreflight(which: 'mine' | 'improved'): Promise<void>
  editPreflight(which: 'mine' | 'improved'): Promise<void>
  cancelPreflight(): Promise<void>
  startHandoff(focus?: string, isConfirmed?: boolean): Promise<void>
  continueFresh(surface: RenderSurface): Promise<void>
  copyHandoff(surface: RenderSurface): Promise<void>
  insertHandoff(): Promise<void>
  closeHandoff(): Promise<void>
  loadHandoff(): Promise<string>
  /** `isStopChange`: this change sets or lifts the emergency stop, which is otherwise left as the store holds it. */
  setPrefs(change: (p: Prefs) => Prefs, isStopChange?: boolean, forced?: (keyof Prefs)[]): Promise<Prefs>
  openStats(tab?: string): Promise<boolean>
  sync(): Promise<string | undefined>
  devices(args: string): Promise<string>
  link(value: string): Promise<string>
  report(): Promise<string>
  exportCsv(): Promise<string>
  setEdition(edition: Edition): Promise<void>
  /** Changes one value of the store, retried while another session writes it. */
  keep<T>(key: string, fn: (held: T | undefined) => T): Promise<unknown>
  /** The person is back after `gapMs` away: remembered, so keep-warm learns how long breaks last. */
  noteReturn(gapMs: number): Promise<void>
  /** Looks again at the context and the cache after another chat was taken up in this process. */
  takeUp(): void
  /** The import from Usage Pilot: `preview`, `apply`, `undo` or `list`, and which store. */
  importFrom(verb: string, which: string): Promise<string>
  profile(args: string): Promise<string>
  diagnostics(args: string): Promise<string>
  fleet(name: string, words: string): Promise<string>
  docs(): Promise<{ docs: DeviceDoc[]; id: string; fleet: { target: string; error: string; syncedAt: number; settings: Record<string, unknown> } }>
}

/** A setting read as a number; what is no number is the default, never NaN (which would switch a limit off). */
const finiteOr = (value: unknown, fallback: number): number => {
  const n = Number(value ?? fallback)

  return Number.isFinite(n) ? n : fallback
}

/** Whether a failed request was stopped, throttled, cut off, unpaid, not signed in or too long: such a one says nothing about the model, and is not sent again. */
const isNoRefusal = (err: unknown): boolean =>
  /abort|cancel|interrupt|\b(?:400|401|402|413|429)\b|rate.?limit|overload|\b5\d\d\b|timed? ?out|network|econn|socket|unauthor|authenticat|sign.?in|log.?in|billing|credit|too (?:long|large)|invalid_request|context (?:length|window)/i.test(err instanceof Error ? `${err.name} ${err.message}` : String(err))

export const register: Register = (on, options) => {
  /** Counts session starts: timers of an earlier start (before /clear) see that they are no longer the current one and stop. */
  let generation = 0
  const opt = {
    cacheTtl: String(options.cacheTtl ?? 'auto'),
    keepWarm: options.keepWarm === true,
    keepWarmMinutes: Math.max(0, finiteOr(options.keepWarmMinutes, 60)),
    keepWarmMode: options.keepWarmMode === 'always' ? ('always' as const) : ('smart' as const),
    keepWarmStopPercent: Math.min(100, Math.max(1, Number(options.keepWarmStopPercent ?? 85) || 85)),
    keepWarmDailyUsd: Math.max(0, Number(options.keepWarmDailyUsd ?? 2) || 0),
    reservePercent: Math.min(90, Math.max(0, Number(options.reservePercent ?? 0) || 0)),
    preflight: String(options.preflight ?? 'prefix'),
    helperModel: String(options.helperModel ?? 'haiku') || 'haiku',
    confirmCalls: options.confirmCalls !== false,
    expensiveTurnUsd: finiteOr(options.expensiveTurnUsd, 1),
    dailyBudgetUsd: finiteOr(options.dailyBudgetUsd, 0),
    handoffAtPercent: finiteOr(options.handoffAtPercent, 60),
    monthlyBudgetUsd: finiteOr(options.monthlyBudgetUsd, 0),
    budgetRollover: options.budgetRollover === true,
    sessionBudgetUsd: Math.max(0, Number(options.sessionBudgetUsd ?? 0) || 0),
    subscriptionUsd: Math.max(0, Number(options.subscriptionUsd ?? 0) || 0),
    plans: parsePlans(String(options.plans ?? '')),
    billingDay: Math.min(31, Math.max(1, Math.round(Number(options.billingDay ?? 1)) || 1)),
    planPrices: planPrices(String(options.planPrices ?? '20, 100, 200')),
    currency: asCurrency(options.currency, options.currencyRate),
    projectBudgets: projectBudgets(String(options.projectBudgets ?? '')),
    autopilot: (['shadow', 'advise', 'apply'].find(x => x === options.autopilot) ?? 'off') as 'off' | 'shadow' | 'advise' | 'apply',
    routeModels: String(options.routeModels ?? 'haiku, sonnet, opus, fable'),
    routeWeights: weights(String(options.routeWeights ?? '')),
    effortMin: String(options.effortMin ?? ''),
    effortMax: String(options.effortMax ?? ''),
    subagentModel: String(options.subagentModel ?? ''),
    routeLearning: options.routeLearning !== false,
    contextBudgetTokens: Math.max(0, Math.round(Number(options.contextBudgetTokens ?? 0)) || 0),
    // How many requests are kept across chats for the explorer: 0 keeps them for the running chat only.
    safeMode: options.safeMode === true,
    otherProviders: String(options.otherProviders ?? 'off').toLowerCase(),
    lab: new Set(String(options.lab ?? '').toLowerCase().split(/[\s,;]+/).filter(Boolean)),
    resourceProfile: asProfile(options.resourceProfile),
    language: String(options.language ?? 'en'),
    band: bandConfig(String(options.bandMode ?? 'standard'), String(options.bandItems ?? ''), String(options.palette ?? 'default'), String(options.hotkeys ?? '')),
    syncMode: options.syncMode === 'manual' || options.syncMode === 'periodic' ? String(options.syncMode) : 'adaptive',
    syncMinutes: Math.max(1, Math.min(1_440, Math.round(Number(options.syncMinutes ?? 15)) || 15)),
    syncCategories: syncCategories(String(options.syncCategories ?? 'usage')),
    projectMap: projectMap(String(options.projectMap ?? '')),
    deviceGroups: deviceGroups(String(options.deviceGroups ?? '')),
    deviceExpiryDays: Math.max(0, Math.round(Number(options.deviceExpiryDays ?? 0)) || 0),
    requestRetention: Math.max(0, Math.min(2_000, Math.round(Number(options.requestRetention ?? 300)) || 0)),
    tracking: options.tracking === 'basic' ? ('basic' as const) : ('technical' as const),
    dashboard: String(options.dashboard ?? 'pace, cache, context'),
    periodicReport: options.periodicReport === 'weekly' || options.periodicReport === 'monthly' ? String(options.periodicReport) : 'off',
    handoffTemplate: String(options.handoffTemplate ?? ''),
    // How far ahead a handoff has to pay back: careful looks 10 turns ahead, aggressive 40.
    contextTurns: ({ careful: 10, aggressive: 40 } as Record<string, number>)[String(options.contextProfile ?? 'balanced')] ?? 20,
    showBand: options.showBand !== false,
    coolingAlert: options.coolingAlert !== false,
    syncFolder: String(options.syncFolder ?? '').trim(),
    syncToken: String(options.syncToken ?? '').trim(),
    syncPassphrase: String(options.syncPassphrase ?? ''),
    deviceName: String(options.deviceName ?? '').trim(),
    edition: FIXED_EDITION ?? asEdition(options.edition),
  }
  // The Claude plan written into "Plans" is the subscription price, with its offers: free now, a price later.
  const claudePlan = opt.plans.plans.find(p => p.provider === 'claude')
  const claudePrice = (t: number): number => (claudePlan ? priceAt(claudePlan, t).price : opt.subscriptionUsd)
  const claudeNote = (t: number): string => (claudePlan && priceAt(claudePlan, t).until !== undefined ? `Plan: ${planLine(claudePlan, t)}` : '')
  // Read anew each time: a family's newest model can change while the session runs.
  const helperModelId = () => ladderFor(opt.helperModel) ?? opt.helperModel
  const routeModels = () => allowlist(opt.routeModels, refused)
  const subagentModel = () => allowlist(opt.subagentModel, refused)[0] ?? ''
  const prefsSnap = JSON.stringify({ k: opt.keepWarm, p: opt.preflight, b: opt.showBand, e: opt.edition })

  let act: Actions | undefined
  /** Set in Lite while Pro is on beside it: Lite then answers no command and draws nothing, so Pro is the one that runs. */
  let isSteppedBack = false
  /** A failure that need not stop anything still goes through one path: the local log (/usage-pro log), as a warning (09.20). */
  const quietly =
    (area: string) =>
    (err: unknown): undefined => {
      act?.quiet(area)(err)

      return undefined
    }

  // The person's own prices, where set: what does not parse prices nothing, and is named once at the start.
  const custom = parseCustomRates(String(options.customPrices ?? ''))
  setCustomRates(custom.revisions)
  forgetModels()
  noticeCfg.muted = new Set(String(options.muteNotices ?? '').toLowerCase().split(/[,;\s]+/).filter(Boolean))
  noticeCfg.quiet = quietHours(String(options.quietHours ?? ''))
  noticeCfg.isDesktop = options.desktopNotices === true
  noticeCfg.isChatQuiet = false
  const { muted, quiet } = noticeCfg
  const runawayAt = Math.max(0, Math.round(Number(options.runawayRequests ?? 150)) || 0)
  let lastTtlMs = 5 * 60_000
  /** The lifetime this session's own requests wrote with; beats any history. */
  let seenTtl: '1h' | '5m' | undefined
  /** The cache clock already alerted about, so each idle stretch alerts once. */
  let coolingAlertedFor = 0
  let forks = 0
  let isTurnActive = false
  let bypassOnce = false
  let hasSuggestedHandoff = false
  /** The context a compaction left, held until the next request: the engine's own count is the old one till then. */
  let compacted: { tokens: number } | undefined
  /** A compaction since the last request: the next cold start is its doing. */
  let wasCompacted = false
  let turn = { usd: 0, steps: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, startedAt: 0 }
  let sessionBudgetAt = 0
  // ---- routing: what the policy picked for the running turn, and what holds it back
  type TurnRoute = { id: string; model?: string; effort?: string }
  let turnRoute: TurnRoute | undefined
  /** What was picked for a prompt whose turn has not begun: it may wait in the preflight pane, so it is tied to its text. */
  let pendingRoute: (TurnRoute & { text: string }) | undefined
  let lastRoute: { route: Route; from: string; at: number } | undefined
  let lastSignals: string[] = []
  let isRouteHeld = false
  // ---- safety and upkeep: safe mode, the person's own rules, what the app turned out to offer, and this plugin's own timing
  let isSafe = false
  const ownMetrics = parseOwnMetrics(String(options.ownMetrics ?? ''))
  const ownRules = parseRules(String(options.ownRules ?? ''), ownMetrics.metrics)
  const firedRules = new Set<number>()
  const seenCaps: { copy?: boolean; pane?: boolean; sessionId?: boolean } = {}
  let isProfiling = false
  const timings = new Map<string, { n: number; ms: number; max: number }>()
  const mark = (area: string, startedMs: number): void => {
    const took = performance.now() - startedMs
    const p = timings.get(area) ?? { n: 0, ms: 0, max: 0 }
    timings.set(area, { n: p.n + 1, ms: p.ms + took, max: Math.max(p.max, took) })
  }
  let progress: Progress | undefined
  /** Hints about the context the person waved off, for this chat. */
  const dismissedWaste: string[] = []
  let pendingSeen = 0
  const scopeOf = (live: Live, hist: History | null, turns: readonly TurnTag[]): Scope => {
    const prompt = live.tokens.input + live.tokens.cacheRead + live.tokens.cacheWrite
    const last = turns[turns.length - 1]
    const limit = (kind: string) => live.rateLimits.find(w => w.kind === kind && !w.isAwaiting)?.percentUsed ?? 0

    return {
      session_usd: live.sessionUsd ?? live.ownUsd,
      today_usd: hist?.today.usd ?? 0,
      month_usd: hist?.month.usd ?? 0,
      context_tokens: live.contextTokens ?? 0,
      context_percent: live.contextPercent ?? 0,
      limit_5h: limit('five_hour'),
      limit_7d: limit('seven_day'),
      turn_usd: last?.usd ?? 0,
      turn_requests: last?.steps ?? 0,
      cache_hit: prompt > 0 ? Math.round((live.tokens.cacheRead / prompt) * 100) : 0,
      requests: live.steps,
    }
  }
  // ---- the interface: its language, and what this chat alone overrides
  let lang: Lang = 'en'
  const chat: { keepWarm?: boolean } = {}
  let manifest: Declared[] = []
  // ---- accounts: which one this chat runs under, as a short hash, and what it used since the last turn ended
  let acctKey = ''
  let acctKind = ''
  let acctUsd = 0
  let acctReq = 0
  const ratiosKey = () => (acctKey ? `ratios:${acctKey}` : 'ratios')
  // ---- analytics: this chat's requests, tool calls and subagents, as numbers and names only
  let isProNow = false
  /** Set once a scan in `auto` was slow: `full` runs as `efficient` for the rest of the session. */
  let isSteppedDown = false
  const tierNow = (): Tier => {
    const tier = tierFor(opt.resourceProfile, isProNow ? 'pro' : 'light')

    return isSteppedDown && tier === 'full' ? 'efficient' : tier
  }
  const res = () => budget(tierNow())
  let reqs: Req[] = []
  let newReqs: Req[] = []
  const toolLog: ToolUse[] = []
  const agents = new Map<string, AgentNode>()
  let sections: Section[] = []
  const happened: ReplayEvent[] = []
  let sessionKey = ''
  let sessionAt = 0
  const isTracking = () => isProNow && !isSafe && opt.tracking === 'technical' && res().keepsLogs
  // ---- context: what a compaction did, the measurement before the latest, and a preflight estimate awaiting its turn
  const compactions: Compaction[] = []
  let earlierBloat: Bloat | null = null
  let pendingEstimate: number | undefined
  let turnEstimate: number | undefined
  let advisedAt = 0
  let isBudgetTold = false
  let personModel = ''
  const refused = new Set<string>()
  /** The models used on this computer, by id, and those whose guessed price was said in this session. */
  const usedModels = new Set<string>()
  const guessTold = new Set<string>()
  const noteUsed = (model: string): void => {
    usedModels.add(model)
    noteModel(model)
  }
  /** Requests of the running turn, subagents included, and whether it was called out already. */
  let turnRequests = 0
  let isRunawayTold = false
  const alerted = new Set<string>()
  /** The effort the running turn's last main request went out with. */
  let ranEffort: string | undefined
  /** This chat's last finished turn with a routing decision: the one a rating is for. */
  let lastRated = ''

  /**
   * Forgets what belonged to one chat. Called when the plugin starts, and when a chat ends inside a running
   * process: after /clear or /resume the app goes on under a new session id and fires no session.start.
   */
  const forgetChat = (t: number, id: string): void => {
    notices.length = 0
    noticeCfg.isChatQuiet = false
    sessionBudgetAt = 0
    isRouteHeld = false
    turnRoute = undefined
    pendingRoute = undefined
    lastRoute = undefined
    lastSignals = []
    lastRated = ''
    personModel = ''
    refused.clear()
    guessTold.clear()
    firedRules.clear()
    progress = undefined
    dismissedWaste.length = 0
    delete chat.keepWarm
    compactions.length = 0
    earlierBloat = null
    coolingAlertedFor = 0
    hasSuggestedHandoff = false
    isBudgetTold = false
    advisedAt = 0
    compacted = undefined
    wasCompacted = false
    pendingEstimate = undefined
    turnEstimate = undefined
    isTurnActive = false
    sessionKey = hash(`${id}:${t}`).slice(0, 6)
    sessionAt = t
    reqs = []
    toolLog.length = 0
    agents.clear()
    happened.length = 0
  }

  function withUsage(
    l: Live,
    context: { tokens?: number; window: number; percent?: number },
    limits: readonly LimitWindow[],
    sessionUsd: number | undefined,
    t: number,
    /** False where the timer only looks again: the app learns a new figure with a request, so a look is no new reading. */
    isReading = true,
  ): Live {
    // A reading from before a window's reset says nothing of the new window: the engine only
    // learns the new figure with the next request. Until then the window awaits a fresh reading.
    // It is not 0%, and nothing is forecast from it; a real 0% comes with a reset time still ahead.
    const rateLimits: LimitWindow[] = limits.map(w => {
      if (w.isAwaiting) return { ...w }
      const resets = w.resetsAt ? Date.parse(w.resetsAt) : NaN

      return Number.isFinite(resets) && resets <= t
        ? { kind: w.kind, percentUsed: 0, isAwaiting: true, lastPercent: w.percentUsed }
        : { kind: w.kind, percentUsed: w.percentUsed, resetsAt: w.resetsAt }
    })
    // A sample is a reading. A look that finds the same figure adds none, so the newest sample says how old
    // the figures are; and of a run of equal readings only its first and last are kept, so the list spans hours.
    let samples = l.samples.filter(s => rateLimits.some(w => w.kind === s.kind && !w.isAwaiting && (w.resetsAt !== undefined || s.resetsAt === undefined)))
    for (const w of rateLimits) {
      if (w.isAwaiting) continue
      const mine = samples.filter(s => s.kind === w.kind)
      const last = mine[mine.length - 1]
      const prior = mine[mine.length - 2]
      const isSame = (s: LimitSample | undefined) => s !== undefined && s.pct === w.percentUsed && s.resetsAt === w.resetsAt
      if (!isReading && isSame(last)) continue
      if (isSame(last) && isSame(prior)) samples = samples.filter(s => s !== last)
      samples = [...samples, { t, kind: w.kind, pct: w.percentUsed, resetsAt: w.resetsAt }]
    }
    samples = samples.filter(s => s.t > t - 3 * HOUR).slice(-150)

    const window = context.window || l.contextWindow
    const held = compacted && window > 0 ? { tokens: compacted.tokens, percent: Math.round((compacted.tokens / window) * 100) } : undefined

    return {
      ...l,
      contextTokens: held?.tokens ?? context.tokens ?? l.contextTokens,
      contextWindow: window,
      contextPercent: held?.percent ?? context.percent ?? l.contextPercent,
      rateLimits,
      samples,
      sessionUsd: sessionUsd ?? l.sessionUsd,
    }
  }

  function ttlFrom(
    share: number | undefined,
    recent?: '1h' | '5m',
    source = 'detected',
  ): Pick<Live, 'ttlMs' | 'ttlLabel' | 'ttlSource'> {
    if (opt.cacheTtl === '5m' || opt.cacheTtl === '1h') {
      return { ttlMs: opt.cacheTtl === '1h' ? HOUR : 5 * 60_000, ttlLabel: opt.cacheTtl, ttlSource: 'from settings' }
    }
    if (seenTtl) {
      return { ttlMs: seenTtl === '1h' ? HOUR : 5 * 60_000, ttlLabel: seenTtl, ttlSource: 'seen in this chat' }
    }
    if (recent) {
      return { ttlMs: recent === '1h' ? HOUR : 5 * 60_000, ttlLabel: recent, ttlSource: source }
    }
    if (share !== undefined && share > 0) {
      const is1h = share >= 0.5

      return { ttlMs: is1h ? HOUR : 5 * 60_000, ttlLabel: is1h ? '1h' : '5m', ttlSource: 'detected' }
    }

    return { ttlMs: 5 * 60_000, ttlLabel: '5m', ttlSource: 'assumed' }
  }

  // ============================================================ session

  on('session.start', async ($, e, next) => {
    // A command another plugin holds already is refused by the app. That must not stop this plugin from starting:
    // it is noted, and said once. This plugin's own commands are asked for at once. The ones Usage Pilot has too are
    // asked for a moment later, so that where it is still on it keeps them and goes on working beside this one.
    const taken: string[] = []
    // The two editions are two plugins with the same commands. Where both are on, Pro is the one that runs: Lite asks
    // for every command a moment after Pro has, finds them held, and steps back.
    const isLite = FIXED_EDITION === 'light'
    for (const command of COMMANDS) {
      if (isLite || SHARED_COMMANDS.has(command.name)) continue
      await $.command.register(command).catch(() => {
        taken.push(command.name)
      })
    }
    // A fresh install of one edition takes over what the other, or the build before the split, kept here.
    const adoptedFrom = await adoptStore($, await $.clock.now()).catch(() => undefined)
    const adoptedNote = adoptedFrom ? `Your usage history and what this plugin kept were taken over from the plugin installed before (${adoptedFrom}). That one can be turned off now; its own data is left as it was.` : ''
    // Lite learns a moment later whether Pro is on beside it: where it is, Lite steps back and does not say this.
    if (adoptedNote && !isLite) say($, 'info', adoptedNote)
    $.clock.after(isLite ? 700 : 300, () => {
      ;(async () => {
        for (const command of COMMANDS) {
          if (!isLite && !SHARED_COMMANDS.has(command.name)) continue
          await $.command.register(command).catch(() => {
            taken.push(command.name)
          })
        }
        // /edition is this family's own: held by another plugin, it is the other edition.
        const isSiblingOn = taken.includes('edition')
        // Usage Pilot holds /tokens and /devices: where it does, it draws its own bar above the prompt too.
        const isPilotOn = isSiblingOn || taken.includes('tokens') || taken.includes('devices')
        await update($, pilotAtom, () => isPilotOn)
        isSteppedBack = isSiblingOn
        noticeCfg.isSteppedBack = false
        if (adoptedNote && isLite && !isSiblingOn) say($, 'info', adoptedNote)
        if (isSiblingOn) {
          say($, 'info', `${BRAND.pro} is on too, so it is the one that runs: its commands and its bar are the ones you see, and ${BRAND.light} steps back. Turn one of the two off (in the desktop app: Customize, Plugins).`)
          noticeCfg.isSteppedBack = true
        } else if (taken.length > 0) {
          say(
            $,
            'info',
            `Another plugin holds ${taken.map(name => `/${name}`).join(', ')}, most likely Usage Pilot, which is still on. Those stay its own for now${isPilotOn ? ', and so does the bar above the prompt, so it is not drawn twice' : ''}; everything else here works. After /usage-import, turn Usage Pilot off (in the desktop app: Customize, Plugins) and they become this plugin's.`,
          )
        }
      })().catch(() => undefined)
    })
    const t0 = await $.clock.now()
    const startNo = ++generation
    /** False once the session ended or another began in this module: what was scheduled before does nothing more. */
    const isLive = (): boolean => startNo === generation
    forgetChat(t0, '')
    if (custom.errors.length > 0) say($, 'info', `Custom prices: ${custom.errors.join('; ')}. The built-in price is used for those.`, 'warning')

    let isPinging = false
    let isScanning = false
    let isScanQueued = false
    let isScanScheduled = false
    let lastScanAt = 0
    let preflightSeq = 0
    let isLedgerDirty = false
    let budgetToastDay = ''
    let paceToastDay = ''
    const projectToasts = new Set<string>()
    let budgetToastMonth = ''
    let isSyncing = false
    /** Set once a scan has finished: before that there is nothing true to publish. */
    let hasScanned = false
    let isStoreFull = false
    /** How often in a row another session wrote the scan cache first. */
    let scanClashes = 0
    /** What the last scan found on disk: an import is planned against it. */
    let lastWalk: { isWhole: boolean; onDisk: Set<string>; cache: ScanCache } | undefined
    /** The import last shown, so that apply imports what was read. */
    let previewed = ''
    let lastSyncAt = 0
    /** A scan found usage that no sync has published yet: kept until one has, so a change seen too soon after a sync is not forgotten. */
    let hasUnpublished = false
    let hasNewLedger = false
    let syncedAt = 0
    let syncError = ''
    /** What this device used, by hour and model: what it publishes. */
    let localRows: Rows = { models: [], rows: [] }
    /** Every device's file as last read from the shared place. */
    let docs: DeviceDoc[] = []
    const isClaudeDoc = (doc: DeviceDoc): boolean => !doc.extra?.provider || doc.extra.provider === 'anthropic'
    const claudeDocs = (): DeviceDoc[] => docs.filter(isClaudeDoc)
    const gist: GistState = { docs: [] }
    const surface = await $.session.surface()
    // This mod's own log of every request it saw: the history where no transcripts exist (Cowork).
    let ledger: Rows = asLedger(await $.store.get(LEDGER_KEY))
    /** What this session added to the log since it last saved it. */
    let unsaved: Rows = { models: [], rows: [] }
    const attachments = new Map<number, readonly PromptSubmitAttachment[]>()

    /** One line for the local log: the kind of failure and a message with paths, names and likely credentials taken out. */
    let logHome = ''
    const logIt = (area: string, problem: unknown, level: LogEntry['level'] = 'error'): void => {
      const raw = problem instanceof Error ? problem.message : String(problem)
      const msg = redactSecrets(redact(raw.slice(0, 2_000), logHome)).text.slice(0, 200)
      const entry: LogEntry = { at: Date.now(), level, area, code: failureKind(raw).code, msg, s: sessionKey }
      $.store
        .get('log')
        .then(held => {
          const kept = asLog(held)
          // The same failure again within ten minutes (a timer that fails each tick) is logged once.
          const isRepeat = kept.some(x => x.area === entry.area && x.msg === entry.msg && entry.at - x.at < 10 * MINUTE)

          return isRepeat ? undefined : $.store.set('log', [...kept, entry].slice(-100))
        })
        .catch(() => undefined)
    }
    /** As `logIt`, for a `.catch`: the failure is logged as a warning and the work goes on. */
    const quiet =
      (area: string) =>
      (err: unknown): undefined => {
        logIt(area, err, 'warn')

        return undefined
      }
    const later = (fn: () => Promise<unknown>) => {
      $.clock.after(1, () => {
        fn().catch((err: unknown) => {
          logIt('background', err)
          say($, 'info', `Usage: ${err instanceof Error ? err.message : String(err)}`)
        })
      })
    }

    const home = cleanPath((await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? '', '')
    logHome = home
    const claudeDir = async () => {
      const configured = await $.env.get('CLAUDE_CONFIG_DIR')

      return configured ? cleanPath(configured, home) : `${home}/.claude`
    }

    // Sessions run side by side on one store. A value that is read, changed and written back
    // is written only while it still stands at the version read; a miss reads again.
    const versioned = async <T,>(key: string): Promise<{ value: T | undefined; version: number }> => {
      const held = (await $.store.get(key, { isVersioned: true })) as { value?: T; version?: number } | undefined

      return { value: held?.value, version: held?.version ?? 0 }
    }
    const setIfVersion = async (key: string, value: unknown, version: number): Promise<boolean> => {
      const done = (await $.store.set(key, value, { ifVersion: version })) as { isSet?: boolean } | undefined

      return done?.isSet !== false
    }
    /** Reads, changes and writes one stored value, again while another session gets in first. */
    const change = async <T,>(key: string, fn: (held: T | undefined) => T): Promise<T> => {
      for (let attempt = 0; attempt < 6; attempt++) {
        const held = await versioned<T>(key)
        const changed = fn(held.value)
        if (await setIfVersion(key, changed, held.version)) return changed
      }
      throw new Error(`could not save ${key}: other sessions kept writing it`)
    }
    // Lite beside Pro starts nothing by itself either: Pro does, once.
    const isStopped = async (): Promise<boolean> => isSafe || isSteppedBack || (await read($, prefsAtom)).isStopped === true

    const identity = await identify($, opt.deviceName)
    const me: DeviceInfo = identity.me
    const writer = identity.writer
    const isCowork = me.kind === 'cowork'

    // Where the devices meet: a synced folder where one is set, else a gist of the token's account.
    // The plugin's settings come first; a token or folder given in the Devices tab or with
    // /devices link is kept in this plugin's store, for where there is no settings screen (Cowork).
    let target: Target = { kind: 'off' }
    let where = ''
    let isLinkedHere = false
    /** Set where a token an older version kept in plain text was found and taken out. */
    let hadPlainToken = false
    const placeTarget = async (): Promise<void> => {
      const link = ((await $.store.get(LINK_KEY)) ?? {}) as { token?: unknown; folder?: string }
      // A credential belongs in the app's secret settings, never in this store: one found
      // here (an older version put it there) is removed, and asked for again as a setting.
      if (link.token !== undefined) {
        hadPlainToken = hadPlainToken || (typeof link.token === 'string' && link.token.length > 0)
        await $.store.set(LINK_KEY, link.folder ? { folder: String(link.folder) } : {})
      }
      const named = opt.syncFolder || (opt.syncToken ? '' : String(link.folder ?? ''))
      const token = opt.syncToken
      const folder = cleanPath(named, home)
      // A relative folder would land in whatever project the session is in.
      const isFolderPlaced = /^(\/|[A-Za-z]:\/)/.test(folder)
      // Cowork's machine holds none of the computer's folders but the ones it was given:
      // a folder that is not there is not made, since nothing would carry it to the other devices.
      const isReachable = !named || !isFolderPlaced || !isCowork || (await $.fs.exists(folder).catch(() => false))
      syncError = ''
      if (named && isFolderPlaced && isReachable) target = { kind: 'folder', folder }
      else if (token) target = { kind: 'gist', token }
      else {
        target = { kind: 'off' }
        if (named && !isFolderPlaced) syncError = `the sync folder "${named}" must be a full path, or start with ~`
        else if (named) {
          syncError = `the sync folder "${named}" is on your computer, where Cowork cannot reach it: set a GitHub token in the plugin setting "Device sync: GitHub token" instead (it can stay beside the folder)`
        }
      }
      where = target.kind === 'folder' ? `the folder ${target.folder}` : 'a private GitHub gist'
      isLinkedHere = !opt.syncFolder && !opt.syncToken && target.kind !== 'off'
    }
    await placeTarget()
    // Cowork is asked in words, not in slash commands: there Claude can read the numbers itself.
    if (isCowork) {
      await $.tool
        .register({
          name: 'usage_report',
          description:
            "The person's Claude usage as text: rate limits and when they reset, the prompt cache, this chat's cost, today, the week and the month at API list prices, and what each of their devices used. Call it when they ask how much they have used or have left.",
          inputSchema: { type: 'object', properties: {} },
          isReadOnly: true,
        })
        .catch(() => undefined)
    }
    const version = await $.fs
      .read(`${$.plugin.root}/.claude-plugin/plugin.json`)
      .then(text => String((JSON.parse(text) as { version?: string }).version ?? VERSION))
      .catch(() => VERSION)

    type Found = { path: string; size: number; mtimeMs: number }
    /** Lists the transcripts under `dir`; false when a folder in it could not be listed. */
    const listJsonl = async (dir: string, depth: number, out: Found[]): Promise<boolean> => {
      let entries
      try {
        entries = await $.fs.list(dir)
      } catch {
        return false
      }
      let isWhole = true
      for (const entry of entries) {
        const path = `${dir}/${entry.name}`
        if (entry.kind === 'file' && entry.name.endsWith('.jsonl')) {
          out.push({ path, size: entry.size, mtimeMs: entry.mtimeMs })
        } else if (entry.kind === 'dir' && depth > 0 && entry.name !== 'memory') {
          isWhole = (await listJsonl(path, depth - 1, out)) && isWhole
        }
      }

      return isWhole
    }

    // ---------------------------------------------------------- devices

    const checkBudgets = (today: number, month: number, t: number, isEverywhere: boolean, hist: History | null = null, ownHist: History | null = hist) => {
      const across = isEverywhere ? ' across your devices' : ''
      const day = dayKey(t)
      const monthly = monthBudget(hist, opt.monthlyBudgetUsd, opt.budgetRollover).budget
      // A warning ahead of the budget: said once a day, and only with a few days of the month to judge from.
      const at = new Date(t)
      const elapsed = at.getDate() - 1 + at.getHours() / 24
      const daysIn = new Date(at.getFullYear(), at.getMonth() + 1, 0).getDate()
      const projected = elapsed >= 3 ? (month / elapsed) * daysIn : 0
      if (monthly > 0 && month < monthly && projected > monthly * 1.1 && paceToastDay !== day) {
        paceToastDay = day
        say($, 'budget', `At this pace the month ends near ${usd(projected)}${across}, over your budget of ${usd(monthly)} (API prices, a forecast from ${Math.floor(elapsed)} days).`)
      }
      if (opt.dailyBudgetUsd > 0 && today >= opt.dailyBudgetUsd && budgetToastDay !== day) {
        budgetToastDay = day
        say($, 'budget', `Daily budget reached: ${usd(today)} of ${usd(opt.dailyBudgetUsd)} today${across} (API prices).`)
      }
      const thisMonth = monthKey(t)
      // Projects are known to this device's own history only: the devices' sum has a device where a project stands.
      for (const p of ownHist ? projectSpend(ownHist, opt.projectBudgets) : []) {
        const key = `${thisMonth}:${p.label}`
        if (p.share < 1 || projectToasts.has(key)) continue
        projectToasts.add(key)
        say($, 'budget', `Project budget reached: ${p.label} is at ${usd(p.usd)} of ${usd(p.budget)} this month (API prices).`, 'warning')
      }
      if (monthly > 0 && month >= monthly && budgetToastMonth !== thisMonth) {
        budgetToastMonth = thisMonth
        say($, 'budget', `Monthly budget reached: ${usd(month)} of ${usd(monthly)} this month${across} (API prices).`)
      }
    }

    /** Draws the devices from what is known now: this one's fresh rows and the others' last files. */
    const showDevices = async (status?: Devices['status']): Promise<void> => {
      const t = await $.clock.now()
      const l = await read($, liveAtom)
      // A file another provider's tool published is shown apart (/usage-pro providers): Claude's totals and limits hold Claude's usage only.
      const list = devicesOf(claudeDocs(), me, writer, localRows, t)
      const isEverywhere = list.length > 1
      const all = isEverywhere ? { ...summarize(devicesCache(list), t, l.rateLimits, 0, billingPeriod(t, opt.billingDay)), source: 'devices' } : null
      await update($, allHistoryAtom, () => all)
      await update($, devicesAtom, () => ({
        ...summarizeDevices(list, me.id, t, l.rateLimits),
        at: t,
        target: target.kind,
        where,
        status: status ?? (syncError ? 'error' : target.kind === 'off' ? 'off' : isSyncing ? 'syncing' : 'ok'),
        ...(syncError ? { error: syncError } : {}),
        syncedAt,
        isLinkedHere,
        isCowork,
      }))
      const ownSpent = await read($, historyAtom)
      const spent = all ?? ownSpent
      if (spent) checkBudgets(spent.today.usd, spent.month.usd, t, isEverywhere, spent, ownSpent)
    }

    // ---- what leaves this device is encrypted where a passphrase is set; the key is made once a session and kept in memory only
    const ring = keyRing(opt.syncPassphrase, () => $.clock.now())
    let syncReport = emptyReport()
    let syncFailures = 0
    let syncHoldUntil = 0
    let syncUnread: string[] = []
    const ownSalt = async (): Promise<string> => {
      const held = await $.store.get('sync-salt')
      if (typeof held === 'string' && fromBase64(held)?.length === 16) return held
      const made = toBase64(crypto.getRandomValues(new Uint8Array(16)))
      await $.store.set('sync-salt', made)

      return made
    }
    const sealAs = async (text: string, purpose: string, id: string): Promise<string> => {
      const salt = await ownSalt()
      const key = await ring.for(salt, KDF_ROUNDS, true)
      if (!key) throw new Error('no key could be made from the passphrase')

      return sealText(text, purpose, id, { key, salt, iter: KDF_ROUNDS }, crypto.getRandomValues(new Uint8Array(12)))
    }
    const seal = opt.syncPassphrase ? (text: string, id: string) => sealAs(text, 'device', id) : undefined
    /** The optional parts of this device's file: each only where its category is turned on here. */
    // ---- other providers: their logs are read by the report, and by themselves where reading is on, so what the devices share is current
    const providerDisk = {
      list: (path: string) => $.fs.list(path).catch(() => []),
      read: (path: string, offset: number, length: number) => $.fs.read(path, { offset, length }),
    }
    const isProviderOn = (provider: LocalProvider): boolean => opt.otherProviders === provider || opt.otherProviders === 'all'
    const providerRoot = async (provider: LocalProvider): Promise<string> => {
      const envHome = provider === 'codex' ? await $.env.get('CODEX_HOME') : await $.env.get('GEMINI_CLI_HOME')
      const configured = cleanPath(envHome ?? '', home)
      if (!(configured || home)) return ''

      return provider === 'codex' && configured ? configured : `${configured || home}/.${provider}`
    }
    const scanProvider = async (provider: LocalProvider, t: number) => {
      const key = `${provider}-v1`
      const held = await versioned(key)
      const got = await scanProviderFiles(providerDisk, provider, await providerRoot(provider), t, asForeign(held.value))
      await setIfVersion(key, got.cache, held.version).catch(quiet('providers'))

      return got
    }
    let lastProviderScanAt = 0
    let isProviderScanning = false
    /** Reads the enabled providers' logs anew, at most every quarter hour and never faster than the transcripts are read. */
    const refreshProviders = async (t: number): Promise<void> => {
      if (opt.otherProviders === 'off' || isSafe || isSteppedBack || isProviderScanning || asEdition((await read($, prefsAtom)).edition) !== 'pro') return
      if (lastProviderScanAt && t - lastProviderScanAt < Math.max(15 * 60_000, res().rescanMs)) return
      isProviderScanning = true
      lastProviderScanAt = t
      try {
        let hasNew = false
        for (const provider of ['codex', 'gemini'] as LocalProvider[]) {
          if (!isProviderOn(provider) || !(await providerRoot(provider))) continue
          const was = JSON.stringify(shareOf(asForeign(await $.store.get(`${provider}-v1`)), t)?.rows ?? [])
          const { cache } = await scanProvider(provider, t)
          hasNew ||= JSON.stringify(shareOf(cache, t)?.rows ?? []) !== was
        }
        // New usage of another tool is news for the other devices as Claude's is.
        if (hasNew) hasUnpublished = true
      } finally {
        isProviderScanning = false
      }
    }
    /** What the other devices shared of a provider's usage, with each device's name. */
    const sharedProviders = (provider: LocalProvider): { names: string[]; usage: SharedUsage[] } => {
      const from = claudeDocs().filter(d => d.id !== me.id && !d.gone && d.extra?.providers?.[provider])

      return { names: from.map(d => d.name), usage: from.map(d => d.extra?.providers?.[provider]).filter((u): u is SharedUsage => u !== undefined) }
    }
    const toldOffers = new Set<string>()
    let lastOfferCheck = 0
    /** Says when an offer on a plan is about to end: once as it comes near, once on its last day, on one device's chat each. */
    const checkOffers = async (t: number): Promise<void> => {
      if (opt.plans.plans.length === 0 || t - lastOfferCheck < 3_600_000) return
      lastOfferCheck = t
      for (const offer of endingOffers(opt.plans.plans, t)) {
        if (toldOffers.has(offer.key)) continue
        toldOffers.add(offer.key)
        let isNew = false
        await change<string[]>('offers-told', held => {
          const list = Array.isArray(held) ? held.filter((x): x is string => typeof x === 'string') : []
          isNew = !list.includes(offer.key)

          return isNew ? [...list, offer.key].slice(-24) : list
        }).catch(quiet('plans'))
        if (isNew) say($, 'budget', offer.text, 'warning')
      }
    }

    const docExtra = async (): Promise<DocExtra> => {
      const t = await $.clock.now()
      const day = ((await $.store.get('warm-day')) ?? {}) as { day?: string; usd?: number }
      const hist = await read($, historyAtom)
      const shares = opt.syncCategories.on
      const shared = profileSettings({ ...opt, ...(await ownSettings()) })
      // With log reading on, the numbers of the other tools go to the person's own devices as Claude's do.
      const sharedHere: NonNullable<DocExtra['providers']> = {}
      for (const provider of ['codex', 'gemini'] as LocalProvider[]) {
        const mine = isProviderOn(provider) ? shareOf(asForeign(await $.store.get(`${provider}-v1`)), t) : undefined
        if (mine) sharedHere[provider] = mine
      }
      const snap = JSON.stringify(shared)
      let settingsAt = ((await $.store.get('settings-at')) ?? {}) as { snap?: string; at?: number }
      if (shares.has('settings') && settingsAt.snap !== snap) {
        settingsAt = { snap, at: t }
        await $.store.set('settings-at', settingsAt)
      }

      return {
        ...(acctKey ? { acct: acctKey } : {}),
        ...(day.day === dayKey(t) && Number(day.usd) > 0 ? { warm: { day: day.day, usd: Number(day.usd) } } : {}),
        ...(shares.has('projects') && hist?.monthProjects ? { projects: mappedProjects(hist.monthProjects, opt.projectMap.map) } : {}),
        ...(shares.has('settings') ? { settings: { at: settingsAt.at ?? t, values: shared } } : {}),
        ...(Object.keys(sharedHere).length > 0 ? { providers: sharedHere } : {}),
        ...(shares.has('learning') ? { learning: { gaps, cal: asCalibration(await $.store.get('preflight-cal')).slice(-30).map(c => [c.at, c.predicted, c.actual, c.steps]) } } : {}),
        // Without the folder it names: a path of this computer stays here.
        ...(syncError ? { err: syncError.replace(/(sync folder) .*$/, '$1').slice(0, 120) } : {}),
      }
    }

    /** One sync. Resolves why none was made, where none was: a command says so and does not call it done. */
    const sync = async (): Promise<string | undefined> => {
      if (target.kind === 'off') return 'no sync place is set'
      if (isSyncing) return 'a sync is running already'
      if (!hasScanned) return 'the history is still being read: it syncs by itself once that is done'
      // Taken before the first wait: two calls in the same moment do not both go on.
      isSyncing = true
      let isRun = false
      try {
        if (await isStopped()) return isSafe ? 'safe mode holds device sync' : 'the emergency stop holds device sync (/usage-stop resume)'
        const wait = syncHoldUntil - (await $.clock.now())
        if (wait > 0) return `sync waits ${dur(wait)} after the last failure`
        isRun = true
        lastSyncAt = await $.clock.now()
        await showDevices('syncing')
        const report = emptyReport()
        report.retries = syncReport.retries
        const p0 = isProfiling ? performance.now() : 0
        const hadUnpublished = hasUnpublished
        hasUnpublished = false
        try {
          docs = await syncOnce($, target, gist, me, writer, localRows, lastSyncAt, version, { ring, seal, extra: await docExtra(), report })
        } catch (err) {
          hasUnpublished ||= hadUnpublished
          throw err
        }
        if (isProfiling) mark('device sync', p0)
        syncReport = report
        syncUnread = target.kind === 'gist' ? (gist.unread ?? []) : syncUnread
        syncedAt = await $.clock.now()
        syncError = ''
        syncFailures = 0
        // What the other devices learned about breaks is added to this one's, where that is shared here.
        if (opt.syncCategories.on.has('learning')) {
          // And how far preflight estimates were off there (07.10): the correction rests on every device's turns.
          const cal = asCalibration(await $.store.get('preflight-cal'))
          const calFrom = Number(await $.store.get('preflight-cal-from')) || 0
          const sources = claudeDocs()
          const merged = mergeCal(cal, sources, me.id, calFrom)
          if (merged.length !== cal.length || merged.some((c, i) => c.at !== cal[i]?.at)) {
            await change<Calibration[]>('preflight-cal', held => mergeCal(asCalibration(held), sources, me.id, calFrom))
          }
        }
      } catch (err) {
        syncError = err instanceof Error ? err.message : String(err)
        syncFailures += 1
        // Where the other side says how long to wait, no try is made before then.
        if (err instanceof RetryLater) syncHoldUntil = (await $.clock.now()) + err.waitMs
        logIt('sync', err, failureKind(syncError).isTransient ? 'warn' : 'error')
      } finally {
        isSyncing = false
        if (isRun) await showDevices()
      }

      return undefined
    }

    const devices = async (args: string): Promise<string> => {
      const [verb = '', ...rest] = args.trim().split(/\s+/)
      const name = rest.join(' ').trim()
      if (verb === 'name') {
        const given = plainName(name)
        if (!given) return `This device is "${me.name}". Give it another with /devices name <name>.`
        await rename($, given, opt.deviceName)
        me.name = given
        await sync()
        await showDevices()

        return `This device is now "${me.name}".`
      }
      if (verb === 'forget') {
        const wanted = name.toLowerCase()
        const doc = docs.find(d => d.id !== me.id && !d.gone && (d.name.toLowerCase() === wanted || d.id === wanted))
        if (!doc) {
          const known = docs.filter(d => d.id !== me.id && !d.gone).map(d => d.name)

          return known.length ? `No other device is named "${name}". There ${known.length === 1 ? 'is' : 'are'}: ${known.join(', ')}.` : 'No other device is synced.'
        }
        const gone = tombstone(doc, await $.clock.now())
        await push($, target, gist, gone, { seal })
        docs = docs.map(d => (d.id === doc.id ? gone : d))
        await showDevices()

        return `Forgot "${doc.name}". A device that is still in use comes back at its next sync.`
      }
      if (verb === 'link') return link(name)
      if (verb === 'unlink') {
        await $.store.set(LINK_KEY, {})
        const was = target.kind
        await placeTarget()
        gist.id = undefined
        gist.etag = undefined
        gist.docs = []
        if (target.kind === 'off') docs = []
        await showDevices()

        return target.kind !== 'off'
          ? `Still synced through ${where}: that is set in the plugin settings.`
          : was === 'off'
            ? 'This device was not linked.'
            : 'Unlinked: this device no longer publishes or reads. What it published stays until another device runs /devices forget.'
      }
      if (verb === 'sync') {
        if (target.kind === 'off') return devicesLine(await read($, devicesAtom))
        const held = await sync()
        if (held) return `Not synced now: ${held}.`
      } else if (verb) {
        return 'Usage: /devices, /devices sync, /devices link <folder>, /devices unlink, /devices name <name>, /devices forget <name>.'
      }
      later(async () => {
        await update($, tabAtom, () => 'devices')
        await $.ui.open({ id: STATS, title: 'Token stats' })
      })

      return devicesLine(await read($, devicesAtom))
    }

    /**
     * Sets the folder where this device meets the others, from the Devices tab's field or
     * /devices link, and syncs at once. A token is not taken here: a command's arguments are
     * shown in the chat and this store is a plain file, so a token goes into the secret setting.
     */
    const link = async (value: string): Promise<string> => {
      const given = value.trim().replace(/^["']|["']$/g, '')
      if (!given) {
        return 'Give a folder your cloud drive keeps in sync on every device: /devices link <folder>. For a GitHub gist, paste a token into the plugin setting "Device sync: GitHub token".'
      }
      if (opt.syncFolder || opt.syncToken) {
        return `Device sync is set in the plugin settings (${opt.syncFolder ? 'a folder' : 'a token'}): change it there.`
      }
      const isFolder = /^(~|\/|[A-Za-z]:[\\/])/.test(given)
      if (!isFolder) {
        return /^[A-Za-z0-9_]{20,255}$/.test(given)
          ? 'A token is not taken here: what is typed in a command shows in the chat, and this plugin\'s store is a plain file. Paste it into the plugin setting "Device sync: GitHub token", which the app keeps as a secret. If that was a real token, replace it on github.com.'
          : 'That is no full folder path: a folder starts with /, ~ or a drive letter.'
      }
      await $.store.set(LINK_KEY, { folder: given })
      await placeTarget()
      gist.id = undefined
      gist.etag = undefined
      gist.docs = []
      if (target.kind === 'off') {
        await showDevices()

        return `Not linked: ${syncError}.`
      }
      if (!hasScanned) await runScan()
      const held = await sync()
      if (held) return `Linked through ${where}. Not synced yet: ${held}.`
      if (syncError) return `Saved, but the first sync failed: ${syncError}.`
      const others = docs.filter(d => d.id !== me.id && !d.gone).length

      return (
        `Linked through ${where}. ` +
        (others > 0
          ? `Found ${others} other device${others === 1 ? '' : 's'}.`
          : 'No other device there yet: set the same folder on each of them.')
      )
    }

    /** The usage in words: what a command answers where no pane is drawn, and what Claude reads in Cowork. */
    const report = async (): Promise<string> => {
      const t = await $.clock.now()
      if (!hasScanned) await runScan().catch(quiet('scan'))

      return usageReport(await read($, liveAtom), await read($, historyAtom), await read($, devicesAtom), t)
    }

    const exportUsage = async (): Promise<string> => {
      const t = await $.clock.now()
      const list = devicesOf(claudeDocs(), me, writer, localRows, t)
      const csv = exportCsv(list)
      const rows = csv.split('\n').length - 2
      if (rows <= 0) return 'Nothing to export yet.'
      const path = `${await claudeDir()}/usage-pro/usage-${dayKey(t)}.csv`
      await $.fs.write(path, csv)

      return `Exported ${rows} rows (per day, device and model) to ${path}.`
    }

    // ---------------------------------------------------------- history

    let scanRun: Promise<void> | undefined
    /** Whoever waits for a scan while one runs waits for that one, and one more is queued for what changed since it began. */
    const runScan = (): Promise<void> => {
      if (scanRun) {
        isScanQueued = true
        return scanRun
      }
      const run: Promise<void> = scanOnce().finally(() => {
        if (scanRun === run) scanRun = undefined
      })
      scanRun = run

      return run
    }
    const scanOnce = async (): Promise<void> => {
      if (isScanning) {
        isScanQueued = true
        return
      }
      isScanning = true
      // Counted from its start: a slow first scan is not asked for again by every tick while it runs.
      lastScanAt = await $.clock.now()
      const p0 = isProfiling ? performance.now() : 0
      try {
        await update($, scanningAtom, () => 'Scanning transcripts…')
        const stored = await versioned<unknown>(SCAN_KEY)
        // A usage cache in a form this version does not know was written by a newer one. It holds the only count of chats
        // whose transcripts are gone, so it is copied to a file before this version starts its own; if it cannot be, it is left alone.
        const storedV = (stored.value as { v?: unknown } | undefined)?.v
        if (typeof storedV === 'number' && storedV > 2) {
          const path = `${await claudeDir()}/usage-pro/backups/usage-cache-v${storedV}-${dayKey(await $.clock.now())}.json`
          const isKept = await $.fs.write(path, JSON.stringify(stored.value)).then(
            () => true,
            () => false,
          )
          if (!isKept) {
            say($, 'info', 'The usage history here was written by a newer version of this plugin and could not be copied to a file, so this version leaves it alone and shows no history. Update the plugin.', 'warning')
            // The start itself went through: this is no failed start, and safe mode does not come of it.
            await $.store.set('boot', { fails: 0 }).catch(quiet('store'))

            return
          }
          say($, 'info', `The usage history here was written by a newer version of this plugin. It was copied to ${path} before this version started its own from the transcripts on disk.`, 'warning')
        }
        const old = asCache(stored.value)
        const layer = asLayer(await $.store.get(LEGACY_KEY))
        const found: Found[] = []
        const root = `${await claudeDir()}/projects`
        // No projects folder at all is a whole (empty) listing: nothing was skipped.
        const isWalkWhole = (await listJsonl(root, 3, found)) || !(await $.fs.exists(root).catch(() => true))
        const isSame = (f: Found) => {
          const was = old.files[f.path]

          return was !== undefined && was.size === f.size && was.mtimeMs === f.mtimeMs
        }
        // A file folded into an archive to save room is read again only where it has grown since.
        const counted = (f: Found) => (old.files[f.path] ? undefined : countedUpTo(old, f.path))
        const fresh = found.filter(f => {
          const upTo = counted(f)

          return upTo === undefined || f.size > upTo
        })
        const changed = fresh.filter(f => !isSame(f)).length
        const cache: ScanCache = { v: 2, files: {} }
        let done = 0
        const scanStarted = performance.now()
        for (const f of fresh) {
          const upTo = counted(f)
          const was = old.files[f.path] ?? (upTo === undefined ? undefined : countedTo(upTo))
          if (was && isSame(f)) {
            cache.files[f.path] = was
            continue
          }
          try {
            const readAt = (offset: number, length: number) => $.fs.read(f.path, { offset, length })
            cache.files[f.path] = await readTranscript(readAt, f.size, f.mtimeMs, was)
          } catch {
            if (old.files[f.path]) cache.files[f.path] = old.files[f.path] as FileAgg
          }
          done += 1
          if (done % 3 === 0) await update($, scanningAtom, () => `Reading ${done} of ${changed} changed transcripts…`)
          // On a weak computer the scan gives way now and then, so typing and the app stay responsive.
          const r = res()
          if (r.pauseEvery > 0 && done % r.pauseEvery === 0 && done < changed) await $.clock.sleep(r.pauseMs)
        }
        carryOver(old, cache, isWalkWhole, new Set(found.map(f => f.path)))
        // `auto` on a computer that reads slowly steps down from full, once, and says so.
        if (hasScanned && shouldStepDown(opt.resourceProfile, tierNow(), performance.now() - scanStarted, done)) {
          isSteppedDown = true
          say($, 'info', 'Transcripts read slowly on this computer, so Usage Pilot Pro looks less often for the rest of this session (resource profile efficient). Set the resource profile to full to keep the faster pace.')
        }
        const t = await $.clock.now()
        lastScanAt = t
        lastWalk = { isWhole: isWalkWhole, onDisk: new Set(found.map(f => f.path)), cache }
        try {
          // What an import holds shares the store: the cache fits into what is left.
          const room = STORE_LIMIT - (layer ? JSON.stringify(layer).length : 0)
          // Another session saved its own scan meanwhile: its cache is kept, and this one is
          // built again on top of it, so neither session's archives are lost.
          if (await setIfVersion(SCAN_KEY, fitCache(cache, t, room), stored.version)) scanClashes = 0
          else if (++scanClashes <= 2) isScanQueued = true
          isStoreFull = false
        } catch {
          // The views below still hold; the next scan reads the changed files again.
          if (!isStoreFull) say($, 'info', 'The usage history could not be saved: the plugin store is full. The stats still show, and are read again each session.')
          isStoreFull = true
        }
        const l = await read($, liveAtom)
        // Where Claude Code keeps no transcripts (Cowork), this mod's own log is the history.
        const isLedger = Object.keys(cache.files).length === 0
        // Another session may have added to the log since this one read it.
        if (isLedger && !isLedgerDirty) {
          const there = asLedger(await $.store.get(LEDGER_KEY))
          if (there.rows.length > 0) ledger = there
        }
        // Where the log is the history, the log an import brought is part of it.
        const logged = merger({ models: [...ledger.models], rows: ledger.rows.map(r => [...r]) })
        if (isLedger && layer) logged.add(layer.ledger)
        for (const agg of [...Object.values(cache.files), ledger]) agg.models.forEach(noteUsed)
        const own: FileAgg = {
          size: 0,
          mtimeMs: 0,
          sessionId: 'usage-pro-log',
          cwd: 'this app',
          last: t,
          models: logged.rows.models,
          rows: logged.rows.rows,
        }
        const view = withLegacy(isLedger ? { v: 2, files: { ledger: own } } : cache, layer?.archives)
        const hist = {
          ...summarize(view, t, l.rateLimits, changed, billingPeriod(t, opt.billingDay)),
          source: isLedger ? 'ledger' : 'transcripts',
          ...(layer && layer.req > 0 ? { imported: { req: layer.req, usd: layer.micros / 1e6, at: layer.at } } : {}),
        }
        localRows = foldAll(view)
        await update($, historyAtom, () => hist)
        await $.store.set('ttlShare', hist.ttl1hShare)
        if (hist.ttlRecent) await $.store.set('ttlRecent', hist.ttlRecent)
        // The history's lifetime is a guess for a chat that has none of its own: what this chat or the app said stands.
        await update($, liveAtom, x => (x.ttlSource === 'from this chat' || x.ttlSource === 'reported by the app' ? x : { ...x, ...ttlFrom(hist.ttl1hShare, hist.ttlRecent) }))
        const isFirstScan = !hasScanned
        hasScanned = true
        if (isProfiling) mark('reading transcripts', p0)
        // A start that got this far is no failed start.
        if (isFirstScan) await $.store.set('boot', { fails: 0 }).catch(quiet('store'))
        // The summary of the period just ended is made once the transcripts are read, not before.
        if (isFirstScan && isProNow && opt.periodicReport !== 'off') {
          const due = periodDue(opt.periodicReport, t0, String((await $.store.get('report-last')) ?? ''))
          if (due) {
            const filter = parseFilter(due.filter, t0)
            const sum = sumRange(view, filter)
            // Marked as done either way: a period without usage gets no file and is not asked about again.
            await $.store.set('report-last', due.key)
            if (sum.total.req > 0) {
              const path = `${await claudeDir()}/usage-pro/reports/summary-${due.key}.md`
              await $.fs.write(path, reportText(sum, filter, ['total', 'cache', 'models', 'days'], false, t0))
              say($, 'info', `Your ${opt.periodicReport} summary (${filter.label}: ${usd(sum.total.usd)}) is in ${path}. Nothing was sent anywhere.`)
            }
          }
        }
        await showDevices()
        // Publish what changed after a few minutes; look for the other devices' news every quarter hour.
        // A cloud session's machine may be gone by then: it publishes as soon as it has something new.
        // After a failure each device waits a little differently (up to a tenth longer), so several do not all try again at once.
        // Without transcripts (Cowork) the request log is the history: a new request there is news too.
        hasUnpublished ||= changed !== 0 || hasNewLedger
        hasNewLedger = false
        if (isSyncDue(t)) later(sync)
      } finally {
        isScanning = false
        await update($, scanningAtom, () => '')
        if (isScanQueued) {
          isScanQueued = false
          later(runScan)
        }
      }
    }

    // ---------------------------------------------------------- keep-warm

    /** Pings sent since the person's last turn, and when the policy last looked. */
    let pingsThisIdle = 0
    /** After a ping that was not answered the next waits: one minute, then two, four, up to fifteen. */
    let pingHoldUntil = 0
    let failedPings = 0
    let lastWarmCheck = 0
    let gaps: number[] = asGaps(await $.store.get('gaps'))
    const WARM_DAY = 'warm-day'

    const keepWarm = async (t: number): Promise<void> => {
      const tickGapMs = lastWarmCheck ? t - lastWarmCheck : 0
      lastWarmCheck = t
      const p = await read($, prefsAtom)
      // This chat's own switch wins over the setting: on here, or off here.
      if (!(chat.keepWarm ?? p.keepWarm) || p.isStopped || isSafe || isSteppedBack || isPinging || isTurnActive) return
      const l = await read($, liveAtom)
      if (!l.lastRefreshAt || l.isTurnRunning || t < pingHoldUntil) return
      // A chat resumed and not used yet has no turn of its own: it is idle since this session began,
      // so the keep-warm time and the break-even count run for it as for any other.
      const idleSince = Math.max(l.lastTurnEndAt, l.turnStartedAt) || t0
      const today = dayKey(t)
      const day = ((await $.store.get(WARM_DAY)) ?? {}) as { day?: string; usd?: number }
      const newest = l.samples.reduce((at, sample) => Math.max(at, sample.t), 0)
      // One policy for every ping: see warm.ts. Nothing is sent that it does not allow.
      const verdict = decideWarm({
        mode: opt.keepWarmMode,
        leftMs: l.lastRefreshAt + l.ttlMs - t,
        marginMs: l.ttlMs >= 30 * 60_000 ? 4 * 60_000 : 75_000,
        contextTokens: l.contextTokens ?? 0,
        model: l.model,
        ttl: ttlOf(l),
        ttlMs: l.ttlMs,
        idleMs: Math.max(0, t - idleSince),
        maxIdleMs: l.ttlMs + opt.keepWarmMinutes * 60_000,
        pingsThisIdle,
        limits: l.rateLimits,
        stopPercent: opt.keepWarmStopPercent,
        reservePercent: opt.reservePercent,
        readingAgeMs: newest ? t - newest : 0,
        // What the other devices' pings cost today counts against the same cap.
        dayUsd: (day.day === today ? Number(day.usd) || 0 : 0) + claudeDocs().filter(d => d.id !== me.id && !d.gone && d.extra?.warm?.day === today).reduce((sum, d) => sum + (d.extra?.warm?.usd ?? 0), 0),
        dailyCapUsd: opt.keepWarmDailyUsd,
        // With what the other devices learned, where that is shared here: a view, this device's own list stays its own.
        gaps: opt.syncCategories.on.has('learning') ? mergeGaps(gaps, claudeDocs(), me.id) : gaps,
        tickGapMs,
      })
      if (!verdict.ping) {
        const note = verdict.reason || undefined
        if (verdict.reason && l.warm.note !== note) {
          await update($, liveAtom, x => ({ ...x, warm: { ...x.warm, note, pingUsd: verdict.pingUsd, coldUsd: verdict.coldUsd, returnChance: verdict.returnChance } }))
        }
        return
      }

      isPinging = true
      forks += 1
      try {
        const started = await $.clock.now()
        const r = await $.model.fork({ prompt: KEEPALIVE_PROMPT })
        const usage = 'usage' in r ? r.usage : undefined
        const cost = usage ? costOf(usage, l.model, ttlOf(l)) : 0
        const isRead = usage ? usage.cache_read_input_tokens >= (l.contextTokens ?? 0) * 0.5 : false
        // A ping that found the cache gone wrote it anew, and paid for that: the cache is warm again from here.
        const isRewritten = usage ? !isRead && (l.contextTokens ?? 0) > 0 && usage.cache_creation_input_tokens >= (l.contextTokens ?? 0) * 0.5 : false
        const note = r.isAnswered
          ? isRead
            ? undefined
            : 'the last ping found the cache gone'
          : `the last ping failed (${r.reason})`
        // Only a ping that was answered counts toward break-even: one that failed cost nothing and kept nothing warm.
        if (r.isAnswered) {
          pingsThisIdle += 1
          failedPings = 0
        } else {
          pingHoldUntil = started + Math.min(15, 2 ** failedPings) * 60_000
          failedPings += 1
        }
        await update($, liveAtom, x => ({
          ...x,
          lastRefreshAt: isRead || isRewritten ? started : x.lastRefreshAt,
          ownUsd: x.ownUsd + cost,
          warm: { pings: x.warm.pings + 1, usd: x.warm.usd + cost, lastAt: started, note, pingUsd: verdict.pingUsd, coldUsd: verdict.coldUsd, returnChance: verdict.returnChance },
          cacheLog: withEvent(x.cacheLog, { at: started, kind: 'ping', read: usage?.cache_read_input_tokens ?? 0, write: usage?.cache_creation_input_tokens ?? 0 }),
        }))
        // The day's cap is one for all sessions here: each adds what its own ping cost.
        await change<{ day: string; usd: number; pings: number }>(WARM_DAY, held =>
          held?.day === today ? { day: today, usd: held.usd + cost, pings: held.pings + 1 } : { day: today, usd: cost, pings: 1 },
        ).catch(quiet('keep-warm'))
      } finally {
        forks -= 1
        isPinging = false
      }
    }

    // One heads-up per idle stretch, shortly before a big cache expires.
    const coolingCheck = async (t: number): Promise<void> => {
      if (!opt.coolingAlert) return
      const l = await read($, liveAtom)
      const p = await read($, prefsAtom)
      if ((chat.keepWarm ?? p?.keepWarm) || l.isTurnRunning || isTurnActive || !l.lastRefreshAt) return
      if (coolingAlertedFor === l.lastRefreshAt) return
      const cache = cacheState(l, t)
      if (!cache.isWarm || !cache.isCooling) return
      coolingAlertedFor = l.lastRefreshAt
      const ctx = l.contextTokens ?? 0
      if (ctx < 20_000) return
      const rewrite = contextCost(ctx, l.model, ttlOf(l))
      say(
        $,
        'cache',
        `Prompt cache cools in ${shortDur(cache.leftMs)}: reply before then, or the next message ` +
          `re-writes ${tok(ctx)} tokens (≈ ${usd(rewrite.cold - rewrite.warm)} extra). /keepwarm on keeps it hot.`,
      )
    }

    /** Writes this mod's own request log to the store where it has grown. */
    const saveLedger = async (): Promise<void> => {
      if (!isLedgerDirty) return
      isLedgerDirty = false
      const mine = unsaved
      unsaved = { models: [], rows: [] }
      const t = await $.clock.now()
      try {
        // Other sessions write the same log (Cowork runs several at once): add to what is there
        // now, and write only if nobody wrote in between. Old hours are rolled up, never dropped.
        const all = await change<Rows>(LEDGER_KEY, there => {
          const held = asLedger(there)
          const sum = merger({ models: [...held.models], rows: held.rows.map(r => [...r]) })
          sum.add(mine)

          return coarsen(sum.rows, t)
        })
        // What came in while saving is added again at the next save: show it meanwhile.
        const shown = merger({ models: [...all.models], rows: all.rows.map(r => [...r]) })
        shown.add(unsaved)
        ledger = shown.rows
      } catch (err) {
        // Not saved: keep it for the next try.
        const back = merger(mine)
        back.add(unsaved)
        unsaved = back.rows
        isLedgerDirty = true
        throw err
      }
    }

    /** Reads the limits and the context again: a window that reset, or a context a compaction shrank, shows at once. */
    const refreshUsage = async (): Promise<void> => {
      const t = await $.clock.now()
      const before = await read($, liveAtom)
      const u = await $.session.usage().catch(() => undefined)
      const limits = u?.rateLimits ?? before.rateLimits
      for (const w of before.rateLimits) {
        const resets = w.resetsAt ? Date.parse(w.resetsAt) : NaN
        const now = limits.find(x => x.kind === w.kind)
        const isSameReading = !now || now.resetsAt === w.resetsAt
        if (Number.isFinite(resets) && resets <= t && isSameReading && w.percentUsed > 0) {
          say($, 'limits', `${windowName(w.kind)} has reset: the next request shows the new figure.`)
          // What the closed window came to, percent against the cost seen here: the yardstick for usage elsewhere.
          const seen = ((await read($, allHistoryAtom)) ?? (await read($, historyAtom)))?.windows[w.kind]?.usd ?? 0
          await change<WindowRatio[]>(ratiosKey(), held => withRatio(held, w.kind, t, seen, w.percentUsed)).catch(quiet('limits'))
        }
      }
      await update($, liveAtom, l => {
        const read1 = withUsage(l, u?.context ?? { window: l.contextWindow }, limits, u?.cost?.usd, t, false)
        const host = u?.promptCache
        if (!host) return read1
        const hostCache = {
          isWarm: host.isWarm,
          expiresAt: host.expiresAt,
          ttl: host.ttl,
          causes: host.lastMissCauses?.map(String).slice(0, 4),
          recacheTokens: host.recacheTokens,
          at: t,
        }
        // The app measures what this plugin otherwise infers: where it names the expiry, the clock is the app's.
        if (host.expiresAt === undefined || l.isTurnRunning) return { ...read1, hostCache }
        const ttlMs = host.ttl === '1h' ? HOUR : 5 * 60_000

        return { ...read1, hostCache, lastRefreshAt: host.expiresAt - ttlMs, refreshSource: 'host' as const, ttlMs, ttlLabel: host.ttl, ttlSource: 'reported by the app' }
      })
      const size = u?.context.tokens ?? 0
      if (opt.contextBudgetTokens > 0 && size >= opt.contextBudgetTokens && !isBudgetTold) {
        isBudgetTold = true
        say($, 'context', `Context budget passed: this chat is at ${tok(size)} tokens, over your ${tok(opt.contextBudgetTokens)}. /handoff or /compact brings it down.`, 'warning')
      }
    }

    const noteReturn = async (gapMs: number): Promise<void> => {
      pingsThisIdle = 0
      const known = withGap(gaps, gapMs)
      if (known.length === gaps.length && known.every((g, i) => g === gaps[i])) return
      gaps = known
      await change<number[]>('gaps', held => withGap(asGaps(held), gapMs)).catch(quiet('keep-warm'))
    }

    // Whether a sync is due is looked at after every scan and on every look of the timer: a scan comes
    // only every half hour at the lean pace, and the other devices' news should not wait for it.
    const isSyncDue = (t: number): boolean => {
      if (target.kind === 'off' || !hasScanned || isSyncing) return false
      const jitter = syncFailures > 0 ? 1 + (Number.parseInt(hash(me.id).slice(0, 4), 16) % 100) / 1_000 : 1

      return t - lastSyncAt >= syncWait(opt.syncMode, opt.syncMinutes, hasUnpublished, syncFailures, isSharedKind(me.kind)) * jitter
    }

    let hasStatus = false
    const tick = async (): Promise<void> => {
      const t = await $.clock.now()
      const p0 = isProfiling ? performance.now() : 0
      await update($, nowAtom, () => t)
      // A stop set or lifted in another chat holds here from the next look on.
      // A store that cannot be read changes nothing: a stop that stands keeps standing.
      const shared = (await $.store.get('prefs').catch(() => null)) as { prefs?: Prefs } | null | undefined
      const isStoppedNow = shared?.prefs?.isStopped === true
      if (shared !== null && isStoppedNow !== ((await read($, prefsAtom)).isStopped === true)) await update($, prefsAtom, p => ({ ...p, isStopped: isStoppedNow }))
      await refreshUsage()
      await keepWarm(t)
      await coolingCheck(t)
      if (t - lastScanAt > res().rescanMs) later(runScan)
      else if (isSyncDue(t)) later(sync)
      if (hasScanned && opt.otherProviders !== 'off') later(() => refreshProviders(t))
      await checkOffers(t).catch(quiet('plans'))
      await saveLedger()
      const isStatusShown = (await read($, prefsAtom)).showBand && !isSteppedBack && !(await read($, pilotAtom))
      if (surface === 'terminal' && !isStatusShown && hasStatus) {
        hasStatus = false
        $.ui.status(undefined)
      }
      if (surface === 'terminal' && isStatusShown) {
        hasStatus = true
        const l = await read($, liveAtom)
        const cache = cacheState(l, t)
        const limits = l.rateLimits.map(w => `${windowShort(w.kind)} ${limitPct(w)}`).join(' · ')
        const warm = l.isTurnRunning
          ? 'hot'
          : cache.isWarm
            ? `${cache.isCooling ? 'cooling' : 'hot'} ${shortDur(cache.leftMs)}`
            : cache.hasCache
              ? `cold ${coldDur(-cache.leftMs)}`
              : '–'
        $.ui.status(`ctx ${pct(l.contextPercent)}${limits ? ' · ' + limits : ''} · cache ${warm} · ${usd(l.sessionUsd ?? l.ownUsd)}`)
      }
      if (isProfiling) mark('the timer', p0)
    }

    // After a turn: once things are quiet for a moment, pick up its usage.
    const scheduleScan = () => {
      if (isScanScheduled) return
      isScanScheduled = true
      $.clock.after(isSharedKind(me.kind) ? res().sharedAfterTurnMs : res().afterTurnMs, () => {
        isScanScheduled = false
        if (!isLive()) return
        runScan().catch(quiet('scan'))
      })
    }

    // ---------------------------------------------------------- preflight

    const analyzing = new Set<number>()
    /** One helper call per prompt at a time: a second press while it runs starts no second call. A call that fails says so in the pane. */
    const analyze = async (id: number, text: string): Promise<void> => {
      if (analyzing.has(id)) return
      analyzing.add(id)
      try {
        await analyzeOnce(id, text)
      } catch (err) {
        const error = `the helper model call failed: ${err instanceof Error ? err.message : String(err)}`
        await update($, preflightAtom, p => (p && p.id === id ? { ...p, status: 'error' as const, error } : p))
      } finally {
        analyzing.delete(id)
      }
    }
    const analyzeOnce = async (id: number, text: string): Promise<void> => {
      const l = await read($, liveAtom)
      const cache = cacheState(l, await $.clock.now())
      let recent: SessionMessage[] = []
      try {
        recent = await $.session.messages()
      } catch {
        // a fresh chat
      }
      const r = await $.model.complete({
        model: opt.helperModel,
        system: PREFLIGHT_SYSTEM,
        prompt: preflightPrompt(text, recent, l, cache.hasCache && !cache.isWarm),
        maxTokens: 2_000,
        effort: 'low',
        timeoutMs: 60_000,
      })
      const helperUsd = costOf(r.usage, helperModelId())
      await update($, liveAtom, x => ({
        ...x,
        ownUsd: x.ownUsd + helperUsd,
        overhead: { ...x.overhead, helperCalls: x.overhead.helperCalls + 1, helperUsd: x.overhead.helperUsd + helperUsd },
      }))
      const a = r.isAnswered ? parseAnalysis(r.text) : undefined
      if (!a) {
        const error = r.isAnswered
          ? 'the helper model did not answer in the expected form'
          : `the helper model call ended: ${r.reason}`
        await update($, preflightAtom, p => (p && p.id === id ? { ...p, status: 'error' as const, error, helperUsd } : p))
        return
      }
      const base = {
        context: (l.contextTokens ?? 20_000) + Math.ceil(text.length / 4),
        steps: a.steps ?? 3,
        output: a.outputTokens ?? 1_500,
        isCold: !cache.isWarm,
        model: l.model || CURRENT.opus,
      }
      const cal = calibrate(asCalibration(await $.store.get('preflight-cal')))
      const better = a.improved && a.improved !== text.trim() ? a.improved : undefined
      const isProNow = asEdition((await read($, prefsAtom)).edition) === 'pro'
      await update($, preflightAtom, p =>
        p && p.id === id
          ? {
              ...p,
              status: 'ready' as const,
              ...(cal.confidence !== 'none' ? { cal: { factor: cal.factor, confidence: cal.confidence, n: cal.n } } : {}),
              ...(isProNow && better ? { diff: promptDiff(text.trim(), better) } : {}),
              complexity: a.complexity,
              effort: a.effort,
              effortReason: a.effortReason,
              plan: a.plan,
              improved: a.improved && a.improved !== text.trim() ? a.improved : undefined,
              questions: a.questions,
              savings: a.savings,
              base,
              helperUsd,
            }
          : p,
      )
    }

    const startPreflight = async (text: string, files?: readonly PromptSubmitAttachment[]): Promise<void> => {
      const id = ++preflightSeq
      if (files?.length) attachments.set(id, files)
      if (opt.confirmCalls) {
        // The helper reads the prompt and the end of the conversation, and answers in about a page.
        const askUsd = costOf(
          { input_tokens: Math.ceil(text.length / 4) + 4_000, output_tokens: 1_200, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
          helperModelId(),
        )
        await update($, preflightAtom, () => ({ id, text, status: 'confirm' as const, askUsd, chosenEffort: 'keep' }))
        await $.ui.open({ id: PREFLIGHT, title: 'Preflight' })
        return
      }
      await update($, preflightAtom, () => ({ id, text, status: 'thinking' as const, chosenEffort: 'keep' }))
      await $.ui.open({ id: PREFLIGHT, title: 'Preflight' })
      await analyze(id, text)
    }

    const pick = async (which: 'mine' | 'improved') => {
      const p = await read($, preflightAtom)
      if (!p) return undefined
      await update($, preflightAtom, () => null)
      await $.ui.close({ id: PREFLIGHT })

      return { p, text: which === 'improved' && p.improved ? p.improved : p.text }
    }

    // ---------------------------------------------------------- handoff

    const saveHandoff = async (text: string, t: number): Promise<string | undefined> => {
      const root = await claudeDir()
      const cwd = await $.session.cwd().catch(() => '')
      const slug = basename(cwd).replace(/[^\w.-]+/g, '-').slice(0, 40) || 'chat'
      const d = new Date(t)
      const p2 = (n: number) => String(n).padStart(2, '0')
      const stamp = `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}`
      // A store that is full does not cost a handoff that was paid for: it is still shown, and written to its file.
      if (cwd) await $.store.set(`handoff:${cwd}`, { text, at: t }).catch(quiet('handoff'))
      await $.store.set('handoff:last', { text, at: t, cwd }).catch(quiet('handoff'))
      for (const path of [`${root}/handoffs/${slug}-${stamp}.md`, `${root}/handoff-${slug}.md`]) {
        try {
          await $.fs.write(path, text)
          return path
        } catch {
          // the folder may not exist; try the next place
        }
      }

      return undefined
    }

    /** A handoff that fails on the way says so in the pane, which would otherwise stay on "writing". */
    const startHandoff = async (focus = '', isConfirmed = !opt.confirmCalls): Promise<void> => {
      try {
        await writeHandoff(focus, isConfirmed)
      } catch (err) {
        const error = err instanceof Error ? err.message : String(err)
        await update($, handoffAtom, () => ({ status: 'error' as const, error, at: Date.now(), ...(focus ? { focus } : {}) }))
        throw err
      }
    }
    const writeHandoff = async (focus: string, isConfirmed: boolean): Promise<void> => {
      const t = await $.clock.now()
      if (!isConfirmed) {
        // The fork reads the whole context, at the cache price while it is hot, and writes about a page.
        const l = await read($, liveAtom)
        const { rates } = ratesFor(l.model)
        const ctx = contextCost(l.contextTokens ?? 0, l.model, ttlOf(l))
        const askUsd = (cacheState(l, t).isWarm ? ctx.warm : ctx.cold) + (2_500 * rates.output) / 1e6
        await update($, handoffAtom, () => ({ status: 'confirm' as const, askUsd, focus, at: t }))
        await $.ui.open({ id: HANDOFF, title: 'Handoff' })
        return
      }
      await update($, handoffAtom, () => ({ status: 'writing' as const, at: t, ...(focus ? { focus } : {}) }))
      await $.ui.open({ id: HANDOFF, title: 'Handoff' })
      const prompt = withTemplate(HANDOFF_PROMPT, opt.handoffTemplate) + (focus ? `\n\nFocus especially on: ${focus}` : '')
      forks += 1
      let r
      try {
        r = await $.model.fork({ prompt })
      } finally {
        forks -= 1
      }
      const l = await read($, liveAtom)
      let cost = 'usage' in r ? costOf(r.usage, l.model, ttlOf(l)) : 0
      let text = r.isAnswered ? r.text.trim() : ''
      if (!r.isAnswered && r.reason === 'nothing-to-fork') {
        await update($, handoffAtom, () => ({ status: 'error' as const, error: 'nothing to hand off yet: this chat has no reply', at: t, ...(focus ? { focus } : {}) }))
        return
      }
      if (!text) {
        // Fall back to the cheap model over the visible conversation.
        const rows = await $.session.messages()
        const transcript = rows
          .map(m => `${m.role === 'user' ? 'User' : 'Claude'}: ${m.text}`)
          .join('\n\n')
          .slice(-120_000)
        const c = await $.model.complete({
          model: opt.helperModel,
          system: HANDOFF_PROMPT,
          prompt: `The conversation so far:\n\n${transcript}`,
          maxTokens: 3_000,
          timeoutMs: 120_000,
        })
        cost += costOf(c.usage, helperModelId())
        text = c.isAnswered ? c.text.trim() : ''
        if (!text) {
          // What the two tries cost is counted although nothing came of them.
          await update($, liveAtom, x => ({ ...x, ownUsd: x.ownUsd + cost, overhead: { ...x.overhead, handoffUsd: x.overhead.handoffUsd + cost } }))
          await update($, handoffAtom, () => ({ status: 'error' as const, error: c.isAnswered ? 'empty answer' : c.reason, at: t, ...(focus ? { focus } : {}) }))
          return
        }
      }
      await update($, liveAtom, x => ({
        ...x,
        ownUsd: x.ownUsd + cost,
        overhead: { ...x.overhead, handoffs: x.overhead.handoffs + 1, handoffUsd: x.overhead.handoffUsd + cost },
      }))
      // A credential in the chat does not travel on in the handoff: taken out before it is shown, saved or copied.
      const clean = redactSecrets(text)
      text = clean.text
      const isPro = asEdition((await read($, prefsAtom)).edition) === 'pro'
      const quality = handoffQuality(text)
      const path = await saveHandoff(text, t)
      await update($, handoffAtom, () => ({
        status: 'ready' as const,
        text,
        path,
        usd: cost,
        at: t,
        ...(focus ? { focus } : {}),
        ...(clean.count > 0 ? { redacted: clean.count } : {}),
        ...(isPro ? { quality } : {}),
      }))
      happened.push({ at: t, text: `handoff written (${text.length} characters, ${usd(cost)})` })
      // The list of handoffs holds when, where and how good: the text is in the file, not here.
      const cwd = await $.session.cwd().catch(() => '')
      const parent = await $.session.id().catch(() => '')
      await change<HandoffEntry[]>('handoffs', held =>
        [...asHandoffs(held), { at: t, project: basename(cwd) || 'chat', chars: text.length, score: quality.score, redacted: clean.count, parent, cwd: hash(cwd) }].slice(-30),
      ).catch(quiet('handoff'))
    }

    // ---------------------------------------------------------- the rest

    const setPrefs = async (fn: (p: Prefs) => Prefs, isStopChange = false, forced: (keyof Prefs)[] = []): Promise<Prefs> => {
      const before = await read($, prefsAtom)
      const mine = fn(before)
      // Only what this change touched is written: a switch flipped in another chat since this one last looked
      // (keep-warm, the bar) is not put back by this chat's older copy of it.
      // A key the person set by name (`forced`) is written even where this chat's copy already held that value:
      // the copy can be older than what another chat wrote since.
      const touched = Object.fromEntries(Object.entries(mine).filter(([key, value]) => forced.includes(key as keyof Prefs) || !Object.is(value, (before as Record<string, unknown>)[key])))
      let wanted = mine
      // The emergency stop is every session's: a change made here (keep-warm, the edition) carries no old copy of it
      // along, so it neither lifts a stop set in another chat nor brings back one that was lifted there.
      const held = await change<{ snap?: string; prefs?: Prefs }>('prefs', was => {
        wanted = was?.snap === prefsSnap && was.prefs ? ({ ...mine, ...was.prefs, ...touched } as Prefs) : mine

        return { snap: prefsSnap, prefs: { ...wanted, isStopped: isStopChange ? mine.isStopped : was?.prefs?.isStopped === true } }
      })
      const prefs = held.prefs ?? wanted
      await update($, prefsAtom, () => prefs)

      return prefs
    }

    // ---------------------------------------------------------- editions

    const proCommands: { dispose?: () => Promise<void> }[] = []
    /** Pro's own commands are in the menu only while Pro runs. */
    const placeCommands = async (edition: Edition): Promise<void> => {
      for (const held of proCommands.splice(0)) await held.dispose?.().catch(() => undefined)
      if (edition !== 'pro') return
      for (const command of PRO_COMMANDS) {
        // A name another plugin holds is left to it: the rest of Pro still comes up.
        const held = await $.command.register(command).catch(() => undefined)
        if (held) proCommands.push(held)
      }
    }

    const setEdition = async (edition: Edition): Promise<void> => {
      await setPrefs(p => ({ ...p, edition }), false, ['edition'])
      isProNow = edition === 'pro'
      await placeCommands(edition)
      // A tab only Pro has is not left open in Light.
      if (edition === 'light') await update($, tabAtom, tab => (tab === 'insights' ? 'now' : tab))
    }

    // ---------------------------------------------------------- import from Usage Pilot

    const storeFolder = async () => `${await claudeDir()}/plugins/store`
    const oldStores = async (): Promise<StoreFile[]> => {
      const folder = await storeFolder()

      return pickStores(await $.fs.list(folder).catch(() => []), folder)
    }

    /** The store an import reads: the one numbered in the list, a file named in full, else the installed tool's. */
    const pickStore = async (which: string): Promise<StoreFile | string> => {
      const stores = await oldStores()
      if (/^\d+$/.test(which)) return stores[Number(which) - 1] ?? `There is no store number ${which}: /usage-import list shows them.`
      if (which) {
        const path = cleanPath(which.replace(/^["']|["']$/g, ''), home)
        if (!/^(\/|[A-Za-z]:\/)/.test(path)) return 'Name the file with its full path, or give its number from /usage-import list.'
        const stat = await $.fs.stat(path).catch(() => undefined)
        if (!stat) return `There is no file ${path}.`

        return { name: basename(path), path, size: stat.size, mtimeMs: stat.mtimeMs, isInline: false }
      }

      return stores[0] ?? 'No Usage Pilot data was found on this computer. To import a store copied from another one, name the file: /usage-import <file>.'
    }

    /** Settings of the old tool that differ from this plugin's, read from the app's own settings rows while both are enabled. */
    const settingsToCarry = async (): Promise<{ field: string; value: string | number | boolean }[]> => {
      const rows = await $.config.list().catch(() => [])
      const mine = new Map(rows.filter(r => r.key.startsWith(`${$.plugin.name}.`)).map(r => [r.key.slice($.plugin.name.length + 1), r.value]))
      const theirs: Record<string, unknown> = {}
      for (const r of rows) {
        if (r.key.startsWith(`${OLD_PLUGIN}.`)) theirs[r.key.slice(OLD_PLUGIN.length + 1)] = r.value
      }
      // What starts model calls by itself is asked for anew, not carried over.
      const safe = profileSettings({ ...theirs, keepWarm: undefined, preflight: theirs.preflight === 'off' ? 'off' : undefined, confirmCalls: undefined, edition: undefined })

      return Object.entries(safe)
        .filter(([field, value]) => mine.has(field) && mine.get(field) !== value)
        .map(([field, value]) => ({ field, value }))
    }

    const planFrom = async (which: string): Promise<{ plan: ImportPlan; settings: { field: string; value: string | number | boolean }[] } | string> => {
      const source = await pickStore(which)
      if (typeof source === 'string') return source
      if (source.size > 4 * 1024 * 1024) return `${source.name} is larger than a plugin store can be: it is not read.`
      // A whole look at the disk first: the plan leaves out what this plugin reads itself.
      await runScan()
      if (!lastWalk?.isWhole) return 'Some transcript folders could not be listed just now, so it is not known what is still on disk. Try again in a moment.'
      let stored: unknown
      try {
        stored = JSON.parse(await $.fs.read(source.path))
      } catch {
        return `${source.name} could not be read as a Usage Pilot store (it is no JSON): nothing was imported.`
      }
      const t = await $.clock.now()
      const keys = new Set(await $.store.keys().catch(() => [] as string[]))
      const link = ((await $.store.get(LINK_KEY)) ?? {}) as { folder?: string }
      const plan = planImport(
        stored,
        {
          cache: lastWalk.cache,
          onDisk: lastWalk.onDisk,
          ledger,
          isLedgerMode: Object.keys(lastWalk.cache.files).length === 0,
          keys,
          hasLink: Boolean(link.folder || opt.syncFolder || opt.syncToken),
        },
        source,
        t,
      )
      if ('error' in plan) return `Nothing was imported: ${plan.error}.`

      return { plan, settings: source.isInline || which ? [] : await settingsToCarry() }
    }

    const undoImport = async (): Promise<string> => {
      const layer = asLayer(await $.store.get(LEGACY_KEY))
      if (!layer) return 'Nothing was imported, so there is nothing to undo.'
      // The transcripts the import marked as partly counted are read whole again.
      const marks = new Set(layer.marks)
      if (marks.size > 0) {
        // Only transcripts that are there to be read again are let go.
        if (!lastWalk) await runScan()
        const walk = lastWalk
        if (!walk) return 'The transcripts could not be read just now, so nothing was undone. Try again in a moment.'
        await change<unknown>(SCAN_KEY, held => {
          const cache = asCache(held)
          const gone: Record<string, number> = {}
          for (const [key, at] of Object.entries(cache.gone ?? {})) {
            if (!marks.has(key)) gone[key] = at
          }

          // Marks this plugin had set itself stand again, and what was read from a mark on is read anew.
          for (const key of marks) if (layer.was?.[key] !== undefined) gone[key] = layer.was[key]
          const files = Object.fromEntries(Object.entries(cache.files).filter(([path]) => !marks.has(hash(path)) || !walk.onDisk.has(path)))

          return { ...cache, files, gone }
        })
      }
      await $.store.delete(LEGACY_KEY)
      previewed = ''
      await runScan()

      return `Took the imported usage back out: ${layer.req} request${layer.req === 1 ? '' : 's'}, ${usd(layer.micros / 1e6)}. The device name, display choices and handoffs that came with it stay.`
    }

    const applyImport = async (plan: ImportPlan, settings: { field: string; value: string | number | boolean }[]): Promise<string> => {
      const t = await $.clock.now()
      // A copy of this plugin's own data first, read back to see that it is whole.
      const backup = `${await claudeDir()}/usage-pro/backups/before-import-${dayKey(t)}-${hash(String(t))}.json`
      const before = {
        kind: 'usage-pro-backup',
        at: t,
        'scan-v1': await $.store.get(SCAN_KEY),
        'ledger-v1': await $.store.get(LEDGER_KEY),
        prefs: await $.store.get('prefs'),
        device: await $.store.get('device'),
      }
      try {
        await $.fs.write(backup, JSON.stringify(before))
        const back = JSON.parse(await $.fs.read(backup)) as { kind?: string }
        if (back.kind !== 'usage-pro-backup') throw new Error('the backup did not read back')
      } catch (err) {
        return `Nothing was imported: the backup could not be written (${err instanceof Error ? err.message : String(err)}).`
      }
      // The layer goes in only while there is none: two sessions importing at once import once.
      const standing = await versioned<unknown>(LEGACY_KEY)
      if (asLayer(standing.value) || !(await setIfVersion(LEGACY_KEY, plan.layer, standing.version))) {
        return 'Another session imported at the same moment: nothing more was done here.'
      }
      if (Object.keys(plan.gone).length > 0) {
        const reread = new Set(plan.reread)
        await change<unknown>(SCAN_KEY, held => {
          const cache = asCache(held)
          const files = Object.fromEntries(Object.entries(cache.files).filter(([path]) => !reread.has(path)))

          return { ...cache, files, gone: { ...(cache.gone ?? {}), ...plan.gone } }
        })
      }
      const done: string[] = []
      if (plan.device) {
        const mine = ((await $.store.get('device')) ?? {}) as { id?: string }
        if (mine.id !== plan.device.id && !isSharedKind(me.kind)) {
          // The device this plugin published as so far would stay beside the old one, counted twice.
          const published = docs.find(d => d.id === me.id && !d.gone)
          if (published && target.kind !== 'off') await push($, target, gist, tombstone(published, t), { seal }).catch(quiet('sync'))
          await $.store.set('device', { ...mine, ...plan.device })
          done.push('the device identity (from the next session on)')
        }
      }
      if (Object.keys(plan.prefs).length > 0) {
        await setPrefs(p => ({ ...p, ...plan.prefs }))
        done.push('display choices')
      }
      let handoffs = 0
      for (const [key, value] of Object.entries(plan.handoffs)) {
        if ((await $.store.get(key)) !== undefined) continue
        await $.store.set(key, value)
        handoffs += key === 'handoff:last' ? 0 : 1
      }
      if (handoffs > 0) done.push(`${handoffs} handoff${handoffs === 1 ? '' : 's'}`)
      if (plan.folder) {
        await $.store.set(LINK_KEY, { folder: plan.folder })
        await placeTarget()
        done.push('the sync folder')
      }
      if (plan.ttl.share !== undefined && (await $.store.get('ttlShare')) === undefined) await $.store.set('ttlShare', plan.ttl.share)
      if (plan.ttl.recent && (await $.store.get('ttlRecent')) === undefined) await $.store.set('ttlRecent', plan.ttl.recent)
      await runScan()
      // Settings last: changing one makes the app load this plugin anew.
      const set: string[] = []
      for (const { field, value } of settings) {
        const r = await $.config.set({ key: `${$.plugin.name}.${field}`, value }).catch(() => ({ deny: 'failed' }))
        if (!('deny' in r && r.deny)) set.push(field)
      }
      if (set.length) done.push(`${set.length} setting${set.length === 1 ? '' : 's'} (${set.join(', ')})`)
      previewed = ''
      const usage =
        plan.layer.req > 0
          ? `${plan.layer.req} request${plan.layer.req === 1 ? '' : 's'}, ${usd(plan.layer.micros / 1e6)} at API prices`
          : 'no usage beyond what is read here anyway'

      return (
        `Imported from Usage Pilot: ${usage}${done.length ? `; also ${done.join(', ')}` : ''}. ` +
        `A backup of what was here before is at ${backup}. /usage-import undo takes the usage back out.` +
        (plan.notes.length ? `\n\nLeft behind:\n${plan.notes.map(n => `- ${n}`).join('\n')}` : '')
      )
    }

    const importFrom = async (verb: string, which: string): Promise<string> => {
      if (verb === 'list') {
        const stores = await oldStores()
        if (stores.length === 0) return 'No Usage Pilot data was found on this computer.'

        return ['Usage Pilot stores on this computer:', ...stores.map((f, i) => `${i + 1}. ${f.name}${f.isInline ? ' (a development copy)' : ''}, ${Math.round(f.size / 1024)} KB, last written ${dayKey(f.mtimeMs)}`)].join('\n')
      }
      if (verb === 'undo') return undoImport()
      const layer = asLayer(await $.store.get(LEGACY_KEY))
      // One import per computer: every old store there read the same transcripts, so a second would count them again.
      if (layer) return `${layerLine(layer)} Importing again would count that usage twice: /usage-import undo takes it out first.`
      const planned = await planFrom(which)
      if (typeof planned === 'string') return planned
      const { plan, settings } = planned
      const text = importPreview(plan, settings.map(x => `${x.field} = ${x.value}`))
      if (verb !== 'apply') {
        previewed = plan.layer.fingerprint

        return text
      }
      if (isEmptyPlan(plan) && settings.length === 0) return text
      // What is imported is what was shown: a store that changed since is shown again first.
      if (previewed !== plan.layer.fingerprint) {
        previewed = plan.layer.fingerprint

        return `${text}\n\nThis is what would be imported now. Run /usage-import apply${which ? ` ${which}` : ''} once more to import it.`
      }

      return applyImport(plan, settings)
    }

    // ---------------------------------------------------------- Pro: profiles and diagnostics

    const ownSettings = async (): Promise<Record<string, unknown>> => {
      const rows = await $.config.list().catch(() => [])
      const prefix = `${$.plugin.name}.`

      return Object.fromEntries(rows.filter(r => r.key.startsWith(prefix)).map(r => [r.key.slice(prefix.length), r.value]))
    }

    const profile = async (args: string): Promise<string> => {
      const [verb = '', ...rest] = args.trim().split(/\s+/)
      const t = await $.clock.now()
      if (verb === 'export') {
        const doc: Profile = { kind: 'usage-pro-profile', v: 1, at: t, settings: profileSettings({ ...opt, ...(await ownSettings()) }) }
        const path = `${await claudeDir()}/usage-pro/profile-${dayKey(t)}.json`
        await $.fs.write(path, JSON.stringify(doc, null, 2))

        return `Exported ${Object.keys(doc.settings).length} settings to ${path}. The token, the sync folder and this device's name are not in it.`
      }
      if (verb === 'import') {
        const isApply = rest[rest.length - 1] === 'apply'
        const named = (isApply ? rest.slice(0, -1) : rest).join(' ').replace(/^["']|["']$/g, '')
        const path = cleanPath(named, home)
        if (!/^(\/|[A-Za-z]:\/)/.test(path)) return 'Name the profile file with its full path: /usage-profile import <file>.'
        const doc = readProfile(await $.fs.read(path).catch(() => ''))
        if (!doc) return `${basename(path)} is not a settings profile of this plugin.`
        const diff = profileDiff(doc, { ...opt, ...(await ownSettings()) })
        if (diff.changes.length === 0) return 'That profile matches the settings here: nothing to change.'
        const warn = diff.calls.length ? `\nThis turns on what calls a model by itself: ${diff.calls.join(', ')}.` : ''
        if (!isApply) {
          return `That profile would change:\n${diff.changes.map(c => `- ${c}`).join('\n')}${warn}\n\n/usage-profile import ${named} apply sets them.`
        }
        const set: string[] = []
        for (const [field, value] of Object.entries(doc.settings)) {
          const r = await $.config.set({ key: `${$.plugin.name}.${field}`, value }).catch(() => ({ deny: 'failed' }))
          if (!('deny' in r && r.deny)) set.push(field)
        }

        return set.length ? `Set ${set.length} setting${set.length === 1 ? '' : 's'} from the profile: ${set.join(', ')}.` : 'The settings could not be changed from here: set them in the plugin settings.'
      }

      // Named profiles: the same settings a file would hold, kept here under a name of yours.
      const held = ((await $.store.get('profiles')) ?? {}) as Record<string, Profile['settings']>
      const named = plainName(rest[0] ?? '').toLowerCase().slice(0, 30)
      if (verb === 'save' && named) {
        if (Object.keys(held).length >= 12 && !Object.hasOwn(held, named)) return 'Twelve named profiles are kept at most: delete one first.'
        await $.store.set('profiles', { ...held, [named]: profileSettings({ ...opt, ...(await ownSettings()) }) })

        return `Saved the settings as they are now as "${named}". No secret, no folder and no device name is in it. /usage-profile use ${named} shows what applying it would change.`
      }
      if (verb === 'list') {
        const names = Object.keys(held)

        return names.length > 0 ? `Named profiles: ${names.join(', ')}. /usage-profile use <name> shows what one would change.` : 'No named profile is saved. /usage-profile save <name> keeps the settings as they are now.'
      }
      if (verb === 'delete' && Object.hasOwn(held, named)) {
        const { [named]: _gone, ...kept } = held
        await $.store.set('profiles', kept)

        return `Deleted the profile "${named}".`
      }
      if (verb === 'use' && Object.hasOwn(held, named)) {
        const doc: Profile = { kind: 'usage-pro-profile', v: 1, at: t, settings: held[named] ?? {} }
        const diff = profileDiff(doc, { ...opt, ...(await ownSettings()) })
        if (diff.changes.length === 0) return `"${named}" matches the settings here: nothing to change.`
        const warn = diff.calls.length ? `\nThis turns on what calls a model by itself: ${diff.calls.join(', ')}.` : ''
        if (rest[1] !== 'apply') return `"${named}" would change:\n${diff.changes.map(c => `- ${c}`).join('\n')}${warn}\n\n/usage-profile use ${named} apply sets them.`
        const set: string[] = []
        for (const [field, value] of Object.entries(doc.settings)) {
          const r = await $.config.set({ key: `${$.plugin.name}.${field}`, value }).catch(() => ({ deny: 'failed' }))
          if (!('deny' in r && r.deny)) set.push(field)
        }

        return set.length ? `Set ${set.length} setting${set.length === 1 ? '' : 's'} from "${named}".` : 'The settings could not be changed from here: set them in the plugin settings.'
      }
      if (verb === 'reset') {
        const now = { ...(await ownSettings()) }
        // Only what a profile may carry is reset: secrets, folders and this device's name stay.
        const plan = resetPlan(manifest.filter(d => d.key in PROFILE_FIELDS), now, ['deviceName', 'syncFolder'])
        if (rest[0] !== 'apply' || plan.changes.length === 0) return `${plan.lines.map(line => `- ${line}`).join('\n')}${plan.changes.length > 0 ? '\n\n/usage-profile reset apply does it.' : ''}`
        const doc: Profile = { kind: 'usage-pro-profile', v: 1, at: t, settings: profileSettings({ ...opt, ...now }) }
        const path = `${await claudeDir()}/usage-pro/profile-before-reset-${dayKey(t)}.json`
        await $.fs.write(path, JSON.stringify(doc, null, 2))
        const set: string[] = []
        for (const [field, value] of plan.changes) {
          const r = await $.config.set({ key: `${$.plugin.name}.${field}`, value: value as string | number | boolean }).catch(() => ({ deny: 'failed' }))
          if (!('deny' in r && r.deny)) set.push(field)
        }

        return set.length ? `Reset ${set.length} setting${set.length === 1 ? '' : 's'} to the default. The ones from before are in ${path}: /usage-profile import ${path} apply brings them back.` : 'The settings could not be changed from here: reset them in the plugin settings.'
      }

      return 'Usage: /usage-profile export | import <file> [apply] | save <name> | list | use <name> [apply] | delete <name> | reset [apply].'
    }

    const diagnostics = async (args: string): Promise<string> => {
      const t = await $.clock.now()
      if (/^log(\s+clear)?$/i.test(args.trim())) {
        if (/clear$/i.test(args.trim())) {
          await $.store.delete('log')

          return 'The log is empty.'
        }

        return logLines(asLog(await $.store.get('log')))
          .map(line => `- ${line}`)
          .join('\n')
      }
      if (args.trim().toLowerCase() === 'save') {
        const shown = await read($, reportAtom)
        if (!shown || t - shown.at > HOUR) return 'Nothing to save yet: /usage-diagnostics shows the report first, then /usage-diagnostics save writes exactly that.'
        const path = `${await claudeDir()}/usage-pro/diagnostics-${dayKey(t)}.md`
        await $.fs.write(path, shown.text)

        return `Saved the report as shown to ${path}.`
      }
      const keys = await $.store.keys().catch(() => [] as string[])
      const sizes: [string, number][] = []
      for (const key of keys) sizes.push([key, JSON.stringify((await $.store.get(key)) ?? null).length])
      const cache = asCache(await $.store.get(SCAN_KEY))
      const layer = asLayer(await $.store.get(LEGACY_KEY))
      const dev = await read($, devicesAtom)
      const hist = await read($, historyAtom)
      const prefs = await read($, prefsAtom)
      const paths = Object.keys(cache.files)
      const text = diagnosticsReport(
        {
          version,
          edition: prefs.edition,
          surface: surface ?? 'none',
          os: me.os,
          kind: me.kind,
          settings: { ...profileSettings({ ...opt }), syncFolder: opt.syncFolder ? 'set' : 'unset', syncToken: opt.syncToken ? 'set' : 'unset' },
          store: sizes,
          scan: {
            files: paths.filter(x => !x.startsWith('@archive:')).length,
            archives: paths.filter(x => x.startsWith('@archive:')).length,
            rows: Object.values(cache.files).reduce((n, agg) => n + agg.rows.length, 0),
            partly: Object.keys(cache.gone ?? {}).length,
            source: hist?.source ?? 'not scanned',
            scannedAt: hist?.scannedAt ?? 0,
          },
          ...(layer ? { imported: { req: layer.req, at: layer.at, folders: Object.keys(layer.archives).length } } : {}),
          sync: { target: target.kind, status: dev?.status ?? 'off', ...(syncError ? { error: redact(syncError, home) } : {}), devices: dev?.rows.length ?? 1 },
          live: await read($, liveAtom),
          isStopped: prefs.isStopped,
          now: t,
        },
        home,
      )
      await update($, reportAtom, () => ({ kind: 'diagnostics', title: 'Usage diagnostics', text, at: t }))

      return `${text}\n\nThis is all the report holds. /usage-diagnostics save writes exactly this to a file; nothing is sent anywhere.`
    }

    /** Devices, accounts, what is kept and backups: the Pro reports that need what only this session holds. */
    const fleet = async (name: string, words: string): Promise<string> => {
      const t = await $.clock.now()
      const list = (lines: readonly string[]) => lines.map(line => `- ${line}`).join('\n')
      const sumOf = async (text: string): Promise<string> => {
        try {
          return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(text))))
        } catch {
          return hex(sha256(utf8(text)))
        }
      }
      if (name === 'sync') {
        if (/^passphrase$/i.test(words)) {
          const made = passphraseFrom(n => crypto.getRandomValues(new Uint8Array(n)))
          const r = await $.ui.copy({ text: made }).catch(() => ({ isCopied: false as const }))
          seenCaps.copy = r.isCopied

          // It goes to the clipboard and nowhere else: a passphrase in the chat would be in its transcript.
          return r.isCopied
            ? `A passphrase of seven words (about ${passphraseBits(7)} bits) is on your clipboard. Paste it into the setting "Sync passphrase" on every device, and into your password manager. It is not shown here and this plugin keeps no copy.`
            : 'The passphrase could not be put on the clipboard here, and it is not shown in the chat, where it would stay in the transcript. Make one of six or more random words in your password manager and put it into the setting "Sync passphrase" on every device.'
        }
        if (/^settings(\s+apply)?$/i.test(words)) {
          const offer = settingsOffer(claudeDocs(), me.id, { ...opt, ...(await ownSettings()) })
          if (!offer) return 'No other device shares its settings. A device shares them once "settings" is in its setting "Sync: what to share".'
          if (offer.changes.length === 0) return `The settings ${offer.from} shares match the ones here.`
          const calls = profileDiff({ kind: 'usage-pro-profile', v: 1, at: offer.at, settings: Object.fromEntries(offer.changes) }, { ...opt, ...(await ownSettings()) }).calls
          const warn = calls.length ? `\nThis turns on what calls a model by itself: ${calls.join(', ')}.` : ''
          if (!/apply$/i.test(words)) {
            return `${offer.from} shares settings last changed ${dayKey(offer.at)}. Taking them would change here:\n${list(offer.changes.map(([key, value]) => `${key}: ${String(value)}`))}${warn}\n\n/usage-pro sync settings apply sets them. Nothing is applied by itself.`
          }
          const set: string[] = []
          for (const [field, value] of offer.changes) {
            const r = await $.config.set({ key: `${$.plugin.name}.${field}`, value }).catch(() => ({ deny: 'failed' }))
            if (!('deny' in r && r.deny)) set.push(field)
          }

          return set.length ? `Set ${set.length} setting${set.length === 1 ? '' : 's'} from ${offer.from}: ${set.join(', ')}.` : 'The settings could not be changed from here: set them in the plugin settings.'
        }
        const wait = syncWait(opt.syncMode, opt.syncMinutes, false, syncFailures, isSharedKind(me.kind))

        return list(
          syncLines({
            now: t,
            target: target.kind,
            where,
            mode: opt.syncMode,
            syncedAt,
            error: syncError,
            failures: syncFailures,
            nextInMs: lastSyncAt ? lastSyncAt + wait - t : wait,
            myId: me.id,
            myApp: version,
            hasPassphrase: opt.syncPassphrase !== '',
            isStrong: isStrong(opt.syncPassphrase),
            categories: [...opt.syncCategories.on],
            docs,
            report: syncReport,
            unread: syncUnread,
          }),
        )
      }
      if (name === 'providers') {
        const [source = ''] = words.toLowerCase().split(/\s+/)
        const disk = providerDisk
        const chatGptHelp = '/usage-pro providers export <folder or JSON file of a ChatGPT, claude.ai or Gemini (Google Takeout) data export>'
        // One reader for every chat export: the kind is told from the content, so each of these names leads to it.
        if (['export', 'chatgpt', 'claude', 'claudeai', 'takeout'].includes(source)) {
          const path = cleanPath(words.slice(source.length).trim().replace(/^(["'])(.*)\1$/, '$2'), home)
          if (!/^(\/|[A-Za-z]:\/)/.test(path)) return `Use ${chatGptHelp} with an absolute path.`
          const stat = await $.fs.stat(path).catch(() => undefined)
          return stat ? list(await exportReport(disk, path, stat, t)) : 'The selected export could not be opened: check the path, and put it in quotes if it has spaces.'
        }
        if (source && source !== 'codex' && source !== 'gemini' && source !== 'sync') {
          return `Use /usage-pro providers [codex|gemini|sync] or ${chatGptHelp}.`
        }
        const external = docs.filter(d => !d.gone && !isClaudeDoc(d))
        const lines: string[] = []
        const priceOf = (model: string, at: number) => {
          const r = ratesFor(model, at)

          return r.isCustom ? r.rates : undefined
        }
        const local: LocalProvider[] = ['codex', 'gemini']
        for (const provider of local) {
          if (source && provider !== source) continue
          const root = await providerRoot(provider)
          const others = sharedProviders(provider)
          const plan = opt.plans.plans.find(p => p.provider === (provider === 'codex' ? 'chatgpt' : 'gemini'))
          if (!isProviderOn(provider)) {
            // Only whether the folder is there is looked at: no log is opened while reading is off.
            const isThere = root ? await $.fs.exists(provider === 'codex' ? `${root}/sessions` : `${root}/tmp`).catch(() => false) : false
            lines.push(`${providerName(provider)} log reading is off. Set "Other providers" to ${provider} or all to enable it.${isThere ? ` ${providerName(provider)} keeps logs on this computer, so there is usage to show.` : ''}`)
            // What the other devices read and shared is shown all the same.
            if (others.usage.length > 0) lines.push(...providerLines(provider, withShared({ v: 1, files: {} }, others.usage), t, priceOf, '', others.names, false))
            if (plan && others.usage.length > 0) lines.push(`Plan: ${planLine(plan, t)}`)
            continue
          }
          if (!root) {
            lines.push(`${providerName(provider)}: the local home directory is unavailable.`)
            continue
          }
          const { cache, note } = await scanProvider(provider, t)
          lines.push(...providerLines(provider, withShared(cache, others.usage), t, priceOf, note, others.names))
          if (plan) lines.push(`Plan: ${planLine(plan, t)}`)
        }
        if (!source || source === 'sync') {
          if (source && !external.length) lines.push('No device files for other providers are available in the sync place.')
          for (const d of external) {
            const rows = devicesOf([d], { ...me, id: '' }, '', { models: [], rows: [] }, t)
            const sum = summarizeDevices(rows, '', t, []).all
            const describe = (b: typeof sum.today) => `${b.req} requests, ${tok(b.input + b.output + b.cacheRead + b.write5m + b.write1h)} tokens, ${usd(b.usd)} reported`
            lines.push(`**${d.extra?.provider ?? 'other'}** on ${d.name} (sync file published ${dur(Math.max(0, t - d.at))} ago)`, `Today: ${describe(sum.today)}`, `7 days: ${describe(sum.week)}`, `30 days: ${describe(sum.month)}`)
          }
        }
        if (!source) lines.push(`For chats outside a terminal, use ${chatGptHelp}. Other tools can publish a provider-tagged device file using the format in the README.`)

        return list(lines)
      }
      if (name === 'note' || name === 'notes') {
        const cwd = await $.session.cwd().catch(() => '')
        const key = `notes:${hash(cleanPath(cwd, '').toLowerCase())}`
        const project = basename(cleanPath(cwd, '')) || 'this folder'
        const [verb0 = '', ...rest] = words.split(/\s+/)
        const verb = verb0.toLowerCase()
        const held = asNotes(await $.store.get(key))
        if (verb === 'add' && rest.length > 0) {
          const src = rest.find(w => w.startsWith('src='))?.slice(4)
          // A note is the person's own text, kept because they asked; a credential in it is taken out first.
          const clean = redactSecrets(rest.filter(w => !w.startsWith('src=')).join(' '))
          // Cut after the credentials are out: a key cut in half is no longer recognised as one.
          const added: Note = { at: t, text: clean.text.slice(0, 500), ...(src ? { src: plainName(src).slice(0, 60) } : {}) }
          await change<Note[]>(key, was => [...asNotes(was), added].slice(-40))

          return `Kept for ${project}.${clean.count > 0 ? ` ${clean.count} likely credential${clean.count === 1 ? ' was' : 's were'} taken out of it.` : ''}`
        }
        if (verb === 'delete' && held[Number(rest[0]) - 1]) {
          const gone = held[Number(rest[0]) - 1]
          await change<Note[]>(key, was => asNotes(was).filter(n => !(n.at === gone?.at && n.text === gone.text)))

          return `Deleted note ${rest[0] ?? ''}.`
        }
        if (verb === 'clear') {
          await $.store.delete(key)

          return `The notes for ${project} are deleted.`
        }
        if (verb === 'use' && held.length > 0) {
          await $.prompt.fill({ text: `What is known about this project:\n${held.map(n => `- ${n.text}`).join('\n')}\n\n`, mode: 'replace' })

          return `Put ${held.length} note${held.length === 1 ? '' : 's'} into the prompt. Nothing is sent until you send it.`
        }

        return list(noteLines(held, project, t))
      }
      if (name === 'queue') {
        const [verb0 = '', ...rest] = words.split(/\s+/)
        const verb = verb0.toLowerCase()
        const held = asTasks(await $.store.get('queue'))
        if (verb === 'add' && rest.length > 0) {
          if (held.length >= 30) return 'The list holds thirty tasks at most: work one off or drop one first.'
          const marks = /^!+/.exec(rest[0] ?? '')?.[0].length ?? 0
          const clean = redactSecrets(rest.join(' ').replace(/^!+\s*/, ''))
          const added: Task = { at: t, text: clean.text.slice(0, 1_000), priority: Math.min(3, marks) }
          await change<Task[]>('queue', was => [...asTasks(was), added])

          return `Added. ${held.length + 1} on the list.`
        }
        const inOrder = ordered(held)
        if (verb === 'next' && inOrder[0]) {
          await $.prompt.fill({ text: inOrder[0].text, mode: 'replace' })
          const first = inOrder[0]
          await change<Task[]>('queue', was => asTasks(was).filter(x => !(x.at === first?.at && x.text === first.text)))

          return `Put the first task into the prompt and took it off the list. ${held.length - 1} left. Nothing is sent until you send it.`
        }
        if (verb === 'done' && inOrder[Number(rest[0]) - 1]) {
          const dropped = inOrder[Number(rest[0]) - 1]
          await change<Task[]>('queue', was => asTasks(was).filter(x => !(x.at === dropped?.at && x.text === dropped.text)))

          return `Dropped task ${rest[0] ?? ''}.`
        }
        if (verb === 'clear') {
          await $.store.delete('queue')

          return 'The task list is empty.'
        }

        return list(queueLines(held))
      }
      if (name === 'forecast') {
        const cwd = await $.session.cwd().catch(() => '')
        const project = words.trim() || basename(cleanPath(cwd, '')) || ''
        if (!project) return 'Name the project: /usage-pro forecast <project>.'
        // This project alone, by its whole name: "app" is not also "webapp", and a name with a space in it is one name.
        const filter = { ...parseFilter('range=31d', t), projectExact: project.toLowerCase() }
        const sum = sumRange(withLegacy(asCache(await $.store.get(SCAN_KEY)), asLayer(await $.store.get(LEGACY_KEY))?.archives), filter, folder => basename(cleanPath(folder, '')) || 'unknown')

        return list(forecastLines(sum.days, project, t, Object.hasOwn(opt.projectBudgets, project.toLowerCase()) ? opt.projectBudgets[project.toLowerCase()] ?? 0 : 0))
      }
      if (name === 'learning') {
        const keys: Record<string, string[]> = { breaks: ['gaps'], limits: [ratiosKey(), 'ratios'], routing: ['decisions'], preflight: ['preflight-cal'], prompts: ['tasks-seen'] }
        const [verb = '', what = ''] = words.toLowerCase().split(/\s+/)
        if (verb === 'reset' && (what === 'all' || Object.hasOwn(keys, what))) {
          for (const key of what === 'all' ? Object.values(keys).flat() : (keys[what] ?? [])) await $.store.delete(key).catch(quiet('store'))
          if (what === 'all' || what === 'breaks') gaps = []
          // What other devices share of it is not taken back in: only what they learn from now on.
          if (what === 'all' || what === 'preflight') await $.store.set('preflight-cal-from', t).catch(quiet('store'))

          return `Dropped what was learned about ${what === 'all' ? 'everything' : what}. Your usage history and your settings are as they were.`
        }
        const count = async (key: string) => {
          const held = await $.store.get(key)

          return Array.isArray(held) ? held.length : 0
        }

        return list(
          learningLines([
            { name: 'Your breaks', key: 'breaks', count: await count('gaps'), what: 'break lengths, for when keep-warm is worth it' },
            { name: 'Limit windows', key: 'limits', count: await count(ratiosKey()), what: 'closed windows, for usage this plugin did not see' },
            { name: 'Routing', key: 'routing', count: await count('decisions'), what: 'decisions with their outcome and your ratings' },
            { name: 'Preflight', key: 'preflight', count: await count('preflight-cal'), what: 'estimates with what the turn then cost' },
            { name: 'Prompts seen', key: 'prompts', count: await count('tasks-seen'), what: 'fingerprints, for spotting the same task again (no text)' },
          ]),
        )
      }
      if (name === 'timing') {
        const verb = words.toLowerCase()
        if (verb === 'on' || verb === 'off') {
          isProfiling = verb === 'on'
          if (isProfiling) timings.clear()

          return isProfiling ? 'Timing its own work from now, in this chat: /usage-pro timing shows it, /usage-pro timing off stops it.' : 'Timing stopped.'
        }
        if (timings.size === 0) return isProfiling ? 'Timing is on; nothing has run yet.' : 'This plugin is not timing its own work. /usage-pro timing on starts it for this chat: a few clock reads per event, nothing kept afterwards.'

        return list([
          ...[...timings].sort((a, b) => b[1].ms - a[1].ms).map(([area, x]) => `${area}: ${x.n} time${x.n === 1 ? '' : 's'}, ${x.ms.toFixed(0)} ms in all, ${(x.ms / x.n).toFixed(1)} ms each, ${x.max.toFixed(0)} ms at most`),
          `Timing is ${isProfiling ? 'on' : 'off'}. Time inside this plugin only: the wait for the model or a tool is not in it.`,
        ])
      }
      if (name === 'devices') {
        const d = await read($, devicesAtom)

        return list(groupLines(d?.rows ?? [], opt.deviceGroups, t, opt.deviceExpiryDays))
      }
      if (name === 'accounts' || name === 'account') {
        const [verb0 = '', ...rest] = words.split(/\s+/)
        const verb = verb0.toLowerCase()
        if (name === 'account' && acctKey && (verb === 'name' || verb === 'plan') && rest.length > 0) {
          const plan = Number(rest[0]?.replace(/^\$/, ''))
          if (verb === 'plan' && !(Number.isFinite(plan) && plan >= 0)) return 'Give the plan\'s monthly price as a number: /usage-pro account plan 100.'
          await change<Accounts>('accounts', held => {
            const all = addUsage(held, acctKey, t, 0, 0)
            const a = all[acctKey]
            if (!a) return all
            if (verb === 'name') a.label = plainName(rest.join(' ')).slice(0, 40) || undefined
            else if (plan > 0) a.plan = plan
            else delete a.plan

            return all
          })
        } else if (name === 'account' && verb && !acctKey) {
          return 'The app names no account for this chat, so there is none to name or price.'
        }

        return list(accountLines(asAccounts(await $.store.get('accounts')), acctKey, t, claudeDocs(), acctKind))
      }
      if (name === 'storage') {
        const keys = await $.store.keys().catch(() => [] as string[])
        const sizes: [string, number][] = []
        for (const key of keys) sizes.push([key, JSON.stringify((await $.store.get(key)) ?? null).length])

        return list(storageLines(sizes, 4 * 1024 * 1024))
      }
      if (name === 'backup') {
        const flags = words.toLowerCase().split(/\s+/)
        const withTexts = flags.includes('texts')
        const isEncrypted = flags.includes('encrypt')
        const keys = await $.store.keys().catch(() => [] as string[])
        const entries: [string, unknown][] = []
        for (const key of keys) entries.push([key, await $.store.get(key)])
        const picked = pickBackup(entries, withTexts)
        const body = backupBody(picked)
        const what = `${Object.keys(picked).length} entries, ${tok(body.length)} characters: your usage history, the usage of chats whose transcripts are gone, what was learned, accounts${withTexts ? ', and the handoffs and templates you wrote' : ''}`
        if (!flags.includes('save')) {
          return `A backup would hold ${what}.\nNot in it: settings, the sync link and passphrase, this device's identity${withTexts ? '' : ', and what you wrote (handoffs, templates): add "texts" to include those'}.\n\n/usage-pro backup save${withTexts ? ' texts' : ''} writes it to your Claude folder${opt.syncPassphrase ? '; add "encrypt" to encrypt it with your sync passphrase' : ''}. Nothing is sent anywhere.`
        }
        if (isEncrypted && !opt.syncPassphrase) return 'Encrypting a backup needs the setting "Sync passphrase": it is the key.'
        const doc: Backup = { kind: 'usage-pro-backup', v: 1, at: t, app: version, withTexts, sum: await sumOf(body), keys: JSON.parse(body) as Record<string, unknown> }
        const plain = JSON.stringify(doc)
        const path = `${await claudeDir()}/usage-pro/backups/backup-${dayKey(t)}-${doc.sum.slice(0, 6)}.${isEncrypted ? 'enc.json' : 'json'}`
        await $.fs.write(path, isEncrypted ? await sealAs(plain, 'backup', 'backup') : plain)

        return `Wrote a backup of ${what} to ${path}${isEncrypted ? ', encrypted with your sync passphrase: without it the file cannot be read' : ''}. /usage-pro restore <that file> shows what it would bring back.`
      }
      if (name === 'restore') {
        const isApply = /\sapply$/i.test(words)
        const named = (isApply ? words.replace(/\sapply$/i, '') : words).trim().replace(/^["']|["']$/g, '')
        const path = cleanPath(named, home)
        if (!/^(\/|[A-Za-z]:\/)/.test(path)) return 'Name the backup file with its full path: /usage-pro restore <file>.'
        let text = await $.fs.read(path).catch(() => '')
        if (!text) return `${basename(path)} could not be read.`
        // A backup from outside is read as data: opened with the passphrase where it is encrypted, and checked before anything is taken from it.
        const env = asEnvelope(text)
        if (env) {
          const key = await ring.for(env.salt, env.iter)
          const opened = key ? openText(env, 'backup', key) : undefined
          if (opened === undefined) return opt.syncPassphrase ? 'That backup does not open with the passphrase set here.' : 'That backup is encrypted: set the passphrase it was written with in "Sync passphrase" first.'
          text = opened
        }
        const got = readBackup(text)
        if (!got.backup) return `Nothing restored: ${got.error ?? 'not a backup'}.`
        const current = new Map<string, unknown>()
        for (const key of Object.keys(got.backup.keys)) current.set(key, await $.store.get(key))
        const plan = restorePlan(got.backup, current, await sumOf(backupBody(got.backup.keys)))
        if (!isApply || plan.write.length === 0) return `${list(plan.lines)}${plan.write.length > 0 ? `\n\n/usage-pro restore ${named} apply does it.` : ''}`
        const before: Record<string, unknown> = {}
        for (const key of plan.write) before[key] = current.get(key) ?? null
        const body = backupBody(before)
        const undo: Backup = { kind: 'usage-pro-backup', v: 1, at: t, app: version, withTexts: true, sum: await sumOf(body), keys: JSON.parse(body) as Record<string, unknown> }
        const undoPath = `${await claudeDir()}/usage-pro/backups/before-restore-${dayKey(t)}-${undo.sum.slice(0, 6)}.json`
        await $.fs.write(undoPath, JSON.stringify(undo))
        for (const key of plan.write) await $.store.set(key, got.backup.keys[key])
        scheduleScan()

        return `Restored ${plan.write.length} entr${plan.write.length === 1 ? 'y' : 'ies'} from ${basename(path)}. What was here before is in ${undoPath}: restoring that file takes this back. An entry that was not here before stays, as a backup holds no deletions.`
      }

      return ''
    }

    act = {
      quiet,
      later,
      fleet,
      docs: async () => ({ docs: claudeDocs(), id: me.id, fleet: { target: target.kind, error: syncError, syncedAt, settings: await ownSettings() } }),
      runScan,
      scheduleScan,
      finish: async () => {
        await saveLedger()
        if (!isSharedKind(me.kind) || target.kind === 'off' || opt.syncMode === 'manual') return
        await runScan()
        await sync()
      },
      ledgerAdd: (usage, t) => {
        // The lifetime of each cache write as the API named it, else the one this chat uses.
        const is1h = opt.cacheTtl === '1h' || (opt.cacheTtl === 'auto' && lastTtlMs >= HOUR)
        const named = withWrites(usage) as UsageRow & { write1h?: number }
        const write1h = named.write1h ?? (is1h ? usage.cache_creation_input_tokens : 0)
        const model = usage.model || 'unknown'
        const one: Rows = {
          models: [model],
          rows: [
            [
              Math.floor(t / HOUR),
              0,
              1,
              usage.input_tokens,
              usage.output_tokens,
              usage.cache_read_input_tokens,
              usage.cache_creation_input_tokens - write1h,
              write1h,
              Math.round(costOf(named, model, is1h ? '1h' : '5m') * 1e6),
            ],
          ],
        }
        merger(ledger).add(one)
        merger(unsaved).add(one)
        isLedgerDirty = true
        hasNewLedger = true
      },
      saveLedger,
      measureContext: async () => {
        const rows = await $.session.messages()
        const bloat = measureContext(rows, await $.clock.now())
        earlierBloat = (await read($, bloatAtom)) ?? earlierBloat
        await update($, bloatAtom, () => bloat)
      },
      tick,
      startPreflight,
      confirmPreflight: async () => {
        const p = await read($, preflightAtom)
        if (!p || p.status !== 'confirm') return
        await update($, preflightAtom, x => (x ? { ...x, status: 'thinking' as const } : x))
        await analyze(p.id, p.text)
      },
      confirmHandoff: async () => {
        // Taken in the same step as it is looked at: a second press finds it under way and starts no second paid call.
        let focus: string | undefined
        await update($, handoffAtom, h => {
          focus = undefined
          if (h?.status !== 'confirm') return h
          focus = h.focus ?? ''

          return { ...h, status: 'writing' as const }
        })
        if (focus !== undefined) await startHandoff(focus, true)
      },
      refreshUsage,
      retryPreflight: async () => {
        const p = await read($, preflightAtom)
        if (!p) return
        await update($, preflightAtom, x => (x ? { ...x, status: 'thinking' as const, error: undefined } : x))
        await analyze(p.id, p.text)
      },
      preflightFromComposer: async () => {
        const box = await $.prompt.read()
        const text = box.text.trim()
        if (!text) {
          $.ui.toast('Type a prompt first, then press Preflight (or start it with ?? and press Enter).')
          return
        }
        await startPreflight(text)
      },
      sendPreflight: async which => {
        const got = await pick(which)
        if (!got) return
        const effort = got.p.chosenEffort !== 'keep' ? got.p.chosenEffort : undefined
        const l0 = await read($, liveAtom)
        // What was estimated for this prompt, uncorrected: held against what the turn then costs.
        pendingEstimate = got.p.base ? estimateTurn(got.p.base, effort ?? l0.effort ?? 'medium', ttlOf(l0)).usd : undefined
        await update($, liveAtom, l => ({ ...l, pendingEffort: effort, pendingText: effort ? got.text : undefined }))
        const files = attachments.get(got.p.id)
        attachments.delete(got.p.id)
        // Its origin is this plugin's, so it is not checked again; no flag is left standing for the next prompt.
        if (pendingRoute) pendingRoute.text = got.text
        await $.prompt.submit(files ? { text: got.text, attachments: files, asUser: true } : { text: got.text, asUser: true })
      },
      editPreflight: async which => {
        const got = await pick(which)
        if (!got) return
        bypassOnce = true
        await $.prompt.fill({ text: got.text, mode: 'replace' })
        // The prompt box takes text only: what was attached is let go, and said to be.
        if (attachments.delete(got.p.id)) say($, 'info', 'The attachments of that prompt did not come back into the prompt box: add them again before you send.')
      },
      cancelPreflight: async () => {
        // What routing picked for the prompt that is dropped here is not left standing for the next one.
        pendingRoute = undefined
        const dropped = await read($, preflightAtom)
        if (dropped) attachments.delete(dropped.id)
        await update($, preflightAtom, () => null)
        await $.ui.close({ id: PREFLIGHT })
      },
      startHandoff,
      continueFresh: async surface => {
        const h = await read($, handoffAtom)
        if (!h?.text) return
        const body = CONTINUE + h.text
        await $.ui.close({ id: HANDOFF })
        try {
          await $.command.run({ command: 'clear' })
        } catch {
          await $.ui.copy({ text: body, surface })
          $.ui.toast('Could not clear this chat from here: the handoff is copied. Open a new chat and paste it.')
          return
        }
        bypassOnce = true
        await $.prompt.fill({ text: body, mode: 'replace' })
        $.ui.toast('Fresh context. The handoff is in the prompt: check it and press Enter.')
      },
      copyHandoff: async surface => {
        const h = await read($, handoffAtom)
        const r = await $.ui.copy({ text: h?.text ?? '', surface })
        $.ui.toast(r.isCopied ? 'Handoff copied.' : 'Could not copy here: use Put in prompt instead.')
      },
      insertHandoff: async () => {
        const h = await read($, handoffAtom)
        bypassOnce = true
        await $.prompt.fill({ text: CONTINUE + (h?.text ?? ''), mode: 'replace' })
      },
      closeHandoff: async () => {
        await $.ui.close({ id: HANDOFF })
      },
      loadHandoff: async () => {
        const cwd = await $.session.cwd()
        const mine = (await $.store.get(`handoff:${cwd}`)) as { text?: string } | undefined
        const last = (await $.store.get('handoff:last')) as { text?: string; cwd?: string } | undefined
        const text = mine?.text ?? last?.text
        if (!text) return 'No handoff saved yet. Run /handoff in the chat you want to continue.'
        bypassOnce = true
        await $.prompt.fill({ text: CONTINUE + text, mode: 'replace' })
        // Lineage: the chat that picks a handoff up is the child of the one that wrote it.
        const child = await $.session.id().catch(() => '')
        const from = hash(mine?.text ? cwd : (last?.cwd ?? ''))
        await change<HandoffEntry[]>('handoffs', held => {
          const list = asHandoffs(held)
          const at = list.map(h => h.cwd).lastIndexOf(from)

          return list.map((h, i) => (i === at && h.parent !== child ? { ...h, child } : h))
        }).catch(quiet('handoff'))

        return mine?.text
          ? 'Put the latest handoff for this folder in the prompt.'
          : `Put the latest handoff (from ${basename(last?.cwd ?? '')}) in the prompt.`
      },
      setPrefs,
      openStats: async tab => {
        if (tab) await update($, tabAtom, () => tab)
        const opened = await $.ui.open({ id: STATS, title: 'Token stats' })
        if ((await $.clock.now()) - lastScanAt > 60_000) later(runScan)

        seenCaps.pane = opened.isPlaced

        return opened.isPlaced
      },
      sync,
      devices,
      link,
      report,
      exportCsv: exportUsage,
      setEdition,
      keep: change,
      noteReturn,
      takeUp: () => undefined,
      importFrom,
      profile,
      diagnostics,
    }

    // Toggles made in the panes win until the settings themselves change.
    const saved = (await $.store.get('prefs')) as { snap?: string; prefs?: Prefs } | undefined
    const fromSettings = { keepWarm: opt.keepWarm, preflight: opt.preflight, showBand: opt.showBand, edition: opt.edition }
    const kept = saved?.snap === prefsSnap && saved.prefs ? saved.prefs : fromSettings
    const prefs: Prefs = {
      ...DEFAULT_PREFS,
      ...kept,
      scope: saved?.prefs?.scope === 'device' ? 'device' : 'all',
      edition: FIXED_EDITION ?? asEdition(kept.edition),
      // The emergency stop holds until it is lifted, whatever the settings say.
      isStopped: saved?.prefs?.isStopped === true,
    }
    await update($, prefsAtom, () => prefs)
    await $.store.set('prefs', { snap: prefsSnap, prefs })
    await placeCommands(asEdition(prefs.edition))
    isProNow = asEdition(prefs.edition) === 'pro'
    // Safe mode: the setting, or three starts in a row that never got as far as reading the transcripts.
    const boot = ((await $.store.get('boot')) ?? {}) as { fails?: number; pendingAt?: number }
    const fails = (Number(boot.fails) || 0) + (boot.pendingAt && t0 - boot.pendingAt > 2 * MINUTE ? 1 : 0)
    isSafe = opt.safeMode || fails >= 3
    await $.store.set('boot', { fails, pendingAt: t0 })
    if (isSafe) {
      say($, 'info', `Safe mode is on${opt.safeMode ? '' : ', because the last starts did not finish'}: the usage views work, and keep-warm, preflight by itself, routing, sync and the request log are held. ${opt.safeMode ? 'The setting "Safe mode" turns it off.' : '/usage-diagnostics log shows what failed; the next start that finishes ends it.'}`, 'warning')
    }
    for (const problem of [...ownMetrics.errors, ...ownRules.errors]) say($, 'info', `Your rules: ${problem}.`, 'warning')
    // The language: the setting, else what the environment names, else English.
    let locale = ''
    try {
      locale = Intl.DateTimeFormat().resolvedOptions().locale
    } catch {
      locale = ''
    }
    lang = detectLang(opt.language, [await $.env.get('LC_ALL'), await $.env.get('LC_MESSAGES'), await $.env.get('LANGUAGE'), await $.env.get('LANG'), locale])
    manifest = declared(await $.fs.read(`${$.plugin.root}/.claude-plugin/plugin.json`).catch(() => ''))
    for (const problem of opt.band.errors) say($, 'info', `Usage bar settings: ${problem}.`, 'warning')
    // The account as a short hash of its id: enough to tell two apart, and nothing that names a person.
    const who = await $.session.identity().catch(() => undefined)
    acctKind = who?.kind ?? ''
    acctKey = who?.accountId ? hash(`acct:${who.accountId}`).slice(0, 8) : ''
    acctUsd = 0
    acctReq = 0
    const ownId = await $.session.id().catch(() => '')
    seenCaps.sessionId = ownId !== ''
    sessionKey = hash(`${ownId}:${t0}`).slice(0, 6)
    newReqs = []
    if (hadPlainToken) {
      $.ui.toast(
        'A GitHub token an older version kept in plain text was removed from the plugin store. To keep syncing through the gist, paste a token into the setting "Device sync: GitHub token", and consider replacing the old one on github.com.',
      )
    }
    // The first session says which edition runs, and that the old tool's history can come along.
    if (!saved && (await $.store.get('welcomed')) === undefined) {
      await $.store.set('welcomed', t0)
      const found = (await oldStores().catch(() => [])).length > 0
      say($, 'info', 
        `${BRAND[asEdition(prefs.edition)]} is running. /edition shows what Light and Pro hold; /usage-setup is a short setup you can skip.` +
          (found ? ' Usage Pilot data was found here: /usage-import shows what can come along.' : ''),
      )
    }

    const share = (await $.store.get('ttlShare')) as number | undefined
    const storedRecent = (await $.store.get('ttlRecent')) as '1h' | '5m' | undefined
    const recent = storedRecent === '1h' || storedRecent === '5m' ? storedRecent : undefined
    // What the app may not report here (the model, limits, the context) does not stop the start: the timer asks again.
    const model = await $.session.model().catch(() => '')
    const u = await $.session.usage().catch(() => undefined)
    const t = await $.clock.now()
    await update($, liveAtom, l => ({ ...(u?.context ? withUsage(l, u.context, u.rateLimits ?? [], u.cost?.usd, t) : l), ...ttlFrom(share, recent), model: l.model || model }))
    await update($, nowAtom, () => t)

    // A resumed chat: start the cache clock at its last reply, so a hot cache shows hot.
    const readResumed = async (): Promise<void> => {
      const t = await $.clock.now()
      const { transcriptPath } = await $.session.info()
      if (transcriptPath && (await read($, liveAtom)).lastRefreshAt === 0) {
        const stat = await $.fs.stat(transcriptPath)
        const offset = Math.max(0, stat.size - res().tailBytes)
        const end = await $.fs.read(transcriptPath, { offset, length: stat.size - offset })
        const agg = parseTranscript(end, stat.size, stat.mtimeMs)
        const own = latestTtl(agg)
        // Only replies that read or wrote the cache say there is one: a chat without is not shown hot.
        const isCached = agg.rows.some(r => (r[5] ?? 0) + (r[6] ?? 0) + (r[7] ?? 0) > 0)
        const at = isCached && agg.last > 0 && agg.last <= t ? agg.last : 0
        await update($, liveAtom, l => ({
          ...l,
          ...(own ? ttlFrom(share, own, 'from this chat') : {}),
          lastRefreshAt: l.lastRefreshAt || at,
          refreshSource: l.lastRefreshAt ? l.refreshSource : at ? ('resumed' as const) : undefined,
        }))
      }
    }
    // A new chat has no transcript yet: that is no failure.
    await readResumed().catch(() => undefined)
    // Another chat taken up in this process: its id and its file stand a moment after the one before has ended.
    act.takeUp = () => {
      $.clock.after(1_000, () => {
        if (!isLive()) return
        refreshUsage()
          .then(readResumed)
          .catch(quiet('session'))
      })
    }

    // A new chat in a folder whose last chat left a handoff: say so, once.
    try {
      const cwd = await $.session.cwd()
      const left = (await $.store.get(`handoff:${cwd}`)) as { at?: number; told?: boolean } | undefined
      const isNewChat = (await read($, liveAtom)).lastRefreshAt === 0
      if (left?.at && !left.told && isNewChat && t - left.at < 14 * 24 * HOUR) {
        await $.store.set(`handoff:${cwd}`, { ...left, told: true })
        say($, 'info', `The last chat here left a handoff (${dur(t - left.at)} ago): /handoff-load puts it in the prompt.`)
      }
    } catch {
      // no folder, or no store: nothing to say
    }

    // The pace follows the resource profile, which /edition can change mid-session: each tick sets the next.
    const loop = (): void => {
      $.clock.after(res().tickMs, () => {
        if (!isLive()) return
        tick()
          .catch(quiet('timer'))
          .finally(loop)
      })
    }
    loop()
    $.clock.after(res().firstScanMs, () => {
      if (isLive()) runScan().catch(quiet('scan'))
    })

    return next(e)
  })

  on('session.end', async ($, e, next) => {
    await act?.finish().catch(quietly('session end'))
    // After /clear and /resume the process goes on and no session.start follows: the timers go on with it.
    const isGoingOn = e.reason === 'clear' || e.reason === 'resume'
    if (!isGoingOn) generation += 1
    // An orderly end is no failed start, however short the session was: only a start that never got this far counts towards safe mode.
    try {
      const boot = ((await $.store.get('boot')) ?? {}) as { fails?: number }
      await $.store.set('boot', { fails: Number(boot.fails) || 0 })
    } catch {
      // no store at the very end: the next start reads what stands
    }
    if (isGoingOn) {
      forgetChat(await $.clock.now(), e.sessionId)
      await update($, turnCostsAtom, () => [])
      await update($, bloatAtom, () => null)
      await update($, liveAtom, l => ({
        ...EMPTY_LIVE,
        model: l.model,
        effort: l.effort,
        ttlMs: l.ttlMs,
        ttlLabel: l.ttlLabel,
        ttlSource: l.ttlSource,
        rateLimits: l.rateLimits,
        samples: l.samples,
      }))
      if (e.reason === 'resume') act?.takeUp()
    }

    return next(e)
  })

  // A compaction shrinks the context; the engine's own count follows only with the next request.
  on('session.compact', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId === undefined && e.trigger !== 'precompute' && !('skip' in result && result.skip)) {
      const after = 'tokensAfter' in result ? result.tokensAfter : undefined
      if (after !== undefined) {
        compacted = { tokens: after }
        const before = (await read($, liveAtom)).contextTokens ?? 0
        compactions.push({ at: await $.clock.now(), before, after })
        happened.push({ at: await $.clock.now(), text: `compacted from ${tok(before)} to ${tok(after)} tokens` })
        if (happened.length > 200) happened.splice(0, 50)
        if (compactions.length > 20) compactions.shift()
      }
      wasCompacted = true
      await act?.refreshUsage().catch(quietly('limits'))
    }

    return result
  })

  on('session.measure', async ($, e, next) => {
    const t = await $.clock.now()
    const before = await read($, liveAtom)
    for (const w of e.rateLimits) {
      const old = before.rateLimits.find(x => x.kind === w.kind)
      if (old?.resetsAt && w.resetsAt && old.resetsAt !== w.resetsAt && w.percentUsed + 5 < old.percentUsed) {
        say($, 'limits', `${windowName(w.kind)} has reset: ${w.percentUsed}% used now.`)
      }
    }
    await update($, liveAtom, l => withUsage(l, e.context, e.rateLimits, e.cost?.usd, t))

    for (const w of e.rateLimits) {
      // The person's reserve counts as used: a limit is near its end that much earlier. The highest level passed is said, once.
      const passed = [75, 90].filter(x => w.percentUsed >= Math.max(1, x - opt.reservePercent))
      const isNew = passed.some(x => !alerted.has(`${w.kind}:${w.resetsAt ?? ''}:${x}`))
      for (const x of passed) alerted.add(`${w.kind}:${w.resetsAt ?? ''}:${x}`)
      const level = passed[passed.length - 1]
      if (level !== undefined && isNew) {
        const resets = w.resetsAt ? Date.parse(w.resetsAt) : NaN
        say($, 'limits', 
          `${windowName(w.kind)} at ${w.percentUsed}%` +
            (opt.reservePercent > 0 ? ` (you keep ${opt.reservePercent}% in reserve)` : '') +
            (Number.isFinite(resets) ? `, resets in ${dur(resets - t)}.` : '.') +
            (level >= 90 ? ' Lower the effort or save big tasks for later.' : ''),
          level >= 90 ? 'urgent' : 'warning',
        )
      }
    }
    if (opt.contextBudgetTokens > 0 && (e.context.tokens ?? 0) >= opt.contextBudgetTokens && !isBudgetTold) {
      isBudgetTold = true
      say($, 'context', `Context budget passed: this chat is at ${tok(e.context.tokens)} tokens, over your ${tok(opt.contextBudgetTokens)}. /handoff or /compact brings it down.`, 'warning')
    }
    const percent = e.context.percent ?? 0
    if (!hasSuggestedHandoff && opt.handoffAtPercent > 0 && percent >= opt.handoffAtPercent) {
      hasSuggestedHandoff = true
      say($, 'context', 
        `Context is ${percent}% full: every request re-reads ${tok(e.context.tokens)} tokens. ` +
          'Press Handoff (or /handoff) to continue in a fresh chat.',
      )
    }

    return next(e)
  })

  // ============================================================ turns

  on('turn.start', async ($, e, next) => {
    if (e.agentId === undefined) {
      isTurnActive = true
      const t = await $.clock.now()
      const ended = (await read($, liveAtom)).lastTurnEndAt
      // Also for the first turn of a resumed chat: its break is over, and the pings counted in it are not the next break's.
      await act?.noteReturn(ended > 0 ? t - ended : 0).catch(quietly('keep-warm'))
      turn = { usd: 0, steps: 0, input: 0, output: 0, cacheRead: 0, cacheWrite: 0, startedAt: t }
      turnRequests = 0
      isRunawayTold = false
      ranEffort = undefined
      // A route goes to the prompt it was picked for and to no other: one still waiting in the preflight pane keeps its own.
      const route = pendingRoute && isSamePrompt(e.text, pendingRoute.text) ? pendingRoute : undefined
      if (route) pendingRoute = undefined
      turnRoute = route && { id: route.id, model: route.model, effort: route.effort }
      turnEstimate = pendingEstimate
      pendingEstimate = undefined
      await update($, liveAtom, l => {
        const isPicked =
          l.pendingEffort !== undefined &&
          l.pendingText !== undefined &&
          isSamePrompt(e.text, l.pendingText)

        return {
          ...l,
          isTurnRunning: true,
          turnStartedAt: t,
          turnEffort: isPicked ? l.pendingEffort : undefined,
          pendingEffort: isPicked ? undefined : l.pendingEffort,
          pendingText: isPicked ? undefined : l.pendingText,
        }
      })
    }

    return next(e)
  })

  // A tool call as numbers: how long, whether it failed, how large its result. Neither its input nor its result is kept.
  on('tool.call', async ($, e, next) => {
    if (!isTracking()) return next(e)
    const started = await $.clock.now()
    const result = await next(e)
    try {
      const { tool, tool_use_id: _id, agentId, ...input } = e as { tool: string; tool_use_id?: string; agentId?: string } & Record<string, unknown>
      const out = result as { deny?: string; text?: string; result?: unknown; isError?: boolean }
      let size = 0
      if (typeof out.text === 'string') size = out.text.length
      else if (typeof out.result === 'string') size = out.result.length
      else if (out.result !== undefined) size = (JSON.stringify(out.result) ?? '').length
      const ended = await $.clock.now()
      toolLog.push({ at: started, tool, ms: Math.max(0, ended - started), ok: !out.isError && !out.deny, size, ...(agentId ? { agent: agentId } : {}), key: callKey(tool, input) })
      const toolCap = Math.max(200, res().toolCap)
      if (toolLog.length > toolCap) toolLog.splice(0, Math.round(toolCap / 6))
      if (tool === 'Agent' && out.result && typeof out.result === 'object') {
        // What the app reports of a finished subagent, thinking tokens included where it names them.
        const r = out.result as { agentId?: string; agentType?: string; totalDurationMs?: number; totalTokens?: number; totalToolUseCount?: number; resolvedModel?: string; usage?: { output_tokens_details?: { thinking_tokens?: number | null } | null } }
        if (typeof r.agentId === 'string') {
          const known = agents.get(r.agentId)
          const thinking = r.usage?.output_tokens_details?.thinking_tokens
          agents.set(r.agentId, {
            id: r.agentId,
            type: known?.type ?? r.agentType ?? 'subagent',
            at: known?.at ?? started,
            ...(known?.parent ?? agentId ? { parent: known?.parent ?? agentId } : {}),
            ...(typeof r.totalDurationMs === 'number' ? { ms: r.totalDurationMs } : {}),
            ...(typeof r.totalTokens === 'number' ? { tokens: r.totalTokens } : {}),
            ...(typeof r.totalToolUseCount === 'number' ? { tools: r.totalToolUseCount } : {}),
            ...(typeof thinking === 'number' ? { thinking } : {}),
            ...(r.resolvedModel ?? known?.model ? { model: r.resolvedModel ?? known?.model } : {}),
          })
        }
      }
    } catch {
      // counting a call never gets in the way of the call
    }

    return result
  })

  on('agent.spawn', async ($, e, next) => {
    const result = await next(e)
    if (isTracking() && 'agentId' in result && typeof result.agentId === 'string') {
      // The oldest are let go once there are many: a chat with hundreds of subagents keeps the newest.
      if (agents.size >= 500) for (const id of [...agents.keys()].slice(0, 100)) agents.delete(id)
      agents.set(result.agentId, { id: result.agentId, type: e.subagentType || 'subagent', at: await $.clock.now(), ...(e.parentAgentId ? { parent: e.parentAgentId } : {}), ...(result.model ? { model: result.model } : {}) })
    }

    return result
  })

  // The system prompt by section: its names and sizes, never its text.
  on('prompt.compose', async (_, e, next) => {
    const result = await next(e)
    if (isTracking()) sections = result.sections.map(x => ({ id: x.id, tokens: Math.ceil(x.text.length / 4), scope: x.scope }))

    return result
  })

  on('turn.step', async function* ($, e, next) {
    const isMain = e.agentId === undefined
    // A turn that keeps going: said once, at the count set. Nothing is stopped.
    // A keep-warm ping or a handoff is counted where it is made, and is no request of a turn.
    if (isMain && !isTurnActive && forks > 0) return yield* next(e)
    turnRequests += 1
    if (runawayAt > 0 && turnRequests >= runawayAt && !isRunawayTold) {
      isRunawayTold = true
      say($, 'turn', `This turn has made ${turnRequests} requests, subagents included, and is still running. Esc stops it if that is not what you meant.`, 'warning')
    }
    const started = await $.clock.now()
    const l = await read($, liveAtom)
    const level = EFFORTS.find(x => x === l.turnEffort)
    let input =
      isMain && level && typeof e.effort === 'string' && e.effort !== level ? { ...e, effort: level as Level } : e
    if (isMain) {
      // The model the person picked, as the app sends it. A change of theirs outranks the policy: routing is held for this chat.
      if (isProNow && personModel && e.model !== personModel && opt.autopilot === 'apply' && !isRouteHeld) {
        isRouteHeld = true
        turnRoute = turnRoute ? { id: turnRoute.id } : undefined
        say($, 'turn', 'You changed the model yourself, so routing is held for this chat. /usage-pro routing resume lets it pick again.')
      }
      personModel = e.model
      if (turnRoute?.model && !refused.has(turnRoute.model)) input = { ...input, model: turnRoute.model }
      const routed = EFFORTS.find(x => x === turnRoute?.effort)
      // An effort the person picked in the preflight pane, or auto effort said it would use, stands.
      if (routed && !level && typeof e.effort === 'string') input = { ...input, effort: routed }
    } else if (isProNow && subagentModel() && opt.autopilot === 'apply' && !isRouteHeld && !refused.has(subagentModel()) && !isSafe && !(await read($, prefsAtom)).isStopped) {
      // Subagents go to the model the person named for them, and only in the mode that may change requests.
      input = { ...input, model: subagentModel() }
    }
    let result
    if (isMain && typeof input.effort === 'string') ranEffort = input.effort
    try {
      result = yield* next(input)
    } catch (err) {
      // Only a refusal of the model is answered by sending the request as it came. One that was stopped (Esc),
      // throttled or cut off is not sent a second time, and the model is not struck off for it.
      if (input.model === e.model || isNoRefusal(err)) throw err
      // A model this account cannot use is left alone from here on, and the request goes out as it came.
      refused.add(input.model)
      say($, 'turn', `Routing could not use ${modelLabel(input.model)} here, so the request went to ${modelLabel(e.model)}. It will not be tried again this session.`, 'warning')
      if (isMain && typeof e.effort === 'string') ranEffort = e.effort
      result = yield* next(e)
    }
    // A request went out: the engine counts the context anew from its answer.
    if (isMain) compacted = undefined
    if (!result.usage) return result
    const usage = withWrites(result.usage)
    noteUsed(usage.model)
    const guess = guessTold.has(usage.model) ? undefined : guessNote([usage.model])
    if (guess) {
      guessTold.add(usage.model)
      say($, 'info', guess)
    }
    act?.ledgerAdd(usage, started)
    if (isTracking()) {
      const seen: Req = {
        at: started,
        ms: Math.max(0, (await $.clock.now()) - started),
        model: usage.model,
        ...(e.agentId ? { agent: e.agentId } : {}),
        in: usage.input_tokens,
        out: usage.output_tokens,
        read: usage.cache_read_input_tokens,
        write: usage.cache_creation_input_tokens,
        usd: costOf(usage, usage.model, ttlOf(l)),
        ...(typeof input.effort === 'string' ? { effort: input.effort } : {}),
        s: sessionKey,
      }
      reqs.push(seen)
      const cap = Math.max(100, res().requestCap)
      if (reqs.length > cap) reqs = reqs.slice(-Math.round(cap * 0.85))
      newReqs.push(seen)
    }
    if (isProNow && acctKey) {
      acctUsd += costOf(usage, usage.model, ttlOf(l))
      acctReq += 1
    }
    if (isMain && opt.cacheTtl === 'auto') {
      const w1 = usage.ephemeral_1h_input_tokens ?? 0
      const w5 = usage.ephemeral_5m_input_tokens ?? 0
      const seen = w1 > 0 ? '1h' : w5 > 0 ? '5m' : undefined
      if (seen && seen !== seenTtl) {
        seenTtl = seen
        await $.store.set('ttlRecent', seen)
        await update($, liveAtom, x => ({ ...x, ...ttlFrom(undefined) }))
      }
    }
    lastTtlMs = (await read($, liveAtom)).ttlMs

    let miss: CacheMiss | undefined
    const hadCompaction = isMain && wasCompacted
    if (isMain) wasCompacted = false
    await update($, liveAtom, x => {
      const ttl = ttlOf(x)
      const cost = costOf(usage, usage.model, ttl)
      // What the cache saved is worked out at this request's own model, so a later switch changes nothing of it.
      const prompt = usage.input_tokens + usage.cache_read_input_tokens + usage.cache_creation_input_tokens
      const counted: Live = {
        ...x,
        ownUsd: x.ownUsd + cost,
        savedUsd: x.savedUsd + savedBy(usage.cache_read_input_tokens, usage.model || x.model, prompt),
        steps: x.steps + 1,
        tokens: {
          input: x.tokens.input + usage.input_tokens,
          output: x.tokens.output + usage.output_tokens,
          cacheRead: x.tokens.cacheRead + usage.cache_read_input_tokens,
          cacheWrite: x.tokens.cacheWrite + usage.cache_creation_input_tokens,
        },
      }
      if (!isMain) return { ...counted, agentsUsd: x.agentsUsd + cost, agentSteps: x.agentSteps + 1 }
      const written = usage.cache_creation_input_tokens
      if (x.lastRefreshAt > 0 && written > 20_000 && usage.cache_read_input_tokens < written) {
        const rewrite = contextCost(written, usage.model, ttl)
        const idleMs = started - x.lastRefreshAt
        miss = {
          at: started,
          tokens: written,
          extraUsd: rewrite.cold - rewrite.warm,
          idleMs,
          cause: missCause({
            idleMs,
            ttlMs: x.ttlMs,
            modelBefore: x.model,
            model: usage.model,
            effortBefore: x.effort,
            effort: typeof e.effort === 'string' ? e.effort : undefined,
            wasCompacted: hadCompaction,
            wasResumed: x.refreshSource === 'resumed',
          }),
        }
      }
      // The cache's clock moves only when the request's usage says the cache was read or
      // written: a reply that touched none (a context too small to cache) leaves it alone.
      const isCached = usage.cache_read_input_tokens + usage.cache_creation_input_tokens > 0

      const hadModel = x.model && usage.model && usage.model !== x.model
      const seenBy = hadModel ? withEvent(x.cacheLog, { at: started, kind: 'model', read: 0, write: 0, model: usage.model }) : x.cacheLog

      return {
        ...counted,
        cacheLog: withEvent(seenBy, { at: started, kind: reuseOf(usage.cache_read_input_tokens, written), read: usage.cache_read_input_tokens, write: written }),
        model: usage.model || x.model,
        effort: typeof e.effort === 'string' ? e.effort : x.effort,
        lastRefreshAt: isCached ? started : x.lastRefreshAt,
        refreshSource: isCached ? ('observed' as const) : x.refreshSource,
        lastMiss: miss ?? x.lastMiss,
        misses: miss
          ? { count: (x.misses?.count ?? 0) + 1, usd: (x.misses?.usd ?? 0) + miss.extraUsd }
          : x.misses,
        missLog: miss ? [...(x.missLog ?? []), miss].slice(-12) : x.missLog,
      }
    })
    if (isMain) {
      turn.usd += costOf(usage, usage.model, ttlOf(l))
      turn.steps += 1
      turn.input += usage.input_tokens
      turn.output += usage.output_tokens
      turn.cacheRead += usage.cache_read_input_tokens
      turn.cacheWrite += usage.cache_creation_input_tokens
    }
    const m = miss as CacheMiss | undefined
    if (m && m.extraUsd >= 0.05) {
      const isPro = has(asEdition((await read($, prefsAtom)).edition), 'missCauses')
      say($, 'cache', 
        `Cache was cold${m.idleMs > l.ttlMs ? ` after ${dur(m.idleMs)} idle` : ''}: ` +
          `re-wrote ${tok(m.tokens)} tokens (≈ ${usd(m.extraUsd)} extra).` +
          (isPro ? ` Likely because ${causeText(m, l.ttlLabel)}.` : ''),
      )
    }

    return result
  })

  on('turn.complete', async ($, e, next) => {
    const result = await next(e)
    if (e.agentId !== undefined) return result
    isTurnActive = false
    const t = await $.clock.now()
    if (newReqs.length > 0 && opt.requestRetention > 0 && act) {
      const batch = newReqs
      newReqs = []
      // Kept across chats as numbers only; a subagent's id means nothing in another chat, so only that it was one stays.
      await act.keep<Req[]>('reqlog', held => [...asReqs(held, opt.requestRetention), ...batch.map(r => (r.agent ? { ...r, agent: 'subagent' } : r))].slice(-opt.requestRetention)).catch(quietly('tracking'))
    }
    if (acctReq > 0 && act) {
      const [spent, made] = [acctUsd, acctReq]
      acctUsd = 0
      acctReq = 0
      await act.keep<Accounts>('accounts', held => addUsage(held, acctKey, t, spent, made)).catch(quietly('accounts'))
    }
    const done = { ...turn, ms: e.durationMs || t - turn.startedAt }
    const applied = (await read($, liveAtom)).turnEffort
    if (done.steps > 0) {
      const prompt = done.cacheRead + done.input + done.cacheWrite
      const hit = prompt > 0 ? done.cacheRead / prompt : 0
      const sized = (await read($, liveAtom)).contextTokens
      const tag: TurnTag = { at: t, ms: done.ms, usd: done.usd, steps: done.steps, hit, effort: ranEffort ?? applied, ...(sized ? { ctx: sized } : {}) }
      await update($, turnCostsAtom, list => [...list, tag].slice(-300))
      const predicted = turnEstimate
      turnEstimate = undefined
      if (predicted && predicted > 0 && done.usd > 0 && act) {
        await act.keep<Calibration[]>('preflight-cal', held => [...asCalibration(held), { at: t, predicted, actual: done.usd, steps: done.steps }].slice(-60)).catch(quietly('preflight'))
      }
      // The person's own rules: each says its text once a chat, while it holds. A rule changes nothing.
      if (isProNow && !isSafe && ownRules.rules.length > 0) {
        const devices = await read($, devicesAtom)
        const all = devices !== null && devices.target !== 'off' && devices.rows.length > 1 ? await read($, allHistoryAtom) : null
        const scope = withMetrics(scopeOf(await read($, liveAtom), all ?? (await read($, historyAtom)), await read($, turnCostsAtom)), ownMetrics.metrics)
        ownRules.rules.forEach((rule, i) => {
          if (firedRules.has(i) || !ruleHolds(rule, scope)) return
          firedRules.add(i)
          say($, 'info', `Your rule (${rule.text}): ${rule.say}`, 'warning')
        })
      }
      if (pendingSeen && act) {
        const at = pendingSeen
        pendingSeen = 0
        await act.keep<Seen[]>('tasks-seen', held => asSeen(held).map(x => (x.at === at ? { ...x, usd: done.usd } : x))).catch(quietly('tracking'))
      }
      // A handoff is suggested when it would pay back well within the turns still expected: once per 50k tokens of growth.
      const prefsNow = await read($, prefsAtom)
      if (asEdition(prefsNow.edition) === 'pro' && sized && sized >= advisedAt + 50_000) {
        const advice = handoffAdvice(contextFacts(await read($, liveAtom), await read($, turnCostsAtom), t))
        if (advice) {
          advisedAt = sized
          say($, 'context', advice)
        }
      }
    }
    await update($, liveAtom, l => ({
      ...l,
      isTurnRunning: false,
      lastTurnEndAt: t,
      turnEffort: undefined,
      warm: { ...l.warm, note: undefined },
      lastTurn: done.steps > 0 ? done : l.lastTurn,
    }))
    const routedTurn = turnRoute
    turnRoute = undefined
    if (routedTurn && done.steps > 0 && act) {
      lastRated = routedTurn.id
      const ran = (await read($, liveAtom)).model
      await act
        .keep<Decision[]>('decisions', held =>
          asDecisions(held).map(d =>
            d.id === routedTurn.id
              ? // Where another model ran (the pick was refused, or the person chose), the routing was not applied.
                { ...d, applied: d.applied && modelLabel(ran) === modelLabel(d.to), outcome: { usd: done.usd, steps: done.steps, ms: done.ms, model: ran, input: done.input, output: done.output, read: done.cacheRead, write: done.cacheWrite } }
              : d,
          ),
        )
        .catch(quietly('routing'))
    }
    if (opt.sessionBudgetUsd > 0) {
      const spent = (await read($, liveAtom)).ownUsd
      const level = spent >= opt.sessionBudgetUsd ? 100 : spent >= opt.sessionBudgetUsd * 0.8 ? 80 : 0
      if (level > sessionBudgetAt) {
        sessionBudgetAt = level
        say(
          $,
          'budget',
          level === 100
            ? `Session budget reached: this chat is at ${usd(spent)} of ${usd(opt.sessionBudgetUsd)} (API prices). Nothing is blocked.`
            : `This chat is at ${usd(spent)} of its ${usd(opt.sessionBudgetUsd)} session budget (API prices).`,
          level === 100 ? 'warning' : 'info',
        )
      }
    }
    if (opt.expensiveTurnUsd > 0 && done.usd >= opt.expensiveTurnUsd) {
      say($, 'turn', `That turn cost ≈ ${usd(done.usd)} at API prices (${done.steps} requests, ${dur(done.ms)}).`)
    }
    act?.scheduleScan()
    // A short session may end before the next tick: keep what this turn used now.
    await act?.saveLedger().catch(quietly('ledger'))

    return result
  })

  // ============================================================ prompts

  on('prompt.submit', async ($, e, next) => {
    if (e.command || e.isMeta || !PERSON.has(e.origin.kind) || isSteppedBack) return next(e)
    if (bypassOnce) {
      bypassOnce = false
      return next(e)
    }
    const prefs = await read($, prefsAtom)
    const text = e.text.trimStart()
    if (prefs.preflight === 'always' && text.startsWith('!!')) return next({ ...e, text: text.slice(2).trimStart() })
    const hasPrefix = text.startsWith('??')
    // An app's own event envelope (`<...>`) is no prompt a person typed.
    const isEnvelope = text.startsWith('<')
    // The emergency stop leaves only what the person asks for by hand: a ?? prefix still checks.
    const isWanted =
      prefs.preflight !== 'off' &&
      (hasPrefix || (prefs.preflight === 'always' && !prefs.isStopped && !isSafe && e.turnId === undefined && !isEnvelope))
    const prompt = hasPrefix ? text.slice(2).trim() : e.text.trim()
    // The same task again (an experiment, off unless named in "Lab"): a fingerprint of the prompt is compared with earlier ones. No text is kept.
    if (opt.lab.has('duplicates') && isTracking() && !hasPrefix && e.turnId === undefined && !isEnvelope && prompt.length >= 40 && act) {
      const t = await $.clock.now()
      const fp = fingerprint(prompt)
      const twin = duplicateOf(asSeen(await $.store.get('tasks-seen')), fp, prompt.length, t)
      if (twin) say($, 'turn', `This prompt looks like one from ${dur(t - twin.at)} ago${twin.usd ? `, which cost ${usd(twin.usd)}` : ''}. If it is the same task, its chat may still hold the answer.`)
      if (fp !== 0) {
        pendingSeen = t
        await act.keep<Seen[]>('tasks-seen', held => [...asSeen(held), { at: t, fp, chars: prompt.length }].slice(-100)).catch(quietly('lab'))
      }
    }
    // Routing: worked out from the prompt's wording on this computer. Off unless turned on, held by the stop, and Pro only.
    if (opt.autopilot !== 'off' && !isRouteHeld && asEdition(prefs.edition) === 'pro' && !prefs.isStopped && !isSafe && !hasPrefix && e.turnId === undefined && !isEnvelope && prompt && act) {
      const l = await read($, liveAtom)
      const t = await $.clock.now()
      const cwd = await $.session.cwd().catch(() => '')
      const held = asDecisions(await $.store.get('decisions'))
      const profile = (await $.store.get(`profile:${hash(cleanPath(cwd, '').toLowerCase())}`)) as ProjectProfile | undefined
      const turns = await read($, turnCostsAtom)
      const usual = turns.length >= 3 ? { steps: Math.round(turns.slice(-20).reduce((n, x) => n + x.steps, 0) / Math.min(20, turns.length)), output: 2_000 } : undefined
      const task = classify(prompt, e.attachments?.length ?? 0)
      const from = personModel || l.model
      const route = recommend({
        task,
        model: from,
        allowed: routeModels().filter(id => !refused.has(id)),
        effortMin: opt.effortMin,
        effortMax: opt.effortMax,
        contextTokens: l.contextTokens ?? 0,
        isWarm: cacheState(l, t).isWarm,
        ttl: ttlOf(l),
        limitPercent: Math.max(0, ...l.rateLimits.filter(w => !w.isAwaiting).map(w => w.percentUsed)),
        stopPercent: 100 - opt.reservePercent,
        weights: opt.routeWeights,
        decisions: opt.routeLearning ? held : [],
        profile,
        usual,
      })
      const isApplied = opt.autopilot === 'apply' && !isRouteHeld && from !== ''
      const id = `${t.toString(36)}-${hash(`${prompt.length}:${t}`)}`
      lastRoute = { route, from, at: t }
      pendingRoute = { text: prompt, ...(isApplied ? { id, model: route.isChange ? route.model : undefined, effort: route.effort } : { id }) }
      await act
        .keep<Decision[]>('decisions', before => [
          ...asDecisions(before),
          { id, at: t, kind: task.kind, complexity: task.complexity, confidence: task.confidence, chars: prompt.length, from, to: route.model, effort: route.effort, mode: opt.autopilot as Decision['mode'], applied: isApplied, reasons: route.reasons },
        ].slice(-200))
        .catch(quietly('routing'))
      if (opt.autopilot !== 'shadow' && (route.isChange || isApplied)) {
        say(
          $,
          'turn',
          route.isChange
            ? `Routing ${isApplied ? 'uses' : 'suggests'} ${modelLabel(route.model)} at ${route.effort} for this (${task.kind}, complexity ${task.complexity}/5). /usage-pro routing why`
            : `Routing keeps ${modelLabel(from)}, at ${route.effort} effort (${task.kind}, complexity ${task.complexity}/5).`,
        )
      }
      // Signs that the last answer failed are said, with what could help. Nothing is switched because of them.
      lastSignals = failureSignals(prompt, l.lastTurn, held)
      if (lastSignals.length > 0) say($, 'turn', `Signs that the last answer did not do it: ${lastSignals.join('; ')}. /usage-pro routing escalate shows what could help; nothing is switched by itself.`)
    }
    if (prefs.preflight === 'auto' && !prefs.isStopped && !isSafe && !hasPrefix && e.turnId === undefined && !isEnvelope && prompt) {
      let level: string | undefined
      try {
        level = await Promise.race([
          $.model.classify(effortQuestion(prompt), AUTO_LEVELS, { model: opt.helperModel }),
          $.clock.sleep(5_000).then(() => undefined),
        ])
      } catch {
        level = undefined
      }
      // The call is this plugin's own: counted, though what it cost is not reported back.
      await update($, liveAtom, l => ({ ...l, overhead: { ...l.overhead, helperCalls: l.overhead.helperCalls + 1 } }))
      const current = (await read($, liveAtom)).effort
      if (level && level !== current) {
        await update($, liveAtom, l => ({ ...l, pendingEffort: level, pendingText: e.text }))
        say($, 'turn', `Auto effort: ${level} for this prompt (session: ${current ?? 'default'}).`)
      }
      return next(e)
    }
    if (!isWanted || !prompt || !act) return next(e)
    const files = e.attachments
    act.later(() => act?.startPreflight(prompt, files) ?? Promise.resolve())

    return { drop: 'Preflight is checking this prompt: pick what to send in the Preflight pane.' }
  })

  // ============================================================ commands

  on('command.run', { command: 'tokens' }, async ($, e, next) => {
    if (isSteppedBack) return next(e)
    if (e.args.trim().toLowerCase() === 'export') {
      return { text: act ? await act.exportCsv() : STARTING }
    }
    if (!act) return { text: STARTING }
    // Where no pane is drawn (not every app draws them), the numbers are the answer.
    const isOpen = await act.openStats().catch(() => false)

    return { text: isOpen ? 'Opened Token stats.' : await act.report() }
  })

  on('tool.run', { tool: REPORT_TOOL }, async () => {
    return { result: act ? await act.report() : STARTING }
  })

  on('command.run', { command: 'devices' }, async ($, e, next) => {
    if (isSteppedBack) return next(e)
    return { text: act ? await act.devices(e.args) : STARTING }
  })

  on('command.run', { command: 'preflight' }, async ($, e, next) => {
    if (isSteppedBack) return next(e)
    const text = e.args.trim()
    act?.later(() => (text ? act?.startPreflight(text) : act?.preflightFromComposer()) ?? Promise.resolve())
    return { text: 'Preflight opened.' }
  })

  on('command.run', { command: 'handoff' }, async ($, e, next) => {
    if (isSteppedBack) return next(e)
    const focus = e.args.trim()
    act?.later(() => act?.startHandoff(focus) ?? Promise.resolve())
    return { text: 'Writing a handoff in the Handoff pane.' }
  })

  on('command.run', { command: 'handoff-load' }, async ($, e, next) => {
    if (isSteppedBack) return next(e)
    return { text: act ? await act.loadHandoff() : STARTING }
  })

  on('command.run', { command: 'cache' }, async ($, e, next) => {
    if (isSteppedBack) return next(e)
    return { text: cacheLine(await read($, liveAtom), await $.clock.now()) }
  })

  on('command.run', { command: 'keepwarm' }, async ($, e, next) => {
    if (isSteppedBack) return next(e)
    if (!act) return { text: STARTING }
    const arg = e.args.trim().toLowerCase()
    // Only the bare command switches: a word that is neither on nor off (status, a typo) starts no pings.
    if (arg !== '' && arg !== 'on' && arg !== 'off') {
      const now = await read($, prefsAtom)

      return { text: `Keep-warm is ${(chat.keepWarm ?? now.keepWarm) ? 'on' : 'off'}${chat.keepWarm !== undefined ? ' (set for this chat)' : ''}. Usage: /keepwarm, /keepwarm on, /keepwarm off.` }
    }
    // The switch is for everything, this chat included: a setting of this chat alone would otherwise silently outrank it.
    const wasOn = chat.keepWarm
    delete chat.keepWarm
    const prefs = await act.setPrefs(p => ({
      ...p,
      keepWarm: arg === 'on' ? true : arg === 'off' ? false : !(wasOn ?? p.keepWarm),
    }), false, ['keepWarm'])
    return {
      text:
        `Keep-warm ${prefs?.keepWarm ? 'on' : 'off'}.` +
        (prefs?.keepWarm && prefs.isStopped ? ' The emergency stop is on, so no ping is sent until /usage-stop resume.' : ''),
    }
  })

  on('command.run', { command: 'edition' }, async ($, e, next) => {
    if (isSteppedBack) return next(e)
    if (!act) return { text: STARTING }
    const word = e.args.trim().toLowerCase()
    const arg = word === 'lite' ? 'light' : word
    const now = asEdition((await read($, prefsAtom)).edition)
    if (arg !== 'light' && arg !== 'pro') return { text: `${editionReport(now, FIXED_EDITION !== undefined)}\n\n${tierLine(opt.resourceProfile, tierNow(), isSteppedDown)}` + (arg && !FIXED_EDITION ? '\n\nUsage: /edition light or /edition pro.' : '') }
    if (arg === now) return { text: `${BRAND[now]} is already running.` }
    // A published plugin is one edition: the other is the other plugin.
    if (FIXED_EDITION) {
      return { text: arg === FIXED_EDITION ? `${BRAND[FIXED_EDITION]} is running.` : `This plugin is ${BRAND[FIXED_EDITION]}. ${BRAND[arg]} is a plugin of its own: install ${PUBLISHED[arg]} and turn this one off. It takes your history over at its first start.` }
    }
    await act.setEdition(arg)

    return {
      text:
        arg === 'pro'
          ? `${BRAND.pro} is running: the Insights tab, cold-start causes, /usage-profile and /usage-diagnostics are on. /edition light switches back.`
          : `${BRAND.light} is running: the small edition. Your history is the same in both. /edition pro switches back.`,
    }
  })

  on('command.run', { command: 'usage-import' }, async ($, e, next) => {
    if (isSteppedBack) return next(e)
    if (!act) return { text: STARTING }
    const [first = '', ...rest] = e.args.trim().split(/\s+/)
    const verb = ['apply', 'undo', 'list', 'preview'].includes(first.toLowerCase()) ? first.toLowerCase() : 'preview'
    const which = (verb === 'preview' && first.toLowerCase() !== 'preview' ? [first, ...rest] : rest).join(' ').trim()

    return { text: await act.importFrom(verb, which) }
  })

  // The one control that stops every side effect this plugin starts by itself: keep-warm
  // pings, auto effort, the check of every prompt, and syncing. It holds across sessions.
  on('command.run', { command: 'usage-stop' }, async ($, e, next) => {
    if (isSteppedBack) return next(e)
    if (!act) return { text: STARTING }
    const isResume = /^(resume|off|go)$/i.test(e.args.trim())
    await act.setPrefs(p => ({ ...p, isStopped: !isResume }), true)

    return {
      text: isResume
        ? 'Resumed: keep-warm, auto effort, automatic preflight and device sync run again where they are turned on.'
        : 'Stopped: no keep-warm ping, no auto effort, no automatic preflight and no device sync until /usage-stop resume. Usage is still counted, and what you start by hand (?? and /preflight, /handoff) still asks first.',
    }
  })

  const PRO_ONLY = FIXED_EDITION ? `That is part of ${BRAND.pro}, a plugin of its own: install ${PUBLISHED.pro} and turn this one off.` : `That is part of ${BRAND.pro}: /edition pro turns it on.`
  const bullets = (lines: readonly string[]) => lines.map(line => `- ${line}`).join('\n')

  on('command.run', { command: 'usage-notices' }, async ($, e, next) => {
    if (isSteppedBack) return next(e)

    return { text: `**Notices this session** (newest first)\n\n${bullets(noticeLines(notices))}\n\nMute categories or set quiet hours in the plugin settings: ${CATEGORIES.join(', ')}.` }
  })

  on('command.run', { command: 'usage-help' }, async ($, e, next) => {
    if (isSteppedBack) return next(e)
    const [topic = '', ...rest] = e.args.trim().split(/\s+/)
    const prefs = await read($, prefsAtom)
    const edition = asEdition(prefs.edition)
    if (topic === 'glossary') return { text: explain('', lang === 'de' ? GLOSSARY_DE : undefined).join('\n\n') }
    if (topic === 'explain') return { text: explain(rest.join(' '), lang === 'de' ? GLOSSARY_DE : undefined).join('\n\n') }
    if (topic === 'network') {
      const devices = await read($, devicesAtom)

      return {
        text: `**What leaves this computer**\n\n${bullets(
          networkLines({
            isStopped: prefs.isStopped,
            keepWarm: chat.keepWarm ?? prefs.keepWarm,
            preflight: prefs.preflight,
            autoEffort: prefs.preflight === 'auto',
            target: devices?.target ?? 'off',
            hasToken: opt.syncToken !== '',
            isEncrypted: opt.syncPassphrase !== '',
          }),
        )}`,
      }
    }
    if (topic === 'features') {
      const onOff = (is: boolean) => (prefs.isStopped ? 'held by /usage-stop' : is ? 'on' : 'off')

      return {
        text: bullets(
          featureLines(edition, [
            { name: 'Usage band above the prompt', edition: 'both', state: prefs.showBand ? 'on' : 'off', how: 'setting "showBand"' },
            { name: 'Keep-warm pings', edition: 'both', state: `${onOff(chat.keepWarm ?? prefs.keepWarm)}${(chat.keepWarm ?? prefs.keepWarm) ? `, ${opt.keepWarmMode}` : ''}${chat.keepWarm !== undefined ? ' (set for this chat)' : ''}`, how: '/keepwarm on|off' },
            { name: 'Preflight', edition: 'both', state: prefs.preflight, how: 'the Preflight button in /tokens (prefix, always, auto, off); auto also sets the effort' },
            { name: 'Device sync', edition: 'both', state: (await read($, devicesAtom))?.target ?? 'off', how: '/devices' },
            { name: 'Insights tab and /usage-pro reports', edition: 'pro', state: 'on', how: '/usage-pro' },
            { name: 'Settings profiles', edition: 'pro', state: 'on', how: '/usage-profile' },
            { name: 'Diagnostic report', edition: 'pro', state: 'on', how: '/usage-diagnostics' },
            { name: 'Notices', edition: 'both', state: muted.size > 0 ? `muted: ${[...muted].join(', ')}` : quiet ? `quiet ${quiet.from}-${quiet.to}h` : 'all shown', how: 'settings "muteNotices", "quietHours"' },
          ], FIXED_EDITION ? `install ${PUBLISHED.pro}` : undefined),
        ),
      }
    }
    if (topic === 'commands') {
      const all = [...COMMANDS, ...(edition === 'pro' ? PRO_COMMANDS : [])]

      return { text: bullets(all.map(c => `/${c.name}${'argumentHint' in c && c.argumentHint ? ` ${c.argumentHint}` : ''}: ${c.description}`)) }
    }
    // Anything else is looked up: a word finds the figures and the commands that mention it.
    const q = e.args.trim().toLowerCase()
    if (q) {
      const found = [...COMMANDS, ...PRO_COMMANDS].filter(c => `${c.name} ${c.description}`.toLowerCase().includes(q)).map(c => `/${c.name}: ${c.description}`)
      const figures = GLOSSARY.filter(([key, name, text]) => `${key} ${name} ${text}`.toLowerCase().includes(q)).map(([, name, text]) => `**${name}**: ${text}`)
      if (found.length + figures.length > 0) return { text: bullets([...found, ...figures]) }
    }

    return {
      text: `**${BRAND[edition]} ${tr(lang, 'help.title') === 'help.title' ? 'help' : tr(lang, 'help.title')}**\n\n${bullets(HELP.map(line => tr(lang, line)))}\n\n${lang === 'de' ? `${tr(lang, 'help.search')} ${tr(lang, 'help.partial')}` : 'Or /usage-help <word> to search commands and figures.'}`,
    }
  })

  /** What a Pro report is worked out from: read once, so a report is plain arithmetic and asks no model. */
  type Facts = {
    args: string
    t: number
    hist: History | null
    /** This device's own history: only it knows projects and chats. The devices' sum files each device as one "project". */
    ownHist: History | null
    isEverywhere: boolean
    live: Live
    prefs: Prefs
    turns: readonly TurnTag[]
    warmDay: { day?: string; usd?: number; pings?: number }
    ratios: WindowRatio[]
    decisions: Decision[]
    profile: ProjectProfile | undefined
    project: string
    bloat: Bloat | null
    calibration: Calibration[]
    handoffs: HandoffEntry[]
    kept: Req[]
    docs: DeviceDoc[]
    myId: string
    fleet: { target: string; error: string; syncedAt: number; settings: Record<string, unknown> }
    gaps: number[]
    handoffAt?: number
  }
  // Without a prototype: "constructor" or "toString" is then no report, where it would be a function that is not one.
  const proTopics: Record<string, { about: string; run(f: Facts): string[] }> = Object.create(null) as Record<string, { about: string; run(f: Facts): string[] }>
  const topic = (name: string, about: string, run: (f: Facts) => string[]) => {
    proTopics[name] = { about, run }
  }
  const NO_HISTORY = ['Your transcripts are still being read: try again in a moment.']
  const span = (hist: History, word: string): [Bucket, string] =>
    word === 'today' ? [hist.today, 'today'] : word === 'week' ? [hist.week, 'this week'] : word === 'all' ? [hist.total, 'all time'] : [hist.month, 'this month']

  topic('roi', 'what this billing period is worth against your plan', f =>
    f.hist ? roiLines(f.hist, f.t, claudePrice(f.t), opt.billingDay, opt.planPrices, f.isEverywhere, claudeNote(f.t)) : NO_HISTORY,
  )
  topic('plans', 'your plans by provider, with the offers on them (a free week, a cheaper start) and when each ends', f => planLines(opt.plans.plans, opt.plans.errors, f.t))
  topic('whatif', 'the same tokens at other prices: whatif [today|week|month|all]', f => {
    const word = f.args.trim().toLowerCase()
    if (word && !['today', 'week', 'month', 'all'].includes(word)) return ['Usage: /usage-pro whatif [today|week|month|all].']

    return f.hist ? whatIfLines(...span(f.hist, word)) : NO_HISTORY
  })
  topic('split', 'where the cost went: output, cache reads, cache writes, input', f =>
    f.hist ? [...splitLines(f.hist.split?.month, 'this month'), ...splitLines(f.hist.split?.total, 'all time')] : NO_HISTORY,
  )
  topic('pace', 'usage against the time gone, for the month and each limit', f => {
    const limits = f.live.rateLimits.map(w => paceLine(w, f.t, opt.reservePercent)).filter((x): x is string => x !== undefined)
    const odd = f.hist ? unusualDay(f.hist) : undefined

    return [...(odd ? [odd] : []), ...limits, ...(f.hist ? paceLines(f.hist, f.t, monthBudget(f.hist, opt.monthlyBudgetUsd, opt.budgetRollover).budget, f.isEverywhere) : NO_HISTORY)]
  })
  topic('warm', 'what keep-warm did here, and why it pinged or stopped', f => {
    const w = f.live.warm

    return [
      `Keep-warm is ${f.prefs.isStopped ? 'held by /usage-stop' : (chat.keepWarm ?? f.prefs.keepWarm) ? `on, ${opt.keepWarmMode}${chat.keepWarm === undefined ? '' : ' (set for this chat)'}` : 'off'}. It stops at ${opt.keepWarmStopPercent}% of a limit${opt.reservePercent > 0 ? ` less your ${opt.reservePercent}% reserve` : ''}, after ${opt.keepWarmMinutes} min past the cache's lifetime, and at ${opt.keepWarmDailyUsd > 0 ? usd(opt.keepWarmDailyUsd) : 'no cap'} a day.`,
      `This chat: ${w.pings} ping${w.pings === 1 ? '' : 's'}, ${usd(w.usd)}.` + (w.note ? ` Now: ${w.note}.` : ''),
      w.pingUsd !== undefined && w.coldUsd !== undefined
        ? `The next ping would cost about ${usd(w.pingUsd)}; the cold start it avoids about ${usd(w.coldUsd)} more.` +
          (w.returnChance !== undefined ? ` Chance you are back in time, from your own breaks: ${Math.round(w.returnChance * 100)}%.` : '')
        : 'No ping has been weighed in this chat yet.',
      `Today on this device, all sessions: ${f.warmDay.day === dayKey(f.t) ? `${f.warmDay.pings ?? 0} pings, ${usd(f.warmDay.usd ?? 0)}` : 'none'}.`,
    ]
  })

  const isWarmNow = (f: Facts) => cacheState(f.live, f.t).isWarm
  const readingAge = (f: Facts) => {
    const newest = f.live.samples.reduce((at, sample) => Math.max(at, sample.t), 0)

    return newest ? f.t - newest : 0
  }
  topic('cache', 'cache health, reuse, net savings and how sure each figure is', f => [
    ...healthLines(f.live, f.hist),
    ...reuseLines(f.live.cacheLog),
    ...netLines(f.live),
    ...confidenceLines(f.live),
  ])
  topic('timeline', 'what happened to the cache in this chat, on one time axis', f => timelineLines(f.live, f.t))
  topic('switch', 'what changing the model now would cost, with the cache counted', f => switchLines(f.live, isWarmNow(f), ladder().reverse()))
  topic('resets', 'when each limit resets and how much room is left', f => resetLines(f.live.rateLimits, f.t, opt.reservePercent, readingAge(f)))
  topic('untracked', 'whether the account counted usage that was not seen here', f => untrackedLines(f.ratios, f.live.rateLimits, f.hist?.windows ?? {}))
  topic('budgets', 'project budgets this month', f => (f.ownHist ? projectBudgetLines(f.ownHist, opt.projectBudgets) : NO_HISTORY))

  /** What the context comparisons work from: this chat's size, pace and usual turn. */
  const contextFacts = (live: Live, turns: readonly TurnTag[], t: number): ContextFacts => {
    const recent = turns.slice(-20)

    return {
      contextTokens: live.contextTokens ?? 0,
      model: live.model,
      ttl: ttlOf(live),
      isWarm: cacheState(live, t).isWarm,
      growth: growth(turns)?.perTurn ?? 4_000,
      steps: recent.length >= 3 ? Math.max(1, Math.round(recent.reduce((n, x) => n + x.steps, 0) / recent.length)) : 4,
      turns: opt.contextTurns,
      baseTokens: 20_000,
    }
  }
  const MODES: Record<string, string> = {
    off: 'off: nothing is classified or recorded',
    shadow: 'shadow: each prompt is classified and the choice recorded, nothing is changed and nothing is said',
    advise: 'advise: a note says what it would pick; nothing is changed',
    apply: 'apply: the model and effort it picks are used for the turn, within the models and efforts you allowed',
  }
  const routeInput = (f: Facts, prompt: string) =>
    recommend({
      task: classify(prompt),
      model: personModel || f.live.model,
      allowed: routeModels().filter(id => !refused.has(id)),
      effortMin: opt.effortMin,
      effortMax: opt.effortMax,
      contextTokens: f.live.contextTokens ?? 0,
      isWarm: isWarmNow(f),
      ttl: ttlOf(f.live),
      limitPercent: Math.max(0, ...f.live.rateLimits.filter(w => !w.isAwaiting).map(w => w.percentUsed)),
      stopPercent: 100 - opt.reservePercent,
      weights: opt.routeWeights,
      decisions: opt.routeLearning ? f.decisions : [],
      profile: f.profile,
    })
  topic('routing', 'model routing: status, why, history, perf, savings, escalate, hold, resume, reset', f => {
    const word = f.args.trim().toLowerCase()
    if (word === 'why') return lastRoute ? routeLines(lastRoute.route, lastRoute.from) : ['No prompt has been routed in this session yet.']
    if (word === 'history') return historyLines(f.decisions, clock)
    if (word === 'perf') return perfLines(f.decisions)
    if (word === 'savings') return savingsLines(f.decisions)
    if (word === 'escalate') return escalationLines(lastSignals, personModel || f.live.model, f.live.effort, routeModels(), opt.effortMax)

    return [
      `Routing is ${f.prefs.isStopped ? 'held by /usage-stop' : isRouteHeld ? 'held for this chat' : MODES[opt.autopilot]}.`,
      `Allowed models: ${routeModels().length > 0 ? routeModels().map(modelLabel).join(', ') : 'none'}${refused.size > 0 ? ` (not usable here: ${[...refused].map(modelLabel).join(', ')})` : ''}. Effort between ${boundEffort('low', opt.effortMin, opt.effortMax)} and ${boundEffort('max', opt.effortMin, opt.effortMax)}.`,
      `Weights: quality ${opt.routeWeights.quality}, cost ${opt.routeWeights.cost}, speed ${opt.routeWeights.speed}. Learning from your own results: ${opt.routeLearning ? 'on, local' : 'off'}. Subagents: ${subagentModel() ? `${modelLabel(subagentModel())} in apply mode` : 'left as they are'}.`,
      `Recorded decisions: ${f.decisions.length}. /usage-pro routing why | history | perf | savings | escalate | hold | resume | reset`,
      'It classifies with rules on this computer and asks no model. After a failure it only advises: nothing is escalated by itself.',
    ]
  })
  topic('task', 'what routing would pick for a prompt, without sending it: task <prompt>', f =>
    f.args.trim() ? routeLines(routeInput(f, f.args), personModel || f.live.model) : ['Give the prompt to judge: /usage-pro task <prompt>'],
  )
  topic('parallel', 'subagents side by side or one after another: parallel <agents> <k tokens each>', f => {
    const [n = '3', k = '30'] = f.args.trim().split(/\s+/).filter(Boolean)
    const each = Number(k.replace(/k$/i, ''))
    if (!(Number(n) >= 1) || !(each > 0)) return ['Usage: /usage-pro parallel <agents> <thousand tokens each>, for example parallel 4 50.']

    return parallelLines(Number(n), each * 1000, f.live.model, ttlOf(f.live))
  })
  topic('context', 'carry on, compact or hand off: what each costs from here, and how fast the context grows', f => [
    ...waysLines(contextFacts(f.live, f.turns, f.t)),
    ...growthLines(f.turns, f.live.contextTokens ?? 0, f.live.contextWindow, opt.contextBudgetTokens),
    ...efficiencyLines(f.turns, f.live.contextTokens ?? 0, f.live.tokens.output, f.live.steps, f.bloat),
  ])
  topic('contextdiff', 'what changed in the context since it was last measured, and what looks avoidable', f => [...bloatDiff(earlierBloat, f.bloat), ...wasteLines(f.bloat, dismissedWaste)])
  topic('compactions', 'what each compaction of this chat did to its size', f => compactionLines(compactions, f.live.model, ttlOf(f.live)))
  topic('handoffs', 'the handoffs written here, with where each came from and went: handoffs [clear]', f =>
    f.handoffs.length === 0
      ? ['No handoff has been written yet.']
      : [
          ...[...f.handoffs].reverse().slice(0, 15).map(h => `${dayKey(h.at)} ${clock(h.at)} · ${h.project} · ${h.chars} characters · check ${h.score}/100${h.redacted > 0 ? ` · ${h.redacted} redacted` : ''} · from chat ${h.parent.slice(0, 8) || 'unknown'}${h.child ? ` → picked up by ${h.child.slice(0, 8)}` : ' · not picked up yet'}`),
          'The list holds no handoff text: that is in the files under your Claude folder. /usage-pro handoffs clear empties it.',
        ],
  )
  topic('handoff', 'check the handoff that is open: does it say what the next chat needs', () => ['Open a handoff first (/handoff): its check shows in the Handoff pane.'])
  topic('prompt', 'a prompt before it is sent: size, what it leaves open, whether to split it: prompt <text>', f => {
    const text = f.args.trim()
    if (!text) return ['Give the prompt to look at: /usage-pro prompt <text>']
    const size = promptSize(text)
    const task = classify(text)
    const open = clarifyLines(text)
    const turn = contextCost(f.live.contextTokens ?? 0, f.live.model, ttlOf(f.live)).warm * 4
    const worth = preflightWorth(turn, 0.01, task.complexity)

    return [
      `About ${tok(size.tokens)} tokens (${size.words} words, ${size.chars} characters). An estimate from its length: the provider's own count comes with the reply.`,
      `Reads as ${task.kind}, complexity ${task.complexity} of 5.`,
      ...(open.length > 0 ? open.map(q => `Open: ${q}`) : ['Nothing obvious is left open.']),
      ...taskSplitLines(text),
      `A preflight check ${worth.isWorth ? 'is likely worth it' : 'is likely not worth it'}: ${worth.why}.`,
    ]
  })
  topic('preflight', 'how far preflight estimates were off, and how it corrects them: preflight [reset]', f => calibrationLines(f.calibration))
  topic('template', 'prompt templates kept on this computer: template [save <name> <text> | use <name> | delete <name>]', () => [])
  topic('project', "this project's profile: project [model=… effort=… goal=… | clear]", f => profileLines(f.profile, f.project))
  // ---- analytics (round 6): requests, tools, subagents, and a range of the transcripts
  const everyReq = (f: Facts): Req[] => [...f.kept.filter(r => r.s !== sessionKey), ...reqs]
  const zone = (): string => {
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone || 'local time'
    } catch {
      return 'local time'
    }
  }
  const replayEvents = (live: Live): ReplayEvent[] => [
    ...(live.cacheLog ?? [])
      .filter(ev => ev.kind === 'cold' || ev.kind === 'model' || ev.kind === 'ping')
      .map(ev => ({
        at: ev.at,
        text: ev.kind === 'model' ? `model changed to ${modelLabel(ev.model ?? '')}` : ev.kind === 'ping' ? 'keep-warm ping' : `cache written anew (${tok(ev.write)} tokens)`,
      })),
    ...happened,
  ]
  topic('requests', 'the requests kept, newest first: requests [range=… model=… agent=… min=…]', f => explorerLines(everyReq(f), parseFilter(f.args, f.t, ['range', 'model', 'agent', 'min']), agents, opt.requestRetention))
  topic('replay', "this chat's events in order: turns, model changes, cold starts, compactions, handoffs", f => replayLines(f.turns, replayEvents(f.live), sessionAt))
  topic('subagents', 'what the main chat and each kind of subagent came to, and who started whom', () => [...agentLines(reqs, agents), ...(agents.size > 0 ? treeLines(reqs, agents) : [])])
  topic('thinking', 'thinking tokens, where the app reports them', () => {
    const told = [...agents.values()].filter(a => typeof a.thinking === 'number')

    return told.length === 0
      ? ['The app reports thinking tokens for a subagent when it finishes, and none has reported any in this chat. For the main chat it reports no count, so none is shown: nothing is estimated.']
      : [
          ...told.map(a => `${a.type}: ${tok(a.thinking ?? 0)} thinking tokens${a.tokens ? ` of ${tok(a.tokens)} tokens in all` : ''}`),
          'They are part of the output tokens already counted, not on top. The app reports none for the main chat.',
        ]
  })
  topic('tools', 'what each tool took: calls, failures, time, and what its results cost to carry: tools [tool=… range=…]', f => {
    const flt = f.args.trim() ? parseFilter(f.args, f.t, ['range', 'tool']) : undefined

    return flt && flt.errors.length > 0 ? flt.errors : toolLines(toolLog, f.live.model, ttlOf(f.live), opt.contextTurns * 4, flt)
  })
  topic('mcp', 'MCP tools by server', () => mcpLines(toolLog))
  topic('retries', 'calls that look repeated or retried, as suggestions', f => retryLines(toolLog, f.turns))
  topic('efforts', 'turns by effort: cost, time and your ratings', f => effortLines(f.turns, f.decisions))
  topic('models', 'usage, speed and your ratings by model', f => modelLines(f.hist, everyReq(f), f.decisions))
  topic('sessions', 'chats compared: cost, requests, cache reuse', f => sessionLines(f.ownHist))
  topic('projects', 'projects compared, with the ones you mapped folded together: cost, requests, cache reuse', f => [
    ...projectLines(f.ownHist ? { ...f.ownHist, projects: mapRows(f.ownHist.projects, opt.projectMap.map), monthProjects: mapRows(f.ownHist.monthProjects ?? [], opt.projectMap.map) } : null),
    ...sharedProjectLines(f.docs, f.ownHist?.monthProjects ? mappedProjects(f.ownHist.monthProjects, opt.projectMap.map) : {}, f.myId),
    ...opt.projectMap.errors.map(x => `In the setting "Project map": ${x}.`),
  ])
  topic('heatmap', 'when you use it: by hour and weekday, as bars and in words', f => heatLines(f.hist, zone()))
  topic('baseline', 'today against your own usual day', f => baselineLines(f.hist, f.t))
  topic('activity', 'stretches of work per day, from the requests kept', f => activityLines(everyReq(f), f.t))
  topic('latency', 'how long requests and turns take, and how fast output arrives', f => latencyLines(reqs, f.turns))
  topic('success', 'tasks you rated, and the cost per good one', f => successLines(f.decisions, f.turns))
  topic('score', "this chat's efficiency as one figure, with every part shown", f => {
    const prompt = f.live.tokens.input + f.live.tokens.cacheRead + f.live.tokens.cacheWrite
    const groups = new Set<string>()
    let repeats = 0
    for (const u of toolLog) {
      if (groups.has(u.key)) repeats += 1
      groups.add(u.key)
    }
    const usual = usualRequestUsd(f.hist, f.t)
    const perTurn = f.turns.length > 0 ? f.turns.reduce((n, x) => n + x.usd, 0) / f.turns.length : 0
    const steps = f.turns.length > 0 ? f.turns.reduce((n, x) => n + x.steps, 0) / f.turns.length : 0

    return scoreLines({
      hit: prompt > 0 ? f.live.tokens.cacheRead / prompt : 0,
      requests: f.live.steps,
      repeats,
      toolCalls: toolLog.length,
      fails: toolLog.filter(u => !u.ok).length,
      turnUsd: perTurn,
      baselineTurnUsd: usual * steps,
      coldUsd: f.live.misses?.usd ?? 0,
      spentUsd: f.live.ownUsd,
    })
  })
  topic('plugin', "what this plugin's own model calls cost in this chat", f => overheadLines(f.live))
  topic('system', 'the system prompt by section: names and sizes only', f => systemLines(sections, f.live.model, ttlOf(f.live)))
  topic('advise', 'suggestions from what this chat and your history show, the largest saving first', f => {
    const seen = new Set<string>()
    let repeats = 0
    for (const u of toolLog) {
      if (seen.has(u.key)) repeats += 1
      seen.add(u.key)
    }

    return adviceLines({ live: f.live, hist: f.hist, turns: f.turns, now: f.t, ttl: ttlOf(f.live), isKeepWarmOn: chat.keepWarm ?? f.prefs.keepWarm, autopilot: opt.autopilot, monthlyBudget: opt.monthlyBudgetUsd, repeats, toolCalls: toolLog.length, gaps: f.gaps })
  })
  topic('where', 'go on here or in a fresh chat: what each costs from here', f => {
    const steps = f.turns.length >= 3 ? f.turns.reduce((n, x) => n + x.steps, 0) / f.turns.length : 4

    return whereLines(f.live.contextTokens ?? 0, f.live.model, ttlOf(f.live), cacheState(f.live, f.t).isWarm, f.handoffAt ? f.t - f.handoffAt : undefined, 10, steps)
  })
  topic('when', 'start a large task now or after a limit resets: when [percent of a window it takes]', f => {
    const asked = Number(f.args.replace('%', ''))

    return whenLines(f.live.rateLimits, f.t, opt.reservePercent, Number.isFinite(asked) && asked > 0 ? Math.min(100, asked) : 20)
  })
  topic('simulate', 'keep-warm off, always and smart over breaks you name, with nothing sent: simulate 10m 20m 2h', f => {
    const asked = parseGaps(f.args)
    if (asked.errors.length > 0) return asked.errors

    return simulateLines(asked.gaps, f.live.contextTokens ?? 0, f.live.model, ttlOf(f.live), opt.keepWarmMinutes * MINUTE + f.live.ttlMs, 'as you named them')
  })
  topic('backtest', 'the same three policies over the breaks you really took', f =>
    simulateLines(f.gaps, f.live.contextTokens ?? 0, f.live.model, ttlOf(f.live), opt.keepWarmMinutes * MINUTE + f.live.ttlMs, 'your own, as recorded on this computer, at the context this chat has now'),
  )
  topic('rules', 'your own figures and rules, with what each comes to now', f => ruleLines(ownRules.rules, ownMetrics.metrics, scopeOf(f.live, f.hist, f.turns), [...ownMetrics.errors, ...ownRules.errors]))
  topic('progress', 'milestones of the task at hand: progress [set <number> | done [number] | clear]', f => progressLines(progress, f.live.sessionUsd ?? f.live.ownUsd, f.t))
  topic('contextmap', 'what the context is made of, as a map of kinds and their largest parts', f => contextMapLines(f.bloat))
  topic('capabilities', 'what this app offers a plugin here, found out by use', f => [
    ...capabilityLines([
      { name: "The app's own cache clock", state: f.live.hostCache ? 'yes' : f.live.steps > 0 ? 'no' : 'unknown', note: 'without it the cache timer is inferred from your requests, and says so' },
      { name: 'Limits and context size', state: f.live.rateLimits.length > 0 || f.live.contextTokens !== undefined ? 'yes' : 'unknown', note: 'without them the bar shows usage and cost only' },
      { name: 'An account id', state: acctKey ? 'yes' : acctKind ? 'no' : 'unknown', note: `signed in through ${acctKind || 'an unknown way'}; without an id usage is not told apart by account` },
      { name: 'Panes', state: seenCaps.pane === undefined ? 'unknown' : seenCaps.pane ? 'yes' : 'no', note: 'without them /tokens answers with the numbers as text' },
      { name: 'Desktop notifications', state: noticeCfg.canNotify === undefined ? 'unknown' : noticeCfg.canNotify ? 'yes' : 'no', note: 'without them a notice shows in the app only' },
      { name: 'The clipboard', state: seenCaps.copy === undefined ? 'unknown' : seenCaps.copy ? 'yes' : 'no', note: 'without it a handoff goes into the prompt, and no passphrase is suggested' },
      { name: 'A chat id', state: seenCaps.sessionId === undefined ? 'unknown' : seenCaps.sessionId ? 'yes' : 'no', note: 'without it handoffs are not linked to the chats they join' },
      { name: 'Thinking tokens', state: [...agents.values()].some(a => typeof a.thinking === 'number') ? 'yes' : agents.size > 0 ? 'no' : 'unknown', note: 'reported for finished subagents only; never for the main chat' },
      { name: 'A cipher for plugins', state: 'no', note: 'the app offers digests and random bytes; the encryption for sync is written out in this plugin and checked against reference values' },
    ]),
    `${tierLine(opt.resourceProfile, tierNow(), isSteppedDown)} Safe mode: ${isSafe ? 'on' : 'off'}.`,
  ])
  topic('lab', 'experiments that are off unless you name them in the setting "Lab"', () => [
    `duplicates: ${opt.lab.has('duplicates') ? 'on' : 'off'} · says when a prompt looks like one you sent in the last two weeks. Keeps a 32-bit fingerprint and the length of each prompt, never its text. Costs nothing; may be wrong either way.`,
    [...opt.lab].filter(x => x !== 'duplicates').length > 0 ? `Not an experiment, and ignored: ${[...opt.lab].filter(x => x !== 'duplicates').join(', ')}.` : 'An experiment can change or go away between versions. None of them calls a model.',
  ])
  topic('providers', 'Codex and Gemini CLI usage from their logs, ChatGPT, claude.ai and Gemini data exports, and synced third-party usage: providers [codex|gemini|sync|export <path>]', () => [])
  topic('notes', 'what you noted about this project: notes · note add <text> [src=…] · note use · note delete <n>', () => [])
  topic('queue', 'your own task list: queue · queue add [!!] <text> · queue next · queue done <n>', () => [])
  topic('forecast', "a project's next thirty days from its own recent ones: forecast [project]", () => [])
  topic('learning', 'what this plugin learned here, and how to drop it: learning [reset breaks|limits|routing|preflight|prompts|all]', () => [])
  topic('timing', "how long this plugin's own work takes, when you ask it to measure: timing [on|off]", () => [])
  topic('status', 'what is running now: the turn, the cache, keep-warm, the scan, sync, routing', f => {
    const c = cacheState(f.live, f.t)

    return statusLines({
      isTurnRunning: f.live.isTurnRunning,
      cache: !c.hasCache ? 'none yet in this chat' : c.isWarm ? `warm, ${dur(c.leftMs)} left (${f.live.refreshSource === 'host' ? 'the app\'s own clock' : 'inferred from the last request that used it'})` : `cold for ${dur(-c.leftMs)}`,
      keepWarm: f.prefs.isStopped ? 'held by /usage-stop' : (chat.keepWarm ?? f.prefs.keepWarm) ? `on, ${opt.keepWarmMode}${chat.keepWarm !== undefined ? ' (set for this chat)' : ''}, ${f.live.warm.pings} pings so far` : `off${chat.keepWarm === false ? ' (set for this chat)' : ''}`,
      scan: f.hist ? `done ${dur(Math.max(0, f.t - f.hist.scannedAt))} ago, ${f.hist.files} files` : 'still reading',
      sync: f.fleet.target === 'off' ? 'off' : f.fleet.error ? `failing: ${f.fleet.error}` : f.fleet.syncedAt ? `last ${dur(Math.max(0, f.t - f.fleet.syncedAt))} ago through ${f.fleet.target}` : 'not yet in this chat',
      isStopped: f.prefs.isStopped,
      edition: BRAND[asEdition(f.prefs.edition)],
      routing: opt.autopilot === 'off' ? 'off' : `${opt.autopilot}${isRouteHeld ? ', held for this chat' : ''}`,
      heldNotices: notices.filter(n => !n.isShown).length,
    })
  })
  topic('freshness', 'how old each source of the figures is, and whether it is measured, reported, inferred or estimated', f => {
    const newest = f.live.samples.reduce((at, sample) => Math.max(at, sample.t), 0)

    return freshnessLines(
      [
        { name: 'Limits and context size', at: newest, kind: 'reported', note: 'read from the app after each request', staleAfterMs: 10 * MINUTE },
        { name: 'Usage history', at: f.hist?.scannedAt ?? 0, kind: 'measured', note: f.hist ? `from ${f.hist.source ?? 'transcripts'}` : undefined, staleAfterMs: 30 * MINUTE },
        { name: 'Other devices', at: f.fleet.target === 'off' ? 0 : f.fleet.syncedAt, kind: 'reported', note: f.fleet.target === 'off' ? 'sync is off' : 'as each device last published', staleAfterMs: HOUR },
        { name: 'Cache timer', at: f.live.lastRefreshAt, kind: f.live.refreshSource === 'host' ? 'reported' : 'inferred', note: f.live.refreshSource === 'host' ? "the app's own clock" : 'from the last request that read or wrote the cache', staleAfterMs: f.live.ttlMs },
        { name: 'Context measurement', at: f.bloat?.at ?? 0, kind: 'estimated', note: f.bloat ? 'sizes estimated from text length' : 'press Measure in the Context tab', staleAfterMs: 20 * MINUTE },
        { name: 'Prices', at: f.t, kind: 'estimated', note: `list prices from a table inside the plugin${custom.revisions.length > 0 ? `, with ${custom.revisions.length} of your own` : ''}: not looked up online${guessNote(usedModels) ? `. ${guessNote(usedModels)}` : ''}`, staleAfterMs: Infinity },
      ],
      f.t,
    )
  })
  topic('settings', 'the settings you changed, where a value comes from, or a search: settings [word]', f => {
    const values = f.fleet.settings

    return f.args.trim()
      ? settingsLines(manifest, values, f.args)
      : [
          ...settingsLines(manifest, values, ''),
          ...sourceLines([
            { name: 'Edition', value: asEdition(f.prefs.edition), source: f.prefs.edition === opt.edition ? 'the plugin setting' : 'the /edition command' },
            { name: 'Keep-warm', value: (chat.keepWarm ?? f.prefs.keepWarm) ? 'on' : 'off', source: chat.keepWarm !== undefined ? 'this chat' : f.prefs.keepWarm === opt.keepWarm ? 'the plugin setting' : 'a switch in a pane or /keepwarm' },
            { name: 'Preflight', value: f.prefs.preflight, source: f.prefs.preflight === opt.preflight ? 'the plugin setting' : 'a switch in a pane' },
            { name: 'Notices in this chat', value: noticeCfg.isChatQuiet ? 'held back' : 'shown', source: noticeCfg.isChatQuiet ? 'this chat' : 'the plugin setting' },
            { name: 'Routing', value: opt.autopilot === 'off' ? 'off' : isRouteHeld ? 'held' : opt.autopilot, source: isRouteHeld ? 'this chat' : f.profile ? 'the plugin setting, with this project\'s profile' : 'the plugin setting' },
            { name: 'Language', value: lang, source: opt.language === 'auto' ? 'the system (detected)' : 'the plugin setting' },
          ]),
          ...opt.band.errors.map(x => `In the bar's settings: ${x}.`),
        ]
  })
  topic('chat', 'what this chat alone overrides: chat [keepwarm on|off | quiet on|off | reset]', () => [])
  topic('search', 'find a command, report, figure, setting or project by a word: search <word>', f => {
    const all: Findable[] = [
      ...[...COMMANDS, ...PRO_COMMANDS].map(c => ({ kind: 'command', name: `/${c.name}`, text: c.description, go: `/${c.name}` })),
      ...Object.entries(proTopics).map(([key, x]) => ({ kind: 'report', name: key, text: x.about, go: `/usage-pro ${key}` })),
      ...GLOSSARY.map(([key, name, text]) => ({ kind: 'figure', name, text, go: `/usage-help explain ${key}` })),
      ...manifest.map(d => ({ kind: 'setting', name: d.title, text: d.description, go: `/usage-pro settings ${d.key}` })),
      ...(f.ownHist?.projects ?? []).slice(0, 60).map(r => ({ kind: 'project', name: r.label, text: `${usd(r.usd)} over ${r.req} requests`, go: `/usage-pro query project=${r.label.split(/\s+/)[0] ?? r.label}` })),
    ]

    return searchLines(f.args, all)
  })
  topic('sync', 'how each device syncs, what is shared and whether it is encrypted: sync [passphrase | settings [apply]]', () => [])
  topic('devices', 'devices by the groups you set, and those not seen for long', () => [])
  topic('accounts', 'usage by account: accounts · account name <label> · account plan <usd>', () => [])
  topic('storage', 'what this plugin keeps on this computer, and how to trim it', () => [])
  topic('backup', 'everything kept here as one file: backup [save] [texts] [encrypt]', () => [])
  topic('restore', 'bring a backup back, shown before it is done: restore <file> [apply]', () => [])
  topic('query', 'the transcripts over a range: query [range=7d model=opus project=app]', () => [])
  topic('export', 'filtered sums as JSON or CSV, shown before they are saved: export [json|csv] [by=day|model|project] [filters] [names=yes] [save]', () => [])
  topic('report', 'a report to hand on, with only what you choose: report [total models projects days cache] [filters] [names=yes] [save]', () => [])
  topic('dashboard', 'the reports you chose in the setting "Dashboard", one after another', () => [])
  topic('rate', 'rate the last routed turn: rate good | bad', () => ['Rate the last routed turn with /usage-pro rate good or /usage-pro rate bad.'])

  on('command.run', { command: 'usage-pro' }, async ($, e, next) => {
    if (isSteppedBack) return next(e)
    const prefs = await read($, prefsAtom)
    if (asEdition(prefs.edition) !== 'pro') return { text: PRO_ONLY }
    const [asked = '', ...rest] = e.args.trim().split(/\s+/)
    // A report is found whatever its case, and what it does is too: "Queue add" adds.
    const name = asked.toLowerCase()
    const found = proTopics[name === 'account' ? 'accounts' : name === 'note' ? 'notes' : name]
    if (!found) {
      return { text: `**${BRAND.pro} reports** (worked out here, no model is asked)\n\n${bullets(Object.entries(proTopics).map(([key, x]) => `/usage-pro ${key}: ${x.about}`))}` }
    }
    const [own, all, devices, t, live, turns] = await Promise.all([
      read($, historyAtom),
      read($, allHistoryAtom),
      read($, devicesAtom),
      $.clock.now(),
      read($, liveAtom),
      read($, turnCostsAtom),
    ])
    const isEverywhere = devices !== null && devices.target !== 'off' && devices.rows.length > 1 && all !== null
    const warmDay = ((await $.store.get('warm-day')) ?? {}) as Facts['warmDay']
    const ratios = withRatio(await $.store.get(ratiosKey()), '', 0, 0, 0)
    const decisions = asDecisions(await $.store.get('decisions'))
    const cwd = await $.session.cwd().catch(() => '')
    const project = basename(cleanPath(cwd, '')) || 'this folder'
    const profileKey = `profile:${hash(cleanPath(cwd, '').toLowerCase())}`
    const profile = (await $.store.get(profileKey)) as ProjectProfile | undefined
    // A prompt keeps its line breaks: a list of tasks is read by them.
    const words = ['providers', 'prompt', 'template'].includes(name) ? e.args.trim().slice(asked.length).trimStart() : rest.join(' ').trim()
    if (['sync', 'devices', 'accounts', 'account', 'storage', 'backup', 'restore', 'providers', 'notes', 'note', 'queue', 'forecast', 'learning', 'timing'].includes(name)) return { text: act ? await act.fleet(name, words) : STARTING }
    if (name === 'progress' && words) {
      const [verb = '', value = ''] = words.toLowerCase().split(/\s+/)
      const n = Math.round(Number(value))
      if (verb === 'set' && n >= 1 && n <= 100) progress = { total: n, done: 0, startedAt: t, usdAtStart: live.sessionUsd ?? live.ownUsd }
      else if (verb === 'done' && progress && (!value || Number.isFinite(n))) progress = { ...progress, done: Math.min(progress.total, value ? Math.max(0, n) : progress.done + 1) }
      else if (verb === 'clear') progress = undefined
      else return { text: 'Usage: /usage-pro progress set <number of milestones>, /usage-pro progress done [number done so far], /usage-pro progress clear.' }

      return { text: bullets(progressLines(progress, live.sessionUsd ?? live.ownUsd, t)) }
    }
    const bloat = await read($, bloatAtom)
    const kept = asReqs(await $.store.get('reqlog'), opt.requestRetention)
    if (name === 'contextdiff' && /^dismiss\s+\S/i.test(words)) {
      const tag = words.replace(/^dismiss\s+/i, '').replace(/^\[|\]$/g, '').trim()
      if (!/^(again|big):/.test(tag)) return { text: 'Name the tag a hint ends with, for example: /usage-pro contextdiff dismiss big:Read big.json' }
      if (!dismissedWaste.includes(tag) && dismissedWaste.length < 50) dismissedWaste.push(tag)

      return { text: `That hint is not shown again in this chat.` }
    }
    if (name === 'chat') {
      const [what = '', value = ''] = words.toLowerCase().split(/\s+/)
      if (what === 'reset') {
        delete chat.keepWarm
        noticeCfg.isChatQuiet = false
      } else if (what === 'keepwarm' && (value === 'on' || value === 'off')) {
        chat.keepWarm = value === 'on'
      } else if (what === 'quiet' && (value === 'on' || value === 'off')) {
        noticeCfg.isChatQuiet = value === 'on'
      } else if (what) {
        return { text: 'Usage: /usage-pro chat keepwarm on|off, /usage-pro chat quiet on|off, /usage-pro chat reset.' }
      }

      return {
        text: bullets([
          `Keep-warm in this chat: ${chat.keepWarm === undefined ? `as set (${prefs.keepWarm ? 'on' : 'off'})` : chat.keepWarm ? 'on, for this chat only' : 'off, for this chat only'}.${chat.keepWarm && prefs.isStopped ? ' The emergency stop is on, so no ping is sent.' : ''}`,
          `Notices in this chat: ${noticeCfg.isChatQuiet ? 'held back (urgent ones still show; /usage-notices lists the rest)' : 'as set'}.`,
          'These hold for this chat and end with it. /usage-pro chat reset drops them now.',
        ]),
      }
    }
    if (name === 'requests' && /^clear$/i.test(words)) {
      await $.store.delete('reqlog')
      reqs = []
      newReqs = []

      return { text: 'The kept requests are deleted. Your totals come from the transcripts and are unchanged.' }
    }
    if (name === 'query' || name === 'export' || name === 'report') {
      const asked = name === 'export' ? parseExport(words) : { options: undefined, rest: words.replace(/(^|\s)(save|names=yes|names=no)(?=\s|$)/gi, ' '), isSave: /(^|\s)save(\s|$)/i.test(words) }
      const isNamed = /(^|\s)names=yes(\s|$)/i.test(words)
      const picked = name === 'report' ? parseMetrics(asked.rest.split(/\s+/).filter(w => !w.includes('=')).join(' ')) : undefined
      const filter = parseFilter(name === 'report' ? asked.rest.split(/\s+/).filter(w => w.includes('=')).join(' ') : asked.rest, t, ['range', 'model', 'project'])
      if (filter.errors.length > 0) return { text: bullets(filter.errors) }
      if (picked && picked.unknown.length > 0) return { text: `Not a part of the report: ${picked.unknown.join(', ')}. The parts are total, models, projects, days and cache.` }
      const layer = asLayer(await $.store.get(LEGACY_KEY))
      const sum = sumRange(withLegacy(asCache(await $.store.get(SCAN_KEY)), layer?.archives), filter)
      if (name === 'query') return { text: bullets(rangeLines(sum, filter)) }
      if (sum.total.req === 0) return { text: `No usage matches (${filter.label}): nothing to ${name}.` }
      const text = asked.options ? exportText(sum, filter, asked.options, t) : reportText(sum, filter, picked?.metrics ?? [], isNamed, t)
      const ext = asked.options ? asked.options.format : 'md'
      if (asked.isSave) {
        const homeDir = cleanPath((await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME')) ?? '', '')
        const configured = await $.env.get('CLAUDE_CONFIG_DIR')
        // The same folder as every other file this plugin writes: a set but empty variable is no folder, and ~ is the home.
        const path = `${configured ? cleanPath(configured, homeDir) : `${homeDir}/.claude`}/usage-pro/${name}s/${name}-${dayKey(t)}-${hash(text).slice(0, 6)}.${ext}`
        await $.fs.write(path, text)

        return { text: `Saved exactly what the preview shows to ${path}. Nothing was sent anywhere.` }
      }
      const shown = text.length > 2_400 ? `${text.slice(0, 2_400)}\n…(${text.length - 2_400} more characters)` : text
      const names = asked.options?.by === 'project' || picked?.metrics.includes('projects') ? (asked.options?.names || isNamed ? ' Project names are in it as they are on this computer.' : ' Project names are left out: add names=yes to include them.') : ''

      return { text: `**Preview** (${filter.label}; nothing is saved yet)\n\n\`\`\`\n${shown}\n\`\`\`\n\nThis is all the file would hold.${names} Add \`save\` to write it to your Claude folder; nothing is sent anywhere.` }
    }
    const calibration = asCalibration(await $.store.get('preflight-cal'))
    const fleetDocs = act ? await act.docs() : { docs: [], id: '', fleet: { target: 'off', error: '', syncedAt: 0, settings: {} } }
    const handoffs = asHandoffs(await $.store.get('handoffs'))
    const learnedGaps = asGaps(await $.store.get('gaps'))
    const handoffAt = ((await $.store.get(`handoff:${cwd}`)) as { at?: number } | undefined)?.at
    if (name === 'handoffs' && /^clear$/i.test(words)) {
      await $.store.delete('handoffs')

      return { text: 'The list of handoffs is cleared. The handoff files themselves are untouched.' }
    }
    if (name === 'preflight' && /^reset$/i.test(words)) {
      await $.store.delete('preflight-cal')
      // Nor is it taken back in from what other devices share: only what they learn from now on.
      await $.store.set('preflight-cal-from', t)

      return { text: 'What preflight learned from past turns is deleted: its estimates are uncorrected again.' }
    }
    if (name === 'template') {
      const [verb0 = '', key = ''] = words.split(/\s+/)
      const body = words.replace(/^\S+\s+\S+\s*/, '')
      const verb = verb0.toLowerCase()
      const held = ((await $.store.get('templates')) ?? {}) as Record<string, string>
      const names = Object.keys(held)
      if (verb === 'save' && key && body) {
        if (names.length >= 30 && !Object.hasOwn(held, key.toLowerCase())) return { text: 'Thirty templates are kept at most: delete one first.' }
        // A template is the person's own text, kept because they asked; a credential in it is taken out first.
        const clean = redactSecrets(body)
        await $.store.set('templates', { ...held, [key.toLowerCase()]: clean.text.slice(0, 4_000) })

        return { text: `Saved the template "${key.toLowerCase()}".${clean.count > 0 ? ` ${clean.count} likely credential${clean.count === 1 ? ' was' : 's were'} taken out of it.` : ''} /usage-pro template use ${key.toLowerCase()} puts it in the prompt.` }
      }
      if (verb === 'use' && Object.hasOwn(held, key.toLowerCase())) {
        await $.prompt.fill({ text: held[key.toLowerCase()] ?? '', mode: 'replace' })

        return { text: `Put "${key.toLowerCase()}" in the prompt.` }
      }
      if (verb === 'delete' && Object.hasOwn(held, key.toLowerCase())) {
        const { [key.toLowerCase()]: _gone, ...kept } = held
        await $.store.set('templates', kept)

        return { text: `Deleted the template "${key.toLowerCase()}".` }
      }

      return { text: names.length > 0 ? bullets([...names.map(n => `${n}: ${(held[n] ?? '').slice(0, 70)}${(held[n] ?? '').length > 70 ? '…' : ''}`), '/usage-pro template save <name> <text> | use <name> | delete <name>']) : 'No prompt template is saved. /usage-pro template save <name> <text> keeps one on this computer.' }
    }
    // What changes something is done here; what only reports is a topic below.
    if (name === 'rate') {
      const rating = /^(good|bad)$/i.exec(words)?.[1]?.toLowerCase() as 'good' | 'bad' | undefined
      const last = decisions.find(d => d.id === lastRated && d.outcome)
      if (!rating) return { text: 'Rate the last routed turn with /usage-pro rate good or /usage-pro rate bad.' }
      if (!last || !act) return { text: 'There is no finished turn with a routing decision in this chat to rate yet. Routing is off until you set "Routing: mode" (shadow records without changing anything).' }
      await act.keep<Decision[]>('decisions', held => asDecisions(held).map(d => (d.id === last.id ? { ...d, rating } : d)))

      return { text: `Rated ${rating}: the ${last.kind} turn on ${modelLabel(last.outcome?.model ?? last.to)}. Routing counts it for ${last.kind} tasks from now on.` }
    }
    if (name === 'routing' && /^(hold|resume|reset)$/i.test(words)) {
      if (/^reset$/i.test(words)) {
        await $.store.delete('decisions')

        return { text: 'The routing history and what was learned from it are deleted. Routing starts again from its rules.' }
      }
      isRouteHeld = /^hold$/i.test(words)
      if (isRouteHeld) turnRoute = pendingRoute = undefined

      return { text: isRouteHeld ? 'Routing is held for this chat: it records nothing and changes nothing until /usage-pro routing resume.' : 'Routing picks again for this chat.' }
    }
    if (name === 'project' && words) {
      if (/^clear$/i.test(words)) {
        await $.store.delete(profileKey)

        return { text: `The profile of ${project} is removed.` }
      }
      const parsed = parseProfile(words)
      if (Object.keys(parsed.profile).length === 0) return { text: `Nothing understood in "${words.slice(0, 60)}". Use model=haiku|sonnet|opus|fable, effort=low|medium|high|xhigh|max, goal=….` }
      await $.store.set(profileKey, { ...profile, ...parsed.profile })

      return { text: bullets([...profileLines({ ...profile, ...parsed.profile }, project), ...(parsed.errors.length > 0 ? [`Not understood and left out: ${parsed.errors.join(', ')}.`] : [])]) }
    }

    if (name === 'dashboard' && /^auto$/i.test(words)) {
      const hist = isEverywhere ? all : own
      const picks = adaptiveTopics({
        limitPercent: Math.max(0, ...live.rateLimits.map(w => w.percentUsed)),
        coldStarts: live.misses?.count ?? 0,
        contextTokens: live.contextTokens ?? 0,
        contextWindow: live.contextWindow,
        budgetShare: opt.monthlyBudgetUsd > 0 && hist ? hist.month.usd / opt.monthlyBudgetUsd : 0,
        devices: devices?.rows.length ?? 0,
        requests: live.steps,
      })
      const facts: Facts = { args: '', t, hist, ownHist: own, isEverywhere, live, prefs, turns, warmDay, ratios, decisions, profile, project, bloat, calibration, handoffs, kept, docs: fleetDocs.docs, myId: fleetDocs.id, fleet: fleetDocs.fleet, gaps: learnedGaps, handoffAt }
      const parts: string[] = []
      for (const x of picks) {
        const body = x.topic === 'sync' && act ? await act.fleet('sync', '') : bullets(proTopics[x.topic]?.run(facts) ?? [])
        parts.push(`**${x.topic}** (shown because ${x.why})\n${body}`)
      }

      return { text: parts.join('\n\n') }
    }
    if (name === 'dashboard') {
      const chosen = dashboardTopics(opt.dashboard, Object.keys(proTopics).filter(k => !['dashboard', 'query', 'export', 'report', 'template', 'rate', 'handoff', 'chat', 'sync', 'devices', 'accounts', 'storage', 'backup', 'restore', 'search', 'providers', 'notes', 'queue', 'forecast', 'learning', 'timing', 'lab'].includes(k)))
      if (chosen.topics.length === 0) return { text: 'No report is chosen for the dashboard. Name up to eight in the setting "Dashboard", for example: pace, cache, context, score.' }
      const facts: Facts = { args: '', t, hist: isEverywhere ? all : own, ownHist: own, isEverywhere, live, prefs, turns, warmDay, ratios, decisions, profile, project, bloat, calibration, handoffs, kept, docs: fleetDocs.docs, myId: fleetDocs.id, fleet: fleetDocs.fleet, gaps: learnedGaps, handoffAt }
      const parts = chosen.topics.map(k => `**${k}**\n${bullets(proTopics[k]?.run(facts) ?? [])}`)

      return { text: parts.join('\n\n') + (chosen.unknown.length > 0 ? `\n\nNot a report, and left out: ${chosen.unknown.join(', ')}.` : '') }
    }

    return { text: bullets(found.run({ args: words, t, hist: isEverywhere ? all : own, ownHist: own, isEverywhere, live, prefs, turns, warmDay, ratios, decisions, profile, project, bloat, calibration, handoffs, kept, docs: fleetDocs.docs, myId: fleetDocs.id, fleet: fleetDocs.fleet, gaps: learnedGaps, handoffAt })) }
  })

  on('command.run', { command: 'usage-setup' }, async ($, e, next) => {
    if (isSteppedBack) return next(e)
    const [step = '', ...rest] = e.args.trim().split(/\s+/)
    const prefs = await read($, prefsAtom)
    if (step === 'skip') {
      await $.store.set('setup-done', await $.clock.now())

      return { text: 'Setup closed. Nothing was changed. /usage-setup opens it again whenever you like.' }
    }
    if (step === 'quick' && rest.length > 0) {
      const choice = parseSetup(rest.join(' '))
      if (choice.errors.length > 0) return { text: bullets(choice.errors) }
      const done: string[] = []
      if (choice.edition && act) {
        const asked = asEdition(choice.edition)
        if (FIXED_EDITION && asked !== FIXED_EDITION) {
          done.push(`this plugin is ${BRAND[FIXED_EDITION]} and stays it: ${BRAND[asked]} is a plugin of its own (${PUBLISHED[asked]})`)
        } else {
          if (!FIXED_EDITION) await act.setEdition(asked)
          done.push(`${BRAND[asked]} is running`)
        }
      }
      if (choice.budget !== undefined) {
        const r = await $.config.set({ key: `${$.plugin.name}.monthlyBudgetUsd`, value: choice.budget }).catch(() => ({ deny: 'failed' }))
        done.push('deny' in r && r.deny ? 'the monthly budget could not be set from here: set "Monthly budget" in the plugin settings' : choice.budget > 0 ? `the monthly budget is ${usd(choice.budget)} (a warning, never a block)` : 'no monthly budget is set')
      }
      await $.store.set('setup-done', await $.clock.now())

      return { text: `Done: ${done.join('; ')}. /usage-setup advanced shows what else there is; nothing else was turned on.` }
    }

    return { text: bullets(setupLines(step, asEdition(prefs.edition), opt.monthlyBudgetUsd, FIXED_EDITION !== undefined)) }
  })

  on('command.run', { command: 'usage-profile' }, async ($, e, next) => {
    if (isSteppedBack) return next(e)
    if (!has(asEdition((await read($, prefsAtom)).edition), 'profiles')) return { text: PRO_ONLY }

    return { text: act ? await act.profile(e.args) : STARTING }
  })

  on('command.run', { command: 'usage-diagnostics' }, async ($, e, next) => {
    if (isSteppedBack) return next(e)
    if (!has(asEdition((await read($, prefsAtom)).edition), 'diagnostics')) return { text: PRO_ONLY }

    return { text: act ? await act.diagnostics(e.args) : STARTING }
  })

  // ============================================================ drawing

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    const prefs = await read($, prefsAtom)
    if (!prefs.showBand || e.props.hasSurvey || (await read($, pilotAtom))) return next(e)
    const [l, hist, devices, t, allHist] = await Promise.all([
      read($, liveAtom),
      read($, historyAtom),
      read($, devicesAtom),
      read($, nowAtom),
      read($, allHistoryAtom),
    ])

    return bandView(
      $.ui.resolve(e),
      l,
      hist,
      devices,
      t || Date.now(),
      e.props.bodyColumns,
      prefs,
      {
        preflight: () => act?.later(() => act?.preflightFromComposer() ?? Promise.resolve()),
        handoff: () => act?.later(() => act?.startHandoff() ?? Promise.resolve()),
        stats: () => act?.later(() => act?.openStats() ?? Promise.resolve()),
      },
      { ...opt.band, lang, monthlyBudget: monthBudget(allHist ?? hist, opt.monthlyBudgetUsd, opt.budgetRollover).budget, monthUsd: (allHist ?? hist)?.month.usd },
    )
  })

  on('ui.render', { component: 'Pane', requestId: STATS }, async ($, e) => {
    const [l, hist, tab, t, prefs, scanning] = await Promise.all([
      read($, liveAtom),
      read($, historyAtom),
      read($, tabAtom),
      read($, nowAtom),
      read($, prefsAtom),
      read($, scanningAtom),
    ])
    const [bloat, allHist, devices] = await Promise.all([read($, bloatAtom), read($, allHistoryAtom), read($, devicesAtom)])
    const turns = await read($, turnCostsAtom)

    return statsView(
      $.ui.resolve(e),
      {
        live: l,
        hist,
        allHist,
        devices,
        tab,
        now: t || Date.now(),
        columns: e.props.bodyColumns,
        // What is in force in this chat: a switch set for this chat alone outranks the one for everything.
        prefs: chat.keepWarm === undefined ? prefs : { ...prefs, keepWarm: chat.keepWarm },
        lang,
        scanning,
        dailyBudget: opt.dailyBudgetUsd,
        monthlyBudget: monthBudget(allHist ?? hist, opt.monthlyBudgetUsd, opt.budgetRollover).budget,
        keepWarmMinutes: opt.keepWarmMinutes,
        cfg: {
          subscriptionUsd: claudePrice(t || Date.now()),
          planNote: claudeNote(t || Date.now()),
          billingDay: opt.billingDay,
          planPrices: opt.planPrices,
          reservePercent: opt.reservePercent,
          sessionBudgetUsd: opt.sessionBudgetUsd,
          currency: opt.currency,
          carried: monthBudget(allHist ?? hist, opt.monthlyBudgetUsd, opt.budgetRollover).carried,
        },
        bloat,
        turns,
      },
      {
        setTab: key => {
          void update($, tabAtom, () => key)
          if (key === 'context') act?.later(() => act?.measureContext() ?? Promise.resolve())
        },
        measure: () => act?.later(() => act?.measureContext() ?? Promise.resolve()),
        rescan: () => act?.later(() => act?.runScan() ?? Promise.resolve()),
        toggleWarm: () => {
          const wasOn = chat.keepWarm
          delete chat.keepWarm
          void act?.setPrefs(p => ({ ...p, keepWarm: !(wasOn ?? p.keepWarm) }), false, ['keepWarm'])
        },
        cyclePreflight: () =>
          void act?.setPrefs(p => ({
            ...p,
            preflight: ({ prefix: 'always', always: 'auto', auto: 'off' } as Record<string, string>)[p.preflight] ?? 'prefix',
          })),
        handoff: () => act?.later(() => act?.startHandoff() ?? Promise.resolve()),
        sync: () => act?.later(() => act?.sync() ?? Promise.resolve()),
        link: value =>
          act?.later(async () => {
            const done = await act?.link(value)
            if (done) $.ui.toast(done)
          }),
        unlink: () =>
          act?.later(async () => {
            const done = await act?.devices('unlink')
            if (done) $.ui.toast(done)
          }),
        toggleScope: () => void act?.setPrefs(p => ({ ...p, scope: p.scope === 'all' ? 'device' : 'all' })),
        exportCsv: () =>
          act?.later(async () => {
            const done = await act?.exportCsv()
            if (done) $.ui.toast(done)
          }),
      },
    )
  })

  on('ui.render', { component: 'Pane', requestId: PREFLIGHT }, async ($, e) => {
    const ui = $.ui.resolve(e)
    const { Text } = ui
    const [p, l, t] = await Promise.all([read($, preflightAtom), read($, liveAtom), read($, nowAtom)])
    if (!p) return <Text dimColor>No prompt to check. Type one and press Preflight, or start it with ?? and press Enter.</Text>

    return preflightView(ui, p, l, t || Date.now(), {
      send: which => act?.later(() => act?.sendPreflight(which) ?? Promise.resolve()),
      edit: which => act?.later(() => act?.editPreflight(which) ?? Promise.resolve()),
      setEffort: level => void update($, preflightAtom, x => (x ? { ...x, chosenEffort: level } : x)),
      confirm: () => act?.later(() => act?.confirmPreflight() ?? Promise.resolve()),
      cancel: () => act?.later(() => act?.cancelPreflight() ?? Promise.resolve()),
      retry: () => act?.later(() => act?.retryPreflight() ?? Promise.resolve()),
    })
  })

  on('ui.render', { component: 'Pane', requestId: HANDOFF }, async ($, e) => {
    const ui = $.ui.resolve(e)
    const { Text } = ui
    const doc = await read($, handoffAtom)
    if (!doc) return <Text dimColor>No handoff yet. Press Handoff or run /handoff.</Text>
    const surface = e.surface

    return handoffView(ui, doc, {
      continueFresh: () => act?.later(() => act?.continueFresh(surface) ?? Promise.resolve()),
      copy: () => act?.later(() => act?.copyHandoff(surface) ?? Promise.resolve()),
      insert: () => act?.later(() => act?.insertHandoff() ?? Promise.resolve()),
      regenerate: () => act?.later(() => act?.confirmHandoff() ?? Promise.resolve()),
      confirm: () => act?.later(() => act?.confirmHandoff() ?? Promise.resolve()),
      close: () => act?.later(() => act?.closeHandoff() ?? Promise.resolve()),
    })
  })

  // A turn's cost beside its "Baked for 1m 4s" row, matched by the turn's duration.
  on('ui.render', { component: 'TurnDuration' }, async ($, e, next) => {
    if (e.props.waitingFor || isSteppedBack) return next(e)
    const tags = await read($, turnCostsAtom)
    let best: TurnTag | undefined
    for (const tag of tags) {
      const gap = Math.abs(tag.ms - e.props.durationMs)
      if (gap <= 1_500 && (!best || gap < Math.abs(best.ms - e.props.durationMs))) best = tag
    }
    if (!best) return next(e)
    const { Box, Text } = $.ui.resolve(e)
    const row = await next(e)

    return (
      <Box flexDirection="row" columnGap={1}>
        {row}
        <Text dimColor>
          {`· ≈ ${usd(best.usd)} · ${best.steps} req · cache ${Math.round(best.hit * 100)}%` +
            (best.effort ? ` · ${best.effort}` : '')}
        </Text>
      </Box>
    )
  })
}
