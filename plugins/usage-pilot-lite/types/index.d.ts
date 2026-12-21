export type LimitWindow = {
  kind: string
  percentUsed: number
  resetsAt?: string
  /**
   * The window has reset and no request has read the new figure yet: `percentUsed`
   * says nothing then, and nothing is forecast from it.
   */
  isAwaiting?: boolean
  /** The last real reading before that reset, for the note beside the wait. */
  lastPercent?: number
}

/** One reading of a rate-limit window, kept to work out the burn rate. */
export type LimitSample = { t: number; kind: string; pct: number; resetsAt?: string }

export type TokenCounts = {
  input: number
  output: number
  cacheRead: number
  cacheWrite: number
}

export type TurnCost = TokenCounts & { usd: number; steps: number; ms: number }

export type CacheMiss = {
  at: number
  tokens: number
  extraUsd: number
  idleMs: number
  /** The likely reason, from what was seen: `expired`, `model`, `compaction`, `effort`, `resumed` or `unknown`. */
  cause?: string
}

/** One thing that happened to the cache: a request by how much of its prompt was reused, a ping, or a model change. */
export type CacheEvent = { at: number; kind: 'full' | 'partial' | 'cold' | 'none' | 'ping' | 'model'; read: number; write: number; model?: string }

/** What this plugin's own model calls cost, apart from the person's usage: counted once, where each is made. */
export type Overhead = { helperCalls: number; helperUsd: number; handoffs: number; handoffUsd: number }

export type WarmStats = {
  pings: number
  usd: number
  lastAt: number
  note?: string
  /** What the next ping would cost and what a cold start would, as the policy last worked them out. */
  pingUsd?: number
  coldUsd?: number
  /** The chance of a return in time the policy last worked out, 0 to 1. */
  returnChance?: number
}

/** What the app itself reports of the prompt cache: measured, where the plugin's own clock is inferred. */
export type HostCache = {
  isWarm: boolean
  expiresAt?: number
  ttl: '5m' | '1h'
  /** The app's own reading of why the latest request missed the cache. */
  causes?: string[]
  recacheTokens?: number
  at: number
}

export type Live = {
  model: string
  effort?: string
  contextTokens?: number
  contextWindow: number
  contextPercent?: number
  rateLimits: LimitWindow[]
  samples: LimitSample[]
  /** The engine's own session total, as /cost shows it. */
  sessionUsd?: number
  /** This mod's own count from every request it saw (main thread and subagents). */
  ownUsd: number
  tokens: TokenCounts
  steps: number
  agentsUsd: number
  agentSteps: number
  /**
   * When the cache was last read or written, as a request's usage said (or a keep-warm ping's): the cache's clock.
   * A reply that touched no cache does not move it.
   */
  lastRefreshAt: number
  /** `observed`: a request of this chat said so. `resumed`: taken from the transcript of a chat picked up again. */
  refreshSource?: 'observed' | 'resumed' | 'host'
  hostCache?: HostCache
  ttlMs: number
  ttlLabel: string
  ttlSource: string
  isTurnRunning: boolean
  turnStartedAt: number
  lastTurnEndAt: number
  lastTurn?: TurnCost
  lastMiss?: CacheMiss
  /** Every cold start this chat paid for: how many, and their extra cost over a cache read. */
  misses?: { count: number; usd: number }
  /** The latest cold starts, oldest first, each with its likely cause. */
  missLog?: CacheMiss[]
  /** What reading from the cache saved, summed request by request at each request's own model. */
  savedUsd: number
  /** The latest requests and pings as the cache saw them, oldest first. */
  cacheLog?: CacheEvent[]
  overhead: Overhead
  warm: WarmStats
  /** An effort picked in preflight, waiting for the turn of `pendingText`. */
  pendingEffort?: string
  pendingText?: string
  /** The effort this mod applies to the running turn's requests. */
  turnEffort?: string
}

export type Bucket = {
  req: number
  input: number
  output: number
  cacheRead: number
  write5m: number
  write1h: number
  usd: number
  /** What reading from the cache saved over the full input price, in USD. */
  saved: number
  /** What writing to the cache cost over the full input price, in USD; absent where nothing was written. */
  premium?: number
}

