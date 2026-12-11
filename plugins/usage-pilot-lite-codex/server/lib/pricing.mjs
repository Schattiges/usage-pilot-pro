// Made by scripts/make-plugins.mjs from hooks/pricing.ts: change it there.
// API list prices in USD per million tokens (Anthropic first-party, Nov 2026).
// Subscription plans are billed flat: these figures are what the same tokens
// would cost on the API, the yardstick this mod calls "theoretical cost".

                     
               
                
                 
                 
              
 

                         
                      
                       
                                 
                                     
                                                                               
                  
                  
                
 

const rate = (input        , output        , read        )        => ({
  input,
  output,
  write5m: input * 1.25,
  write1h: input * 2,
  read,
})

// First match wins, so a more specific id comes before its family.
const TABLE                                                = [
  // Not a date: claude-fable-5-20260115 would be Fable 5.
  [/fable-5-2(?!\d)|mythos-5-2(?!\d)/, rate(8, 40, 0.2), 'Fable 5.2'],
  [/fable-5-1(?!\d)|mythos-5-1(?!\d)/, rate(10, 50, 0.25), 'Fable 5.1'],
  [/fable-5|mythos-5/, rate(10, 50, 1), 'Fable 5'],
  [/opus-5-5/, rate(4, 20, 0.2), 'Opus 5.5'],
  [/opus-4-[5-9]/, rate(5, 25, 0.5), 'Opus 4.5 to 4.8'],
  [/opus-5/, rate(5, 25, 0.5), 'Opus 5'],
  [/opus-4|opus-3|3-opus/, rate(15, 75, 1.5), 'Opus 4'],
  [/sonnet-5-5/, rate(2, 10, 0.1), 'Sonnet 5.5'],
  [/sonnet-5/, rate(2, 10, 0.2), 'Sonnet 5'],
  [/sonnet-4|sonnet-3|3-[57]-sonnet/, rate(3, 15, 0.3), 'Sonnet 4'],
  [/haiku-5-5/, rate(0.1, 0.5, 0.01), 'Haiku 5.5'],
  [/haiku-4-5/, rate(1, 5, 0.1), 'Haiku 4.5'],
  // A Haiku this table does not know falls to the family row below, marked as a guess.
  [/haiku-3-5|3-5-haiku/, rate(0.8, 4, 0.08), 'Haiku 3.5'],
  [/3-haiku|haiku-3/, { ...rate(0.25, 1.25, 0.03), write5m: 0.3, write1h: 0.5 }, 'Haiku 3'],
]

// An alias or an unknown id falls back to the current model of its family.
const FAMILY                                                = [
  [/fable|mythos/, rate(8, 40, 0.2), 'Fable'],
  [/opus/, rate(4, 20, 0.2), 'Opus'],
  [/sonnet/, rate(2, 10, 0.1), 'Sonnet'],
  [/haiku/, rate(0.1, 0.5, 0.01), 'Haiku'],
]

const FALLBACK = rate(4, 20, 0.2)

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
  if (own) return { rates: own.rates, label: tableLabel(id) ?? model, isGuess: false, isCustom: true }
  for (const [re, rates, label] of TABLE) {
    if (re.test(id)) return { rates, label, isGuess: false }
  }
  for (const [re, rates, label] of FAMILY) {
    if (re.test(id)) return { rates, label, isGuess: true }
  }
  return { rates: FALLBACK, label: model || 'unknown', isGuess: true }
}

function tableLabel(id        )                     {
  return TABLE.find(([re]) => re.test(id))?.[2]
}

export function modelLabel(model        )         {
  const { label, isGuess } = ratesFor(model)
  return isGuess ? model : label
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
  // Claude Haiku 5.5 costs 5x for prompts over 100K tokens.
  const tier = /haiku-5-5/.test(model.toLowerCase()) && promptTokens > 100_000 ? 5 : 1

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
