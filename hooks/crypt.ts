// Encryption for what leaves this computer through sync and backups.
//
// The app gives a plugin SHA digests and random bytes, and no cipher. So the
// standard constructions are written out here: SHA-256 (FIPS 180-4), HMAC
// (RFC 2104), PBKDF2 (RFC 8018) and ChaCha20-Poly1305 (RFC 8439). The tests
// hold each against values from an independent implementation. Nothing here
// is of this plugin's own design, and nothing here was audited by a third
// party: the documentation says so.

// ------------------------------------------------------------ bytes

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

export function toBase64(bytes: Uint8Array): string {
  let out = ''
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0
    const b = bytes[i + 1] ?? 0
    const c = bytes[i + 2] ?? 0
    out += B64[a >> 2] ?? ''
    out += B64[((a & 3) << 4) | (b >> 4)] ?? ''
    out += i + 1 < bytes.length ? (B64[((b & 15) << 2) | (c >> 6)] ?? '') : '='
    out += i + 2 < bytes.length ? (B64[c & 63] ?? '') : '='
  }

  return out
}

/** The bytes of a base64 text, or nothing where it is not base64. */
export function fromBase64(text: string): Uint8Array | undefined {
  if (text.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) return undefined
  const pad = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0
  const out = new Uint8Array((text.length / 4) * 3 - pad)
  let at = 0
  for (let i = 0; i < text.length; i += 4) {
    const n = (B64.indexOf(text[i] ?? 'A') << 18) | (B64.indexOf(text[i + 1] ?? 'A') << 12) | ((B64.indexOf(text[i + 2] ?? 'A') & 63) << 6) | (B64.indexOf(text[i + 3] ?? 'A') & 63)
    if (at < out.length) out[at++] = (n >> 16) & 255
    if (at < out.length) out[at++] = (n >> 8) & 255
    if (at < out.length) out[at++] = n & 255
  }

  return out
}

export const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text)

export const hex = (bytes: Uint8Array): string => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('')

// ------------------------------------------------------------ SHA-256

// prettier-ignore
const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
])

const INIT = [0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]

const W = new Uint32Array(64)

/** One block of 64 bytes at `at` folded into the state of eight words. */
function compress(state: Uint32Array, block: Uint8Array, at: number): void {
  for (let i = 0; i < 16; i++) {
    const j = at + i * 4
    W[i] = (((block[j] ?? 0) << 24) | ((block[j + 1] ?? 0) << 16) | ((block[j + 2] ?? 0) << 8) | (block[j + 3] ?? 0)) >>> 0
  }
  mix(state)
}

/** The block whose sixteen words stand in `W` folded into the state. */
function mix(state: Uint32Array): void {
  for (let i = 16; i < 64; i++) {
    const x = W[i - 15] ?? 0
    const y = W[i - 2] ?? 0
    const s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3)
    const s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10)
    W[i] = ((W[i - 16] ?? 0) + s0 + (W[i - 7] ?? 0) + s1) >>> 0
  }
  let a = state[0] ?? 0
  let b = state[1] ?? 0
  let c = state[2] ?? 0
  let d = state[3] ?? 0
  let e = state[4] ?? 0
  let f = state[5] ?? 0
  let g = state[6] ?? 0
  let h = state[7] ?? 0
  for (let i = 0; i < 64; i++) {
    const s1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7))
    const t1 = (h + s1 + ((e & f) ^ (~e & g)) + (K[i] ?? 0) + (W[i] ?? 0)) >>> 0
    const s0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10))
    const t2 = (s0 + ((a & b) ^ (a & c) ^ (b & c))) >>> 0
    h = g
    g = f
    f = e
    e = (d + t1) >>> 0
    d = c
    c = b
    b = a
    a = (t1 + t2) >>> 0
  }
  state[0] = ((state[0] ?? 0) + a) >>> 0
  state[1] = ((state[1] ?? 0) + b) >>> 0
  state[2] = ((state[2] ?? 0) + c) >>> 0
  state[3] = ((state[3] ?? 0) + d) >>> 0
  state[4] = ((state[4] ?? 0) + e) >>> 0
  state[5] = ((state[5] ?? 0) + f) >>> 0
  state[6] = ((state[6] ?? 0) + g) >>> 0
  state[7] = ((state[7] ?? 0) + h) >>> 0
}