export type HistoryRow = Bucket & { key: string; label: string; last?: number }

export type History = {
  scannedAt: number
  files: number
  readFiles: number
  days: HistoryRow[]
  weeks: HistoryRow[]
  months: HistoryRow[]
  models: HistoryRow[]
  projects: HistoryRow[]
  sessions: HistoryRow[]
  hours: HistoryRow[]
  /** The last 30 days by weekday, Monday first. */
  weekdays: HistoryRow[]
  /** The last 30 days by hour of the day, 0 to 23. */
  dayHours: HistoryRow[]
  today: Bucket
  week: Bucket
  /** The week before this one. */
  lastWeek: Bucket
  month: Bucket
  total: Bucket
  windows: Record<string, Bucket>
  ttl1hShare: number
  /** The lifetime the main chat's latest cache write used (subagents left out). */
  ttlRecent?: '1h' | '5m'
  /** `transcripts` (Claude Code's own files), `ledger` (this mod's log, where there are none, as in Cowork) or `devices` (every synced device). */
  source?: string
  /** This month by project. */
  monthProjects?: HistoryRow[]
  /** Where the cost went, by price class, for this month and for all time. */
  split?: Record<'month' | 'total', { input: number; output: number; cacheRead: number; cacheWrite: number }>
  /** The billing period asked for, and what was used in it. */
  period?: { start: number; end: number; usd: number; req: number }
  /** What an import from Usage Pilot added to these figures, if one was made. */
  imported?: { req: number; usd: number; at: number }
  error?: string
}

// ------------------------------------------------------------ devices

/** One writer's usage in a device file: hour rows of [hour, model, req, in, out, read, write5m, write1h, usd x 1e6]. */
export type SyncPart = { at: number; models: string[]; rows: number[][] }

/**
 * What one device publishes to the shared place: token counts, costs, model ids
 * and the device's name. No prompts, paths or project names.
 */
export type DeviceDoc = {
  v: 1
  id: string
  name: string
  kind: string
  os: string
  /** The Usage Pilot version that wrote it. */
  app: string
  at: number
  parts: Record<string, SyncPart>
  /** The parts of writers that went quiet, folded together. */
  base?: { models: string[]; rows: number[][] }
  /** Per folded writer: the last hour its rows were folded up to. */
  folded?: Record<string, number>
  /** Set when the device was removed with /devices forget. */
  gone?: boolean
  /** What a device shares beyond its usage, each part only where its category is turned on there. */
  extra?: DocExtra
}

/**
 * The optional parts of a device file. Numbers, labels the person chose, and
 * settings that hold no secret and no path: never a prompt or a folder name.
 */
export type DocExtra = {
  /** The account the device is signed in to, as a short hash, for telling accounts apart. */
  acct?: string
  /** The provider the usage is from; absent means Anthropic. */
  provider?: string
  /** What keep-warm spent on that device on one day, so a daily cap holds across devices. */
  warm?: { day: string; usd: number }
  /** This month's usage of the projects the person mapped to a shared label, by that label. */
  projects?: Record<string, { usd: number; req: number }>
  /** The settings chosen for sharing, with when they were last changed there. */
  settings?: { at: number; values: Record<string, string | number | boolean> }
  /** What the device learned, as numbers: the lengths of breaks, and preflight estimates with what the turn then cost (`[at, predicted, actual, steps]`). */
  learning?: { gaps: number[]; cal?: number[][] }
  /** What the device's other AI tools used (Codex, Gemini CLI), by provider: hour rows of token counts as their own logs hold them, and the limits last seen. Shown apart from Claude's usage. */
  providers?: Record<string, { at: number; models: string[]; rows: number[][]; limits?: { at: number; primary?: { used: number; minutes: number; resetsAt: number }; secondary?: { used: number; minutes: number; resetsAt: number } } }>
  /** The last sync error the device saw, in a few plain words. */
  err?: string
}

export type DeviceRow = {
  id: string
  name: string
  kind: string
  os: string
  isThis: boolean
  /** The last hour with a request, in ms. */
  last: number
  /** When the device last published. */
  seen: number
  today: Bucket
  /** The last 7 days. */
  week: Bucket
  /** The last 30 days. */
  month: Bucket
  total: Bucket
  /** Its spend inside each rate-limit window running now. */
  windows: Record<string, Bucket>
  /** Cost per day over the last 14 days, oldest first. */
  days: number[]
}

