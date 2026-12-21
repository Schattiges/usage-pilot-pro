// Made by scripts/make-plugins.mjs from hooks/pricing.ts: change it there.
// API list prices in USD per million tokens (Anthropic first-party, Dec 2026).
// Subscription plans are billed flat: these figures are what the same tokens
// would cost on the API, the yardstick this mod calls "theoretical cost".

                     
               
                
                 
                 
              
 

                         
                      
                       
                                 
                                     
                                                                               
                  
                  
                
 

const rate = (input        , output        , read        )        => ({
  input,
  output,
  write5m: input * 1.25,
  write1h: input * 2,
  read,
})

// First match wins. A row holds the versions it names and no other: `opus-5` is not Opus 5.6, nor a
// version still to come (NO_MINOR). Those fall to the current model of their family, marked as a guess.
const NO_MINOR = '(?!-\\d{1,2}(?!\\d))'
const TABLE                                                = [
  // Not a date: claude-fable-5-20260115 would be Fable 5.
  [/fable-5-2(?!\d)|mythos-5-2(?!\d)/, rate(8, 40, 0.2), 'Fable 5.2'],
  [/fable-5-1(?!\d)|mythos-5-1(?!\d)/, rate(10, 50, 0.25), 'Fable 5.1'],
  [new RegExp(`(?:fable|mythos)-5(?!\\d)${NO_MINOR}`), rate(10, 50, 1), 'Fable 5'],
  [/opus-5-6(?!\d)/, rate(4, 20, 0.2), 'Opus 5.6'],
  [/opus-5-5(?!\d)/, rate(4, 20, 0.2), 'Opus 5.5'],
  [/opus-4-[5-9](?!\d)/, rate(5, 25, 0.5), 'Opus 4.5 to 4.8'],
  [new RegExp(`opus-5(?!\\d)${NO_MINOR}`), rate(5, 25, 0.5), 'Opus 5'],
  [/opus-4|opus-3|3-opus/, rate(15, 75, 1.5), 'Opus 4'],
  [/sonnet-5-6(?!\d)/, rate(2, 10, 0.1), 'Sonnet 5.6'],
  [/sonnet-5-5(?!\d)/, rate(2, 10, 0.1), 'Sonnet 5.5'],
  [new RegExp(`sonnet-5(?!\\d)${NO_MINOR}`), rate(2, 10, 0.2), 'Sonnet 5'],
  [/sonnet-4|sonnet-3|3-[57]-sonnet/, rate(3, 15, 0.3), 'Sonnet 4'],
  [/haiku-5-5(?!\d)/, rate(0.1, 0.5, 0.01), 'Haiku 5.5'],
  [/haiku-4-5(?!\d)/, rate(1, 5, 0.1), 'Haiku 4.5'],
  [/haiku-3-5|3-5-haiku/, rate(0.8, 4, 0.08), 'Haiku 3.5'],
  [/3-haiku|haiku-3/, { ...rate(0.25, 1.25, 0.03), write5m: 0.3, write1h: 0.5 }, 'Haiku 3'],
]

                                                          

/** The newest model of each family the table prices, weakest first. A release adds a row above and its id here. */
export const CURRENT                                   = {
  haiku: 'claude-haiku-5-5',
  sonnet: 'claude-sonnet-5-6',
  opus: 'claude-opus-5-6',
  fable: 'claude-fable-5-2',
}
export const FAMILIES = Object.keys(CURRENT)                     
/** The generation before, for an account that cannot use the current one. */
export const PREVIOUS                                            = { sonnet: 'claude-sonnet-5-5', opus: 'claude-opus-5-5' }

export function familyOf(model        )                     {
  const id = model.toLowerCase()

  return FAMILIES.find(f => id.includes(f)) ?? (id.includes('mythos') ? 'fable' : undefined)
}

const rowOf = (id        ) => TABLE.find(([re]) => re.test(id))
const currentRates = (family        )        => rowOf(CURRENT[family])?.[1] ?? rate(4, 20, 0.2)

/** The name an id spells out, for a model the table does not know: claude-opus-6-1-20270301 is "Opus 6.1". */
function spelledOut(id        )                     {
  const m = /claude-([a-z]+)-(\d{1,2})(?!\d)(?:-(\d{1,2})(?!\d))?/.exec(id)
  const name = m?.[1]

  return m && name ? `${name[0]?.toUpperCase()}${name.slice(1)} ${m[2]}${m[3] ? `.${m[3]}` : ''}` : undefined
}

// ------------------------------------------------------------ models newer than the table

const OWN_ID = /^claude-(haiku|sonnet|opus|fable)-(\d{1,2})(?:-(\d{1,2}))?(?:-\d{8})?$/
let newest                         = { ...CURRENT }

const versionOf = (id        )         => {
  const m = OWN_ID.exec(id)

  return m ? Number(m[2]) * 100 + Number(m[3] ?? 0) : -1
}

/** The id of one exact model (claude-opus-5-6), as opposed to a family's name or a fragment. */
export const isModelId = (word        )          => OWN_ID.test(word)