const words = (state: Uint32Array): Uint8Array => {
  const out = new Uint8Array(32)
  for (let i = 0; i < 8; i++) {
    const w = state[i] ?? 0
    out[i * 4] = w >>> 24
    out[i * 4 + 1] = (w >>> 16) & 255
    out[i * 4 + 2] = (w >>> 8) & 255
    out[i * 4 + 3] = w & 255
  }

  return out
}

/** Finishes a hash whose state has taken `done` bytes in whole blocks, with `tail` still to come. */
function finish(state: Uint32Array, tail: Uint8Array, done: number): Uint8Array {
  const total = done + tail.length
  const padded = new Uint8Array(Math.ceil((tail.length + 9) / 64) * 64)
  padded.set(tail)
  padded[tail.length] = 0x80
  const bits = total * 8
  // A length in bits as 64 bits, high word first: the texts here are far under 2^53 bits.
  const high = Math.floor(bits / 0x100000000)
  const low = bits >>> 0
  const end = padded.length
  padded[end - 8] = (high >>> 24) & 255
  padded[end - 7] = (high >>> 16) & 255
  padded[end - 6] = (high >>> 8) & 255
  padded[end - 5] = high & 255
  padded[end - 4] = low >>> 24
  padded[end - 3] = (low >>> 16) & 255
  padded[end - 2] = (low >>> 8) & 255
  padded[end - 1] = low & 255
  for (let at = 0; at < padded.length; at += 64) compress(state, padded, at)

  return words(state)
}

export function sha256(data: Uint8Array): Uint8Array {
  const state = new Uint32Array(INIT)
  const whole = data.length - (data.length % 64)
  for (let at = 0; at < whole; at += 64) compress(state, data, at)

  return finish(state, data.subarray(whole), whole)
}

// ------------------------------------------------------------ HMAC and PBKDF2

/** The two states every HMAC with this key starts from: the key folded in once, not once per call. */
function hmacStates(key: Uint8Array): { inner: Uint32Array; outer: Uint32Array } {
  const k = new Uint8Array(64)
  k.set(key.length > 64 ? sha256(key) : key)
  const ipad = k.map(b => b ^ 0x36)
  const opad = k.map(b => b ^ 0x5c)
  const inner = new Uint32Array(INIT)
  const outer = new Uint32Array(INIT)
  compress(inner, ipad, 0)
  compress(outer, opad, 0)

  return { inner, outer }
}

function hmacWith(states: { inner: Uint32Array; outer: Uint32Array }, data: Uint8Array): Uint8Array {
  const inner = new Uint32Array(states.inner)
  const whole = data.length - (data.length % 64)
  for (let at = 0; at < whole; at += 64) compress(inner, data, at)
  const digest = finish(inner, data.subarray(whole), 64 + whole)

  return finish(new Uint32Array(states.outer), digest, 64)
}

export function hmac(key: Uint8Array, data: Uint8Array): Uint8Array {
  return hmacWith(hmacStates(key), data)
}

/**
 * The rounds a key is made with, and the fewest and most a file from outside
 * may ask for. Plugins run in an interpreter here: a round takes about 30
 * microseconds, a hundred times what native code takes, so the 600,000 rounds
 * recommended for this function would hold every hook up for a quarter of a
 * minute. With 20,000 a key takes about half a second, and the strength has
 * to come from the passphrase: `passphraseFrom` makes one of 62 bits.
 */
export const KDF_MIN = 10_000
export const KDF_MAX = 100_000
export const KDF_ROUNDS = 20_000