export type Devices = {
  at: number
  /** `off`, `folder` or `gist`. */
  target: string
  /** Where the devices meet, in words for the pane. */
  where: string
  status: 'off' | 'syncing' | 'ok' | 'error'
  error?: string
  /** When the last successful sync finished. */
  syncedAt: number
  /** True where the token or folder was given on this device (the Devices tab, /devices link), not in the plugin's settings. */
  isLinkedHere?: boolean
  /** True in Cowork, which runs in a machine of its own inside the computer. */
  isCowork?: boolean
  rows: DeviceRow[]
  all: { today: Bucket; week: Bucket; month: Bucket; total: Bucket; windows: Record<string, Bucket> }
}

/** This device as the sync names it. */
export type DeviceInfo = {
  id: string
  name: string
  /** `device` (a computer), `cloud` (every cloud session) or `cowork` (Cowork on one computer). */
  kind: string
  os: string
}

// ------------------------------------------------------------ panes

export type PreflightEstimate = {
  context: number
  steps: number
  output: number
  isCold: boolean
  model: string
}

export type Preflight = {
  id: number
  text: string
  /** `confirm`: waiting for the person's yes before the helper model is called. */
  status: 'confirm' | 'thinking' | 'ready' | 'error'
  error?: string
  /** What the check itself will cost, about, shown with the question. */
  askUsd?: number
  complexity?: string
  effort?: string
  effortReason?: string
  plan?: string[]
  improved?: string
  questions?: string[]
  savings?: string
  base?: PreflightEstimate
  chosenEffort: string
  helperUsd?: number
  /** By how much earlier estimates missed, where enough turns say: applied to this one's figures. */
  cal?: { factor: number; confidence: string; n: number }
  /** What the improved prompt changes, word by word. */
  diff?: string[]
}

export type Handoff = {
  /** `confirm`: waiting for the person's yes before the handoff is written. */
  status: 'confirm' | 'writing' | 'ready' | 'error'
  /** What writing it will cost, about, shown with the question. */
  askUsd?: number
  focus?: string
  text?: string
  error?: string
  path?: string
  usd?: number
  at: number
  /** Likely credentials taken out of the text before it was shown or saved. */
  redacted?: number
  /** Whether it says what the next chat needs. */
  quality?: { score: number; missing: string[]; notes: string[] }
}

/** One finished turn's cost, matched to its "Baked for …" row by duration. */
export type TurnTag = { at: number; ms: number; usd: number; steps: number; hit: number; effort?: string; /** The context's size when the turn ended. */ ctx?: number }

export type BloatItem = { label: string; tokens: number; kind: string }

/** What fills this chat's context, by kind and by single item. */
export type Bloat = {
  at: number
  total: number
  messages: number
  kinds: { kind: string; tokens: number; count: number }[]
  items: BloatItem[]
}

export type Prefs = {
  keepWarm: boolean
  preflight: string
  showBand: boolean
  /** Whether the period tabs show `device` (this one) or `all` synced devices. */
  scope: string
  /** `light` or `pro`: which edition runs. */
  edition: string
  /** The emergency stop: while set, nothing here calls a model or the network by itself. */
  isStopped: boolean
}

/** A report shown before it is saved: what the person reads is what the file holds. */
export type Report = { kind: string; title: string; text: string; at: number; path?: string; note?: string }

declare module 'claude-code' {
  interface PluginState {
    'usage-pilot-lite': {
      live: Shaped<Live>
      history: Shaped<History | null>
      allHistory: Shaped<History | null>
      devices: Shaped<Devices | null>
      preflight: Shaped<Preflight | null>
      handoff: Shaped<Handoff | null>
      prefs: Shaped<Prefs>
      turnCosts: Shaped<TurnTag[]>
      bloat: Shaped<Bloat | null>
      report: Shaped<Report | null>
      tab: string
      now: number
      scanning: string
      /** Whether Usage Pilot is still on in this session, so only its bar is drawn. */
      pilotOn: boolean
    }
  }
}