/** Takes note of a model this computer has used: a newer one than the table knows stands for its family from now on. */
export function noteModel(model        )       {
  const id = model.toLowerCase().replace(/\[[^\]]*\]$/, '')
  const family = OWN_ID.exec(id)?.[1]                      
  if (family && versionOf(id) > versionOf(newest[family])) newest = { ...newest, [family]: id }
}

/** Back to the table's own models. */
export function forgetModels()       {
  newest = { ...CURRENT }
}

export const newestOf = (family        )         => newest[family]

/** Says of Claude models that the table has no price for them and what they are priced as; undefined where every price is known. */
export function guessNote(models                  )                     {
  const as = new Map                ()
  for (const model of models) {
    const id = model.toLowerCase()
    if (!spelledOut(id) || !ratesFor(id).isGuess) continue
    as.set(modelLabel(id), modelLabel(CURRENT[familyOf(id) ?? 'opus']))
  }
  if (as.size === 0) return undefined

  return `No list price is known yet for ${[...as].map(([label, like]) => `${label} (counted at ${like} prices)`).join(', ')}, so that cost is a guess. Update the plugin, or set the price in "Custom prices".`
}

// ------------------------------------------------------------ prices of one's own

/** A price the person set: for models whose id holds `match`, from a day on. */
                                                                    

let revisions                      = []

/** Puts the person's own prices in force, newest first. An empty list leaves the built-in table alone. */
export function setCustomRates(list                     )       {
  revisions = [...list].sort((a, b) => b.from - a.from)
}

/**
 * Reads prices a person wrote, as `model=input/output/read[/write5m/write1h][@YYYY-MM-DD]`
 * separated by `;`, in USD per million tokens. What does not parse or makes no
 * sense is left out and named, so a typo never prices anything.
 */
export function parseCustomRates(text        )                                              {
  const out             = []
  const errors           = []
  for (const raw of text.split(/[;\n]+/)) {
    const entry = raw.trim()
    if (!entry) continue
    const m = /^([a-z0-9][a-z0-9.\-]*)\s*=\s*([\d.]+(?:\s*\/\s*[\d.]+){2,4})\s*(?:@\s*(\d{4}-\d{2}-\d{2}))?$/i.exec(entry)
    const n = m ? (m[2] ?? '').split('/').map(x => Number(x.trim())) : []
    const from = m?.[3] ? Date.parse(`${m[3]}T00:00:00`) : 0
    const [input = NaN, output = NaN, read = NaN, write5m = input * 1.25, write1h = input * 2] = n
    if (!m || n.some(x => !Number.isFinite(x) || x < 0 || x > 10_000) || Number.isNaN(from)) {
      errors.push(`"${entry.slice(0, 40)}" is not model=input/output/read[@YYYY-MM-DD]`)
    } else if (read > input) {
      errors.push(`"${entry.slice(0, 40)}": a cache read cannot cost more than fresh input`)
    } else if (n.length === 4) {
      errors.push(`"${entry.slice(0, 40)}": give both cache-write prices or neither`)
    } else {
      out.push({ match: (m[1] ?? '').toLowerCase(), rates: { input, output, read, write5m, write1h }, from })
    }
  }

  return { revisions: out, errors }
}

export function ratesFor(model        , at         = Date.now())                                                                     {
  const id = model.toLowerCase()
  // The most specific name wins ("sonnet-5-5" over "sonnet"), then the newest: the list is newest first.
  let own                      
  for (const r of revisions) {
    if (r.from <= at && id.includes(r.match) && (!own || r.match.length > own.match.length)) own = r
  }
  if (own) return { rates: own.rates, label: rowOf(id)?.[2] ?? spelledOut(id) ?? model, isGuess: false, isCustom: true }
  const known = rowOf(id)
  if (known) return { rates: known[1], label: known[2], isGuess: false }

  // An alias or a model the table does not know is priced as the current one of its family.
  return { rates: currentRates(familyOf(id) ?? 'opus'), label: spelledOut(id) ?? (model || 'unknown'), isGuess: true }
}

export function modelLabel(model        )         {
  return model ? ratesFor(model).label : model
}

/**
 * Models that versions up to 2.0.0-alpha.4 took for an older one, with the rates they were counted at.
 * What a row cost is stored with it, so the rows counted then are set right when they are read.
 */
const MISPRICED                                        = [
  [/opus-5-6(?!\d)/, rate(5, 25, 0.5)],
  [/sonnet-5-6(?!\d)/, rate(2, 10, 0.2)],
]

export const wasMispriced = (model        )          => MISPRICED.some(([re]) => re.test(model.toLowerCase()))

/**
 * The cost, in millionths, that a stored row [time, model, req, in, out, read, write5m, write1h, cost]
 * should hold. Only a cost that is exactly what the wrong rates gave (but for rounding) is changed:
 * one with a price of the person's own, or set right before, stays.
 */