/**
 * PBKDF2 with HMAC-SHA-256, for a key of 32 bytes: one block of the function.
 *
 * After the first round every HMAC is over 32 bytes, so each is two
 * compressions on words that are already in place: the loop allocates nothing.
 * Between two rounds nothing is held in the shared word buffer, so a `pause`
 * there is safe.
 */
export async function pbkdf2(password: Uint8Array, salt: Uint8Array, rounds: number, pause?: () => Promise<unknown>): Promise<Uint8Array> {
  const states = hmacStates(password)
  const first = new Uint8Array(salt.length + 4)
  first.set(salt)
  first[salt.length + 3] = 1
  const start = hmacWith(states, first)
  const u = new Uint32Array(8)
  for (let i = 0; i < 8; i++) u[i] = (((start[i * 4] ?? 0) << 24) | ((start[i * 4 + 1] ?? 0) << 16) | ((start[i * 4 + 2] ?? 0) << 8) | (start[i * 4 + 3] ?? 0)) >>> 0
  const out = new Uint32Array(u)
  const state = new Uint32Array(8)
  for (let round = 1; round < rounds; round++) {
    // Every thousand rounds the other hooks get their turn: a key in the making holds nothing else up.
    if (pause && round % 1_000 === 0) await pause()
    // Inner: the key's block, then these 32 bytes, the end mark and the length of 96 bytes in bits.
    for (let i = 0; i < 8; i++) W[i] = u[i] ?? 0
    W[8] = 0x80000000
    for (let i = 9; i < 15; i++) W[i] = 0
    W[15] = 768
    state.set(states.inner)
    mix(state)
    // Outer: the same again over the inner digest.
    for (let i = 0; i < 8; i++) W[i] = state[i] ?? 0
    W[8] = 0x80000000
    for (let i = 9; i < 15; i++) W[i] = 0
    W[15] = 768
    state.set(states.outer)
    mix(state)
    for (let i = 0; i < 8; i++) {
      u[i] = state[i] ?? 0
      out[i] = ((out[i] ?? 0) ^ (state[i] ?? 0)) >>> 0
    }
  }

  return words(out)
}

// ------------------------------------------------------------ ChaCha20

const rotl = (x: number, n: number): number => ((x << n) | (x >>> (32 - n))) >>> 0

function quarter(s: Uint32Array, a: number, b: number, c: number, d: number): void {
  s[a] = ((s[a] ?? 0) + (s[b] ?? 0)) >>> 0
  s[d] = rotl((s[d] ?? 0) ^ (s[a] ?? 0), 16)
  s[c] = ((s[c] ?? 0) + (s[d] ?? 0)) >>> 0
  s[b] = rotl((s[b] ?? 0) ^ (s[c] ?? 0), 12)
  s[a] = ((s[a] ?? 0) + (s[b] ?? 0)) >>> 0
  s[d] = rotl((s[d] ?? 0) ^ (s[a] ?? 0), 8)
  s[c] = ((s[c] ?? 0) + (s[d] ?? 0)) >>> 0
  s[b] = rotl((s[b] ?? 0) ^ (s[c] ?? 0), 7)
}

const le32 = (b: Uint8Array, at: number): number => ((b[at] ?? 0) | ((b[at + 1] ?? 0) << 8) | ((b[at + 2] ?? 0) << 16) | ((b[at + 3] ?? 0) << 24)) >>> 0

/** One block of 64 bytes of the key stream, for a key of 32 bytes, a counter and a nonce of 12 bytes. */
function block(key: Uint8Array, counter: number, nonce: Uint8Array): Uint8Array {
  const init = new Uint32Array(16)
  init[0] = 0x61707865
  init[1] = 0x3320646e
  init[2] = 0x79622d32
  init[3] = 0x6b206574
  for (let i = 0; i < 8; i++) init[4 + i] = le32(key, i * 4)
  init[12] = counter >>> 0
  for (let i = 0; i < 3; i++) init[13 + i] = le32(nonce, i * 4)
  const s = new Uint32Array(init)
  for (let round = 0; round < 10; round++) {
    quarter(s, 0, 4, 8, 12)
    quarter(s, 1, 5, 9, 13)
    quarter(s, 2, 6, 10, 14)
    quarter(s, 3, 7, 11, 15)
    quarter(s, 0, 5, 10, 15)
    quarter(s, 1, 6, 11, 12)
    quarter(s, 2, 7, 8, 13)
    quarter(s, 3, 4, 9, 14)
  }
  const out = new Uint8Array(64)
  for (let i = 0; i < 16; i++) {
    const w = ((s[i] ?? 0) + (init[i] ?? 0)) >>> 0
    out[i * 4] = w & 255
    out[i * 4 + 1] = (w >>> 8) & 255
    out[i * 4 + 2] = (w >>> 16) & 255
    out[i * 4 + 3] = w >>> 24
  }

  return out
}

