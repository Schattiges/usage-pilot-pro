// Routing: which model and effort a prompt needs, worked out on this computer
// from the prompt's shape, the cache, the limits and the person's own results.
// It recommends. It changes a request only in the mode the person turned on,
// within the models and efforts they allowed, and never as a reaction to a
// failure: after one it says what could help and leaves the choice with them.

import type { TurnCost } from '../types'
import { dur, usd } from './fmt'
import { contextCost, CURRENT, EFFORTS, FAMILIES, familyOf, isModelId, modelLabel, newestOf, PREVIOUS, priceOf } from './pricing'

export type TaskClass = 'chat' | 'question' | 'edit' | 'debug' | 'build' | 'plan' | 'review' | 'research'

export type Task = { kind: TaskClass; complexity: number; confidence: number; why: string[] }

const KINDS: readonly (readonly [TaskClass, RegExp, number])[] = [
  ['debug', /(?<![\p{L}\p{N}_])(fix|bug|error|exception|crash|stack ?trace|fails?|failing|broken|doesn'?t work|not working|fehler|absturz|geht nicht|funktioniert nicht|kaputt)(?![\p{L}\p{N}_])/iu, 3],
  ['build', /(?<![\p{L}\p{N}_])(implement|build|create|scaffold|add (a |an |the )?(feature|endpoint|page|command|test)|write (a|an|the)|baue|erstelle|implementiere|füge .* hinzu|schreibe)(?![\p{L}\p{N}_])/iu, 4],
  ['plan', /(?<![\p{L}\p{N}_])(plan|design|architecture|architektur|strategy|roadmap|trade-?offs?|konzept|entwurf)(?![\p{L}\p{N}_])/iu, 4],
  ['review', /(?<![\p{L}\p{N}_])(review|audit|critique|check (this|the|my)|prüfe|überprüfe|bewerte|evaluiere)(?![\p{L}\p{N}_])/iu, 3],
  ['research', /(?<![\p{L}\p{N}_])(research|compare|survey|investigate|find out|recherchiere|vergleiche|untersuche)(?![\p{L}\p{N}_])/iu, 3],
  ['edit', /(?<![\p{L}\p{N}_])(refactor|rename|change|edit|update|replace|remove|move|format|ändere|benenne|ersetze|entferne|verschiebe|passe .* an)(?![\p{L}\p{N}_])/iu, 2],
  ['question', /(\?\s*$|(?<![\p{L}\p{N}_])(why|what|how|when|where|which|explain|warum|was|wie|wann|wo|welche|erkläre)(?![\p{L}\p{N}_]))/iu, 2],
]
// Word edges are spelled out: without the u flag \b takes ä and ü for no letter, so "ändere" and "überall" never matched.
const BIG = /(?<![\p{L}\p{N}_])(all|every|entire|whole|across|migrate|rewrite|end-to-end|alle|gesamt|komplett|überall|vollständig)(?![\p{L}\p{N}_])/iu
const SMALL = /(?<![\p{L}\p{N}_])(quick|small|simple|tiny|typo|one-?liner|kurz|klein|einfach|nur)(?![\p{L}\p{N}_])/iu
// Runs are anchored and bounded: one long unbroken line (a hex dump) would otherwise be walked from every position.
const PATHS = /(?<![\w.-])(?:[\w.-]{1,200}[\\/])+[\w.-]{1,200}\.\w{1,6}|(?<![\w-])[\w-]{1,200}\.(?:ts|tsx|js|py|rs|go|java|md|json|ya?ml|css|html|sql)\b/g

/** What kind of task a prompt is and how much it asks for. Rules only: no model is asked. */
export function classify(prompt: string, attachments = 0): Task {
  const text = prompt.trim()
  const why: string[] = []
  if (text.length < 25 && !/[?]/.test(text) && !KINDS.some(([, re]) => re.test(text))) {
    return { kind: 'chat', complexity: 1, confidence: 0.6, why: ['a very short message with no task word'] }
  }
  const hits = KINDS.filter(([, re]) => re.test(text))
  const [kind, , base] = hits[0] ?? (['question', /x/, 2] as const)
  why.push(hits.length > 0 ? `reads as ${kind} (${hits.length} kind of task word${hits.length === 1 ? '' : 's'} found)` : 'no task word found: taken as a question')
  let complexity = base
  const paths = new Set(text.match(PATHS) ?? []).size
  if (text.length > 1_500) {
    complexity += 1
    why.push('a long prompt')
  }
  if (paths + attachments >= 3) {
    complexity += 1
    why.push(`${paths + attachments} files named or attached`)
  }
  if (BIG.test(text)) {
    complexity += 1
    why.push('asks for the whole of something')
  }
  if (SMALL.test(text)) {
    complexity -= 1
    why.push('says it is small')
  }
  if (hits.length > 2) why.push('several kinds of task in one prompt')

  return { kind, complexity: Math.min(5, Math.max(1, complexity)), confidence: hits.length === 0 ? 0.4 : hits.length === 1 ? 0.7 : 0.6, why }
}

// ------------------------------------------------------------ models

/** The newest model of each family that this version knows, weakest first. */
export const LADDER: readonly string[] = FAMILIES.map(f => CURRENT[f])

/** The same with what this computer has used: a model released after this version takes its family's place once it was seen. */
export const ladder = (): string[] => FAMILIES.map(newestOf)

/**
 * The model a word names: a family (haiku, sonnet, opus, fable) is its newest model, a whole id
 * (claude-opus-5-5) that very one. Never a fragment such as "claude" or "5".
 * `refused` are models this account turned out not to have: a family then falls back to the generation before.
 */
export function ladderFor(word: string, refused?: ReadonlySet<string>): string | undefined {
  const w = word.trim().toLowerCase()
  const family = FAMILIES.find(f => f === w)

  if (!family) return isModelId(w) && !refused?.has(w) ? w : undefined

  return [newestOf(family), CURRENT[family], PREVIOUS[family]].find(id => id !== undefined && !refused?.has(id))
}

export function tierOf(model: string): number {
  const id = model.toLowerCase()

  return /haiku/.test(id) ? 0 : /sonnet/.test(id) ? 1 : /opus/.test(id) ? 2 : /fable|mythos/.test(id) ? 3 : 2
}

/** The models a person allowed, from a setting like "sonnet, opus". Empty allows none: routing then only advises to stay. */
export function allowlist(text: string, refused?: ReadonlySet<string>): string[] {
  const ids = text.split(/[,;\s]+/).flatMap(w => ladderFor(w, refused) ?? [])

  return [...new Set(ids)].sort((a, b) => tierOf(a) - tierOf(b))
}

export type Weights = { quality: number; cost: number; speed: number }

export function weights(text: string): Weights {
  const out: Weights = { quality: 1, cost: 1, speed: 1 }
  for (const m of text.matchAll(/(quality|cost|speed)\s*=\s*([\d.]+)/gi)) {
    const n = Number(m[2])
    if (Number.isFinite(n) && n >= 0 && n <= 10) out[(m[1] ?? '').toLowerCase() as keyof Weights] = n
  }

  return out
}

// ------------------------------------------------------------ what was learned

export type Outcome = { usd: number; steps: number; ms: number; model: string; input: number; output: number; read: number; write: number }

export type Decision = {
  id: string
  at: number
  kind: TaskClass
  complexity: number
  confidence: number
  /** The prompt's length. Its text is never kept. */
  chars: number
  from: string
  to: string
  effort: string
  mode: 'shadow' | 'advise' | 'apply'
  applied: boolean
  reasons: string[]
  outcome?: Outcome
  rating?: 'good' | 'bad'
}

export function asDecisions(held: unknown): Decision[] {
  return Array.isArray(held) ? (held as Decision[]).filter(d => d && typeof d.id === 'string' && typeof d.kind === 'string' && Number.isFinite(d.at)).slice(-200) : []
}

export type Perf = { model: string; kind: TaskClass; n: number; good: number; bad: number; usd: number; ms: number }

const median = (xs: number[]): number => {
  const s = [...xs].sort((a, b) => a - b)

  return s[Math.floor(s.length / 2)] ?? 0
}

/** How each model did on each kind of task, from the turns that ran on it. */
export function perf(decisions: readonly Decision[]): Perf[] {
  const groups = new Map<string, Decision[]>()
  for (const d of decisions) {
    if (!d.outcome) continue
    const key = `${modelLabel(d.outcome.model)}|${d.kind}`
    groups.set(key, [...(groups.get(key) ?? []), d])
  }

  return [...groups.entries()].map(([key, list]) => {
    const [model = '', kind = 'question'] = key.split('|')

    return {
      model,
      kind: kind as TaskClass,
      n: list.length,
      good: list.filter(d => d.rating === 'good').length,
      bad: list.filter(d => d.rating === 'bad').length,
      usd: median(list.map(d => d.outcome?.usd ?? 0)),
      ms: median(list.map(d => d.outcome?.ms ?? 0)),
    }
  })
}

export function perfLines(decisions: readonly Decision[]): string[] {
  const rows = perf(decisions).sort((a, b) => b.n - a.n)
  if (rows.length === 0) return ['No finished turn has been recorded yet. Turn routing on (shadow mode records without changing anything) and it fills.']
  const lines = rows.slice(0, 14).map(r => {
    const rated = r.good + r.bad

    return `${r.model} · ${r.kind}: ${r.n} turn${r.n === 1 ? '' : 's'}, median ${usd(r.usd)} and ${dur(r.ms)}` + (rated > 0 ? `, rated good ${r.good} of ${rated}` : ', not rated') + (r.n < 5 ? ' · too few to compare' : '')
  })
  lines.push('Models did not get the same tasks, so this is not a fair race: read a row as what happened, not as which model is better.')

  return lines
}

// ------------------------------------------------------------ the recommendation

export type RouteInput = {
  task: Task
  model: string
  allowed: readonly string[]
  effortMin?: string
  effortMax?: string
  contextTokens: number
  isWarm: boolean
  ttl: '5m' | '1h'
  /** The fullest limit window, in percent, and where the person's stop lies. */
  limitPercent: number
  stopPercent: number
  weights: Weights
  decisions: readonly Decision[]
  /** What the project fixes, if anything. */
  profile?: { model?: string; effort?: string }
  /** A usual turn in this chat: requests and output tokens, for the cost of each way. */
  usual?: { steps: number; output: number }
}

export type Alternative = { model: string; firstUsd: number; turnUsd: number; note: string }

export type Route = { model: string; effort: string; isChange: boolean; reasons: string[]; alternatives: Alternative[]; confidence: number }

/** An effort held inside the person's bounds. */
export function boundEffort(effort: string, min?: string, max?: string): string {
  const at = (x?: string) => EFFORTS.indexOf(x as (typeof EFFORTS)[number])
  const lo = at(min) < 0 ? 0 : at(min)
  const hi = at(max) < 0 ? EFFORTS.length - 1 : Math.max(lo, at(max))

  return EFFORTS[Math.min(hi, Math.max(lo, at(effort) < 0 ? 1 : at(effort)))] ?? 'medium'
}

/** What a usual turn costs on a model: the first request, with the cache as it would be, then the rest warm. */
function turnCost(x: RouteInput, model: string): { first: number; turn: number } {
  const steps = Math.max(1, x.usual?.steps ?? 4)
  const output = x.usual?.output ?? 2_000
  const ctx = contextCost(x.contextTokens, model, x.ttl)
  const isSame = tierOf(model) === tierOf(x.model) && modelLabel(model) === modelLabel(x.model)
  const first = isSame && x.isWarm ? ctx.warm : ctx.cold

  return { first, turn: first + (steps - 1) * ctx.warm + priceOf({ output }, model) }
}

export function recommend(x: RouteInput): Route {
  const reasons: string[] = []
  const here = tierOf(x.model)
  const candidates = x.allowed.length > 0 ? [...x.allowed] : []
  // The tier the task asks for: by its complexity, moved by what the person weighs most.
  let want = [0, 1, 1, 2, 3][x.task.complexity - 1] ?? 1
  reasons.push(`${x.task.kind}, complexity ${x.task.complexity} of 5 (${x.task.why.join('; ')})`)
  // The heaviest of the three decides: "quality=2, cost=1, speed=1" weighs quality above each of the others.
  const { quality, cost, speed } = x.weights
  if (quality > Math.max(cost, speed)) {
    want += 1
    reasons.push('you weigh quality above cost and speed')
  } else if (Math.max(cost, speed) > quality) {
    want -= 1
    reasons.push(x.weights.cost >= x.weights.speed ? 'you weigh cost above the rest' : 'you weigh speed above the rest')
  }
  if (x.limitPercent >= x.stopPercent - 10) {
    want -= 1
    reasons.push(`a usage limit is at ${Math.round(x.limitPercent)}%, near your stop at ${Math.round(x.stopPercent)}%`)
  }
  // The person's own results: a model they rated badly for this kind of task is stepped over.
  const own = perf(x.decisions).filter(p => p.kind === x.task.kind && p.good + p.bad >= 5)
  const poor = new Set(own.filter(p => p.bad / (p.good + p.bad) > 0.4).map(p => p.model))
  want = Math.min(3, Math.max(0, want))

  let pick = x.model
  const fixed = x.profile?.model ? ladderFor(x.profile.model) : undefined
  // The allowed model of the profile's family, where the two name different versions of it.
  const held = fixed && (candidates.find(id => id === fixed) ?? candidates.find(id => familyOf(id) === familyOf(fixed)))
  if (fixed && held) {
    // A profile that names a family is met by any version of it: the chat's own stays, and its cache with it.
    const isMet = !isModelId(x.profile?.model ?? '') && familyOf(x.model) === familyOf(fixed)
    pick = isMet ? x.model : held
    reasons.push(`this project's profile fixes the model to ${modelLabel(pick)}`)
  } else if (x.profile?.model) {
    // A profile outranks the rules, never the list of models routing may use.
    reasons.push(`this project's profile names ${fixed ? modelLabel(fixed) : x.profile.model}, which is not among your allowed models, so the model stays`)
  } else if (candidates.length === 0) {
    reasons.push('no model is allowed for routing (setting "Routing: allowed models"), so the model stays')
  } else {
    const fit = candidates.filter(id => !poor.has(modelLabel(id)))
    const pool = fit.length > 0 ? fit : candidates
    if (fit.length < candidates.length) reasons.push(`your own ratings count against ${[...poor].join(', ')} for ${x.task.kind} tasks`)
    // The weakest allowed model that is strong enough, else the strongest there is.
    pick = pool.find(id => tierOf(id) >= want) ?? pool[pool.length - 1] ?? x.model
    if (tierOf(pick) < here && x.isWarm && x.contextTokens >= 20_000) {
      // Going down means writing the context anew on the cheaper model: it has to pay for itself within a few turns.
      const stay = turnCost(x, x.model)
      const go = turnCost(x, pick)
      const later = turnCost({ ...x, isWarm: true, model: pick }, pick).turn
      const extra = go.turn - stay.turn
      const perTurn = stay.turn - later
      if (extra > 0 && (perTurn <= 0 || extra / perTurn > 3)) {
        reasons.push(`switching to ${modelLabel(pick)} would write the warm context anew (${usd(extra)} more on this turn, ${perTurn > 0 ? `paid back after about ${Math.ceil(extra / perTurn)} turns` : 'never paid back'}), so the model stays`)
        pick = x.model
      } else {
        reasons.push(`${modelLabel(pick)} is enough for this, and the switch pays for itself within about ${Math.max(1, Math.ceil(extra / Math.max(perTurn, 1e-9)))} turn(s)`)
      }
    } else if (tierOf(pick) > here) {
      reasons.push(`the task asks for more than ${modelLabel(x.model)}; ${modelLabel(pick)} is the weakest allowed model that fits`)
    } else if (tierOf(pick) < here) {
      reasons.push(`${modelLabel(pick)} is enough for this`)
    } else {
      pick = x.model
      reasons.push(`${modelLabel(x.model)} fits`)
    }
  }
  const effort = boundEffort(x.profile?.effort ?? ['low', 'medium', 'medium', 'high', 'xhigh'][x.task.complexity - 1] ?? 'medium', x.effortMin, x.effortMax)
  if (x.profile?.effort) reasons.push(`this project's profile fixes the effort to ${effort}`)
  const alternatives = (candidates.length > 0 ? candidates : [x.model]).map(id => {
    const c = turnCost(x, id)
    const isHere = modelLabel(id) === modelLabel(x.model)

    return { model: id, firstUsd: c.first, turnUsd: c.turn, note: isHere ? (x.isWarm ? 'stays warm' : 'cache is cold anyway') : 'context written anew' }
  })

  return { model: pick, effort, isChange: modelLabel(pick) !== modelLabel(x.model), reasons, alternatives, confidence: x.task.confidence }
}

export function routeLines(r: Route, from: string): string[] {
  return [
    r.isChange ? `Suggested: **${modelLabel(r.model)}** at ${r.effort} effort, instead of ${modelLabel(from)}.` : `Suggested: stay on **${modelLabel(from)}**, at ${r.effort} effort.`,
    ...r.reasons.map(x => `Because: ${x}.`),
    `How sure: ${r.confidence >= 0.7 ? 'fairly' : 'not very'} (${Math.round(r.confidence * 100)}%, from rules on the prompt's wording; no model was asked).`,
    ...r.alternatives.map(a => `${modelLabel(a.model)}: about ${usd(a.turnUsd)} for a usual turn, ${usd(a.firstUsd)} of it for the context on the first request (${a.note}).`),
    'Costs are estimates at list prices; a weaker model may need more requests for the same work.',
  ]
}

// ------------------------------------------------------------ after a failure: advice only

/** Signs that the last answer did not do the job. Each is a hint with its source, never a verdict. */
export function failureSignals(prompt: string, last: TurnCost | undefined, recent: readonly Decision[]): string[] {
  const out: string[] = []
  if (/\b(still|again|same (error|problem)|doesn'?t work|not working|didn'?t work|wrong|broke|immer noch|schon wieder|geht nicht|funktioniert nicht|falsch|wieder)\b/i.test(prompt)) {
    out.push('the prompt says the last answer did not work')
  }
  if (last && last.steps >= 25) out.push(`the last turn took ${last.steps} requests`)
  const rated = recent.slice(-3).filter(d => d.rating === 'bad').length
  if (rated >= 2) out.push(`you rated ${rated} of the last 3 turns as bad`)

  return out
}

/** What could help after signs of failure, with what it would cost. Nothing is changed. */
export function escalationLines(signals: readonly string[], model: string, effort: string | undefined, allowed: readonly string[], effortMax?: string): string[] {
  if (signals.length === 0) return ['No sign that the last answers failed.']
  const up = allowed.find(id => tierOf(id) > tierOf(model))
  const harder = boundEffort(EFFORTS[Math.min(EFFORTS.length - 1, EFFORTS.indexOf((effort ?? 'medium') as (typeof EFFORTS)[number]) + 1)] ?? 'high', undefined, effortMax)
  const lines = [`Signs that the last answer did not do it: ${signals.join('; ')}.`]
  if (up) {
    const ratio = priceOf({ output: 1e6 }, up) / Math.max(1e-9, priceOf({ output: 1e6 }, model))
    lines.push(`You could switch to ${modelLabel(up)}: about ${ratio.toFixed(1)}× the price per token, and the context is written anew once.`)
  }
  // Only an effort above the one in use is a raise: a highest allowed effort below it offers none.
  const isHarder = EFFORTS.indexOf(harder as (typeof EFFORTS)[number]) > EFFORTS.indexOf((effort ?? 'medium') as (typeof EFFORTS)[number])
  if (isHarder) lines.push(`Or raise the effort to ${harder}: more thinking per request, more output tokens.`)
  if (!up && !isHarder) lines.push('You are already on the strongest allowed model and effort: a clearer prompt or a fresh chat with a handoff may help more.')
  lines.push('This is advice. Nothing is switched after a failure, in any mode.')

  return lines
}

// ------------------------------------------------------------ what routing saved

export function savingsLines(decisions: readonly Decision[]): string[] {
  const done = decisions.filter(d => d.outcome)
  if (done.length === 0) return ['No routed turn has finished yet.']
  const at = (d: Decision, model: string) => {
    const o = d.outcome
    if (!o) return 0

    // The size of one prompt decides a long-prompt price, not the turn's requests added up.
    return priceOf({ input: o.input, output: o.output, read: o.read, write5m: o.write }, model, undefined, (o.input + o.read + o.write) / Math.max(1, o.steps))
  }
  const sum = (list: Decision[]) => list.reduce((s, d) => s + at(d, d.from) - at(d, d.to), 0)
  const applied = done.filter(d => d.applied && modelLabel(d.to) !== modelLabel(d.from))
  const shadow = done.filter(d => !d.applied && modelLabel(d.to) !== modelLabel(d.from))
  const bad = applied.filter(d => d.rating === 'bad').length

  return [
    `Routing changed the model on ${applied.length} of ${done.length} recorded turns. Against the model each chat was on (the baseline), the same tokens would have cost ${usd(Math.abs(sum(applied)))} ${sum(applied) >= 0 ? 'more' : 'less'}.`,
    shadow.length > 0 ? `On ${shadow.length} more turns it only suggested: following it would have changed the cost by about ${sum(shadow) >= 0 ? '−' : '+'}${usd(Math.abs(sum(shadow)))}.` : 'No suggestion was left unapplied.',
    `Routing's own overhead: none. It classifies with rules on this computer and asks no model.`,
    `Coverage: ${done.length} of ${decisions.length} decisions have an outcome${bad > 0 ? `; ${bad} routed turn${bad === 1 ? ' was' : 's were'} rated bad` : ''}.`,
    'Modeled, not measured: it prices the tokens that were used, and a different model would not have used the same tokens.',
  ]
}

export function historyLines(decisions: readonly Decision[], clock: (t: number) => string): string[] {
  if (decisions.length === 0) return ['No routing decision has been recorded yet.']

  return [...decisions]
    .reverse()
    .slice(0, 15)
    .map(d => {
      const what = modelLabel(d.to) === modelLabel(d.from) ? `stayed on ${modelLabel(d.from)}` : `${modelLabel(d.from)} → ${modelLabel(d.to)}`
      const how = d.applied ? 'applied' : d.mode === 'shadow' ? 'shadow, nothing changed' : 'suggested'
      const out = d.outcome ? ` · ${usd(d.outcome.usd)}, ${d.outcome.steps} requests` : ''

      return `${clock(d.at)} · ${d.kind} ${d.complexity}/5, ${d.chars} characters · ${what} at ${d.effort} (${how})${out}${d.rating ? ` · rated ${d.rating}` : ''}`
    })
}

// ------------------------------------------------------------ parallel or one after another

/** Subagents side by side against one after another: cost, time and how fast a limit fills. */
export function parallelLines(agents: number, tokensEach: number, model: string, ttl: '5m' | '1h'): string[] {
  const n = Math.min(50, Math.max(2, Math.round(agents) || 2))
  const each = contextCost(Math.max(1_000, tokensEach), model, ttl)

  return [
    `${n} subagents with about ${Math.round(tokensEach / 1000)}k tokens of context each, on ${modelLabel(model)}:`,
    `Side by side: each writes its own context once (${usd(each.cold)} × ${n} = ${usd(each.cold * n)}), all at the same moment, so the wait is about that of one. A usage limit fills about ${n}× as fast while they run.`,
    `One after another: the same ${usd(each.cold * n)} for the writes where the tasks share nothing, spread over ${n}× the time. Where they share a prefix that is cached, later ones read it (${usd(each.warm)} instead of ${usd(each.cold)} each).`,
    'So running side by side buys time, not money. It costs more only when the limit is tight, and less never. Estimates at list prices.',
  ]
}

// ------------------------------------------------------------ project profiles

export type ProjectProfile = { model?: string; effort?: string; goal?: string }

/** Reads `model=sonnet effort=high goal=ship the importer`: what is not understood is left out and named. */
export function parseProfile(text: string): { profile: ProjectProfile; errors: string[] } {
  const profile: ProjectProfile = {}
  const errors: string[] = []
  const goal = /\bgoal=(.*)$/i.exec(text)
  if (goal?.[1]?.trim()) profile.goal = goal[1].trim().slice(0, 200)
  for (const m of text.replace(/\bgoal=.*$/i, '').matchAll(/(\w+)=(\S+)/g)) {
    const key = (m[1] ?? '').toLowerCase()
    const value = (m[2] ?? '').toLowerCase()
    if (key === 'model' && ladderFor(value)) profile.model = value
    else if (key === 'effort' && (EFFORTS as readonly string[]).includes(value)) profile.effort = value
    else errors.push(`${key}=${value}`)
  }

  return { profile, errors }
}

export function profileLines(p: ProjectProfile | undefined, project: string): string[] {
  if (!p || Object.keys(p).length === 0) return [`No profile for ${project}. Set one with /usage-pro project model=sonnet effort=high goal=what this project is for.`]

  return [
    `Profile of ${project}: model ${p.model ?? 'not fixed'}, effort ${p.effort ?? 'not fixed'}.` + (p.goal ? ` Goal: ${p.goal}` : ''),
    'Routing keeps to it. /usage-pro project clear removes it.',
  ]
}