export function rightCost(model        , r                   , at        )         {
  const held = r[8] ?? 0
  const wrong = MISPRICED.find(([re]) => re.test(model.toLowerCase()))?.[1]
  const now = ratesFor(model, at)
  if (!wrong || now.isCustom) return held
  const sum = (x       ) => (r[3] ?? 0) * x.input + (r[4] ?? 0) * x.output + (r[5] ?? 0) * x.read + (r[6] ?? 0) * x.write5m + (r[7] ?? 0) * x.write1h

  return Math.abs(held - sum(wrong)) <= 1 + (r[2] ?? 0) ? Math.round(sum(now.rates)) : held
}

/** A live request's usage with its cache writes split by lifetime, where the API named them. */
export function withWrites                     (
  u                                                                                ,
)    {
  if (u.ephemeral_1h_input_tokens === undefined && u.ephemeral_5m_input_tokens === undefined) return u
  const write1h = Math.min(u.cache_creation_input_tokens, u.ephemeral_1h_input_tokens ?? 0)

  // What neither field names is priced as five minutes, as /cost does.
  return { ...u, write1h, write5m: u.cache_creation_input_tokens - write1h }
}

/** What one request is made of, by price class. */
                                                                                                          

/**
 * What multiplies a request's price beyond its per-token rates: the long-prompt
 * tier and fast mode. Asked by the size of the whole prompt, as the API bills it.
 */
export function modifier(model        , promptTokens        , speed         )         {
  // Claude Haiku 5.5 costs 5x for prompts over 100K tokens, and a Haiku the table does not know is priced as it is.
  const id = model.toLowerCase()
  const tier = promptTokens > 100_000 && id.includes('haiku') && (rowOf(id)?.[2] ?? 'Haiku 5.5') === 'Haiku 5.5' ? 5 : 1

  return tier * (speed === 'fast' ? 2 : 1)
}

/**
 * The one place a price is worked out. A counted request, an estimate of a
 * turn, the cost of a warm or cold context and what the cache saved all come
 * through here, so a tier or a mode changes them all alike. `promptTokens`
 * says how large the whole prompt is where `parts` is only a piece of it.
 */
export function priceOf(parts       , model        , speed         , promptTokens         , at         )         {
  const { rates } = ratesFor(model, at)
  const input = parts.input ?? 0
  const read = parts.read ?? 0
  const write5m = parts.write5m ?? 0
  const write1h = parts.write1h ?? 0
  const sum = input * rates.input + (parts.output ?? 0) * rates.output + read * rates.read + write5m * rates.write5m + write1h * rates.write1h

  return (sum / 1e6) * modifier(model, promptTokens ?? input + read + write5m + write1h, speed)
}

/** Theoretical USD cost of one request's usage. */
export function costOf(u           , model        , ttl              = '5m', at         )         {
  const write1h = u.write1h ?? (ttl === '1h' ? u.cache_creation_input_tokens : 0)
  const write5m = u.write5m ?? Math.max(0, u.cache_creation_input_tokens - write1h)

  return priceOf({ input: u.input_tokens, output: u.output_tokens, read: u.cache_read_input_tokens, write5m, write1h }, model, u.speed, undefined, at)
}

/** What reading `read` tokens from the cache saved over sending them as plain input, in a prompt of `promptTokens`. */
export function savedBy(read        , model        , promptTokens        , speed         )         {
  return Math.max(0, priceOf({ input: read }, model, speed, promptTokens) - priceOf({ read }, model, speed, promptTokens))
}

/** What re-reading `tokens` of context costs, warm (cache read) and cold (cache write). */
export function contextCost(tokens        , model        , ttl             , speed         ) {
  return {
    warm: priceOf({ read: tokens }, model, speed),
    cold: priceOf(ttl === '1h' ? { write1h: tokens } : { write5m: tokens }, model, speed),
  }
}

export const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max']         

// Rough multipliers relative to medium, for estimates only.
const OUTPUT_FACTOR                         = { low: 0.45, medium: 1, high: 1.7, xhigh: 2.4, max: 3.4 }
const STEP_FACTOR                         = { low: 0.8, medium: 1, high: 1.15, xhigh: 1.3, max: 1.5 }

                                                                                                

/**
 * Estimates a turn: every request re-reads the context from the cache and
 * writes what the step added; a cold cache writes the whole context first.
 */
export function estimateTurn(
  base                                                                                    ,
  effort        ,
  ttl             ,
)           {
  const steps = Math.max(1, Math.round(base.steps * (STEP_FACTOR[effort] ?? 1)))
  const output = Math.round(base.output * (OUTPUT_FACTOR[effort] ?? 1))
  const growth = 2_500 // tokens a typical tool step adds (its result plus the call)
  const written = (tokens        )        => (ttl === '1h' ? { write1h: tokens } : { write5m: tokens })
  let usd = priceOf({ output }, base.model, undefined, base.context)
  for (let i = 0; i < steps; i++) {
    const context = base.context + i * growth
    // The first request of a cold cache writes the whole context instead of reading it.
    usd += priceOf(i === 0 && base.isCold ? written(context + growth) : { read: context, ...written(growth) }, base.model, undefined, context + growth)
  }

  return { usd, low: usd * 0.55, high: usd * 1.9, steps, output }
}