/** The text with the key stream over it, from block `counter` on: the same call encrypts and decrypts. */
export function chacha20(key: Uint8Array, counter: number, nonce: Uint8Array, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(data.length)
  for (let at = 0; at < data.length; at += 64) {
    const stream = block(key, counter + at / 64, nonce)
    const n = Math.min(64, data.length - at)
    for (let i = 0; i < n; i++) out[at + i] = (data[at + i] ?? 0) ^ (stream[i] ?? 0)
  }

  return out
}

// ------------------------------------------------------------ Poly1305

const P = (1n << 130n) - 5n
const MASK = (1n << 128n) - 1n

const leBig = (b: Uint8Array, at: number, n: number): bigint => {
  let x = 0n
  for (let i = n - 1; i >= 0; i--) x = (x << 8n) | BigInt(b[at + i] ?? 0)

  return x
}

/** The tag of 16 bytes over a message, with a key of 32 bytes that is used once. */
export function poly1305(key: Uint8Array, message: Uint8Array): Uint8Array {
  const r = leBig(key, 0, 16) & 0x0ffffffc0ffffffc0ffffffc0fffffffn
  const s = leBig(key, 16, 16)
  let acc = 0n
  for (let at = 0; at < message.length; at += 16) {
    const n = Math.min(16, message.length - at)
    acc = ((acc + leBig(message, at, n) + (1n << BigInt(8 * n))) * r) % P
  }
  let tag = (acc + s) & MASK
  const out = new Uint8Array(16)
  for (let i = 0; i < 16; i++) {
    out[i] = Number(tag & 255n)
    tag >>= 8n
  }

  return out
}

// ------------------------------------------------------------ the two together (RFC 8439, section 2.8)

function macData(aad: Uint8Array, sealed: Uint8Array): Uint8Array {
  const pad = (n: number) => (16 - (n % 16)) % 16
  const out = new Uint8Array(aad.length + pad(aad.length) + sealed.length + pad(sealed.length) + 16)
  out.set(aad)
  const at = aad.length + pad(aad.length)
  out.set(sealed, at)
  const lens = at + sealed.length + pad(sealed.length)
  // Both lengths as 64 bits, low byte first; neither comes near 2^32 here.
  for (let i = 0; i < 4; i++) {
    out[lens + i] = (aad.length >>> (8 * i)) & 255
    out[lens + 8 + i] = (sealed.length >>> (8 * i)) & 255
  }

  return out
}

/** Encrypts and signs: the ciphertext with its tag of 16 bytes behind it. A nonce is used once per key. */
export function seal(key: Uint8Array, nonce: Uint8Array, plain: Uint8Array, aad: Uint8Array): Uint8Array {
  const cipher = chacha20(key, 1, nonce, plain)
  const tag = poly1305(block(key, 0, nonce).subarray(0, 32), macData(aad, cipher))
  const out = new Uint8Array(cipher.length + 16)
  out.set(cipher)
  out.set(tag, cipher.length)

  return out
}

/** Checks the tag, then decrypts. Nothing comes back where the key, the nonce, the text or what it was bound to differs. */
export function open(key: Uint8Array, nonce: Uint8Array, sealed: Uint8Array, aad: Uint8Array): Uint8Array | undefined {
  if (sealed.length < 16 || key.length !== 32 || nonce.length !== 12) return undefined
  const cipher = sealed.subarray(0, sealed.length - 16)
  const tag = poly1305(block(key, 0, nonce).subarray(0, 32), macData(aad, cipher))
  // Every byte is compared, whatever the first difference: the time taken tells nothing of where it is.
  let diff = 0
  for (let i = 0; i < 16; i++) diff |= (tag[i] ?? 0) ^ (sealed[cipher.length + i] ?? 0)
  if (diff !== 0) return undefined

  return chacha20(key, 1, nonce, cipher)
}

// ------------------------------------------------------------ an envelope

/** What an encrypted file holds in the clear: whose it is and how its key is made. Nothing of its content. */
export type Envelope = { v: 1; id: string; enc: 'chacha20-poly1305'; kdf: 'pbkdf2-sha256'; iter: number; salt: string; nonce: string; data: string }

/** Reads an envelope from outside, or nothing where it is not one or asks for more work than a key may take. */
export function asEnvelope(text: string): Envelope | undefined {
  let e: Partial<Envelope>
  try {
    e = JSON.parse(text) as Partial<Envelope>
  } catch {
    return undefined
  }
  if (typeof e !== 'object' || e === null || e.v !== 1 || e.enc !== 'chacha20-poly1305' || e.kdf !== 'pbkdf2-sha256') return undefined
  if (typeof e.id !== 'string' || !/^[\w.-]{1,80}$/.test(e.id)) return undefined
  if (typeof e.iter !== 'number' || !Number.isInteger(e.iter) || e.iter < KDF_MIN || e.iter > KDF_MAX) return undefined
  if (typeof e.salt !== 'string' || typeof e.nonce !== 'string' || typeof e.data !== 'string') return undefined
  const salt = fromBase64(e.salt)
  const nonce = fromBase64(e.nonce)
  if (!salt || salt.length < 8 || salt.length > 64 || !nonce || nonce.length !== 12 || fromBase64(e.data) === undefined) return undefined

  return { v: 1, id: e.id, enc: e.enc, kdf: e.kdf, iter: e.iter, salt: e.salt, nonce: e.nonce, data: e.data }
}

/** A key made from a passphrase, with what it was made from: a reader makes the same from the envelope. */
export type Key = { key: Uint8Array; salt: string; iter: number }

export async function makeKey(passphrase: string, salt: Uint8Array, iter: number = KDF_ROUNDS, pause?: () => Promise<unknown>): Promise<Key> {
  return { key: await pbkdf2(utf8(passphrase.normalize('NFKC')), salt, iter, pause), salt: toBase64(salt), iter }
}

/** What a file is bound to: one written for a device does not open as another's, nor a backup as a device file. */
const bound = (purpose: string, id: string): Uint8Array => utf8(`usage-pro:${purpose}:1:${id}`)

export function sealText(text: string, purpose: string, id: string, key: Key, nonce: Uint8Array): string {
  const env: Envelope = { v: 1, id, enc: 'chacha20-poly1305', kdf: 'pbkdf2-sha256', iter: key.iter, salt: key.salt, nonce: toBase64(nonce), data: toBase64(seal(key.key, nonce, utf8(text), bound(purpose, id))) }

  return JSON.stringify(env)
}

export function openText(env: Envelope, purpose: string, key: Uint8Array): string | undefined {
  const nonce = fromBase64(env.nonce)
  const data = fromBase64(env.data)
  if (!nonce || !data) return undefined
  const plain = open(key, nonce, data, bound(purpose, env.id))

  return plain ? new TextDecoder().decode(plain) : undefined
}

/**
 * The keys of one session: a passphrase gives one key per salt, made once and
 * kept in memory only. At most twelve are made, so a folder full of files
 * with salts of their own cannot keep a session busy.
 */
export function keyRing(passphrase: string, pause?: () => Promise<unknown>) {
  const keys = new Map<string, Promise<Uint8Array>>()

  return {
    has: passphrase !== '',
    /** Forgets the keys of files that are gone, so a long session's ring does not fill with them for good. */
    keep(ids: ReadonlySet<string>): void {
      for (const id of [...keys.keys()]) if (!ids.has(id)) keys.delete(id)
    },
    /** `isOwn`: this device's own key, which is made even where the limit on other devices' keys is met. */
    async for(saltText: string, iter: number, isOwn = false): Promise<Uint8Array | undefined> {
      if (!passphrase) return undefined
      const id = `${iter}:${saltText}`
      const held = keys.get(id)
      if (held) return held
      const salt = fromBase64(saltText)
      if (!salt || iter < KDF_MIN || iter > KDF_MAX || (keys.size >= 12 && !isOwn)) return undefined
      const made = pbkdf2(utf8(passphrase.normalize('NFKC')), salt, iter, pause)
      keys.set(id, made)

      return made
    },
  }
}

export type KeyRing = ReturnType<typeof keyRing>

const WORDS = 'able acid aged also area army away baby back ball band bank base bath bear beat been beer bell belt best bill bird blow blue boat body bomb bond bone book boom born boss both bowl bulk burn bush busy call calm came camp card care case cash cast cell chat chip city club coal coat code cold come cook cool cope copy core cost crew crop dark data date dawn days dead deal dean dear debt deep deny desk dial diet disc disk does done door dose down draw drew drop drug dual duke dust duty each earn ease east easy edge else even ever evil exit face fact fail fair fall farm fast fate fear feed feel feet fell felt file fill film find fine fire firm fish five flat flow food foot ford form fort four free from fuel full fund gain game gate gave gear gene gift girl give glad goal goes gold golf gone good gray grew grey grow gulf hair half hall hand hang hard harm hate have head hear heat held hell help here hero high hill hire hold hole holy home hope host hour huge hung hunt hurt idea inch into iron item jack jane jean john join jump jury just keen keep kent kept kick kill kind king knee knew know lack lady laid lake land lane last late lead left less life lift like line link list live load loan lock logo long look lord lose loss lost love luck made mail main make male many mark mass matt meal mean meat meet menu mere mike mile milk mill mind mine miss mode mood moon more most move much must name navy near neck need news next nice nick nine none nose note okay once only onto open oral over pace pack page paid pain pair palm park part pass past path peak pick pink pipe plan play plot plug plus poll pool poor port post pull pure push race rail rain rank rare rate read real rear rely rent rest rice rich ride ring rise risk road rock role roll roof room root rose rule rush ruth safe said sake sale salt same sand save seat seed seek seem seen self sell send sent sept ship shop shot show shut sick side sign site size skin slip slow snow soft soil sold sole some song soon sort soul spot star stay step stop such suit sure take tale talk tall tank tape task team tech tell tend term test text than that them then they thin this thus till time tiny told toll tone tony took tool tour town tree trip true tune turn twin type unit upon used user vary vast very vice view vote wage wait wake walk wall want ward warm wash wave ways weak wear week well went were west what when whom wide wife wild will wind wine wing wire wise wish with wood word wore work yard yeah year your zero zone'.split(' ')

/**
 * A passphrase to share between your devices: words picked with the app's
 * random bytes, evenly (a byte that would favour some words is drawn again).
 */
export function passphraseFrom(random: (n: number) => Uint8Array, count = 7): string {
  const out: string[] = []
  const limit = 65_536 - (65_536 % WORDS.length)
  while (out.length < count) {
    const b = random(2)
    const n = ((b[0] ?? 0) << 8) | (b[1] ?? 0)
    if (n < limit) out.push(WORDS[n % WORDS.length] ?? '')
  }

  return out.join('-')
}

/** How many bits of guessing a passphrase of `count` words takes. */
export const passphraseBits = (count: number): number => Math.floor(count * Math.log2(WORDS.length))

/** Whether a passphrase is long enough to carry the encryption by itself, as it has to here. */
export const isStrong = (passphrase: string): boolean => passphrase.length >= 20 || passphrase.split(/[-\s]+/).filter(Boolean).length >= 6
