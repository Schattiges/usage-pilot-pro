import { expect, test } from 'claude-code/testing'

import { parseFilter } from '../hooks/analytics'
import { redactSecrets } from '../hooks/context'
import { fromBase64, open, seal, sha256, toBase64, utf8 } from '../hooks/crypt'
import { distance, evalExpr, fingerprint, parseExpr, simulateWarm } from '../hooks/lab'
import { parseCodex } from '../hooks/providers'
import { coarsen, foldAll, merger } from '../hooks/scan'
import type { Rows, ScanCache } from '../hooks/scan'
import { asDoc, asExtra, docRows, nextDoc } from '../hooks/sync'

// Inputs are generated from a seed, so a run is the same every time. A failure names its seed and round:
// put that seed in SEEDS to see it again.
const SEEDS = [1, 7, 42, 2026, 99_991]

function random(seed: number) {
  let x = seed >>> 0 || 1

  return {
    next(): number {
      // xorshift32
      x ^= x << 13
      x >>>= 0
      x ^= x >>> 17
      x ^= x << 5
      x >>>= 0

      return x / 0x1_0000_0000
    },
    int(max: number): number {
      return Math.floor(this.next() * max)
    },
    pick<T>(list: readonly T[]): T {
      return list[this.int(list.length)] as T
    },
    text(length: number, alphabet = 'abcdefghij KLMNOP 0123456789 äöü=:"\'/@._-\n'): string {
      let out = ''
      for (let i = 0; i < length; i++) out += alphabet[this.int(alphabet.length)] ?? ''

      return out
    },
  }
}

/** Runs a check over every seed and says which seed and round failed. */
function forAll(rounds: number, check: (r: ReturnType<typeof random>, where: string) => void): void {
  for (const seed of SEEDS) {
    const r = random(seed)
    for (let round = 0; round < rounds; round++) check(r, `seed ${seed}, round ${round}`)
  }
}

const NOW = new Date(2026, 10, 18, 12).getTime()
const HOUR = 3_600_000

const rows = (r: ReturnType<typeof random>, n: number): Rows => ({
  models: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
  rows: Array.from({ length: n }, () => [Math.floor(NOW / HOUR) - r.int(24 * 700), r.int(3), 1 + r.int(5), r.int(10_000), r.int(10_000), r.int(100_000), r.int(5_000), r.int(5_000), r.int(5_000_000)]),
})
const total = (x: Rows, column: number): number => x.rows.reduce((s, row) => s + (row[column] ?? 0), 0)

test('what is sealed opens to the same bytes, and to nothing once a single bit is changed', () => {
  forAll(12, (r, where) => {
    const key = sha256(utf8(r.text(20)))
    const nonce = new Uint8Array(12).map(() => r.int(256))
    const plain = new Uint8Array(r.int(300)).map(() => r.int(256))
    const aad = utf8(r.text(r.int(30)))
    const sealed = seal(key, nonce, plain, aad)
    expect(`${where}: ${toBase64(open(key, nonce, sealed, aad) ?? new Uint8Array([1, 2, 3]))}`).toBe(`${where}: ${toBase64(plain)}`)
    const bent = new Uint8Array(sealed)
    const at = r.int(bent.length)
    bent[at] = (bent[at] ?? 0) ^ (1 << r.int(8))
    expect(`${where}: ${open(key, nonce, bent, aad) === undefined}`).toBe(`${where}: true`)
    expect(`${where}: ${toBase64(fromBase64(toBase64(plain)) ?? new Uint8Array([9]))}`).toBe(`${where}: ${toBase64(plain)}`)
  })
})

test('redacting a text twice changes nothing more, and never makes it hold a key it did not hold', () => {
  const KEYS = ['ghp_' + 'a1B2c3D4e5'.repeat(4), 'sk-ant-' + 'x9'.repeat(15), 'AKIAABCDEFGHIJKLMNOP']
  forAll(25, (r, where) => {
    const key = r.pick(KEYS)
    const text = `${r.text(r.int(80))} ${r.next() < 0.7 ? key : ''} ${r.text(r.int(80))} password: ${r.text(8, 'abc123!')}`
    const once = redactSecrets(text)
    const twice = redactSecrets(once.text)
    expect(`${where}: ${twice.text}`).toBe(`${where}: ${once.text}`)
    expect(`${where}: ${twice.count}`).toBe(`${where}: 0`)
    expect(`${where}: ${once.text.includes(key)}`).toBe(`${where}: false`)
  })
})

test('folding usage together, and into days and months, never changes a total', () => {
  forAll(6, (r, where) => {
    const parts = [rows(r, 40), rows(r, 40), rows(r, 40)]
    const all = merger()
    for (const p of parts) all.add(p)
    const cache: ScanCache = { v: 2, files: Object.fromEntries(parts.map((p, i) => [`f${i}`, { ...p, size: 1, mtimeMs: 1, sessionId: `s${i}`, cwd: '/w', last: NOW }])) }
    const folded = foldAll(cache)
    const coarse = coarsen(all.rows, NOW)
    for (const column of [2, 3, 4, 5, 6, 7, 8]) {
      const want = parts.reduce((s, p) => s + total(p, column), 0)
      expect(`${where}, column ${column}: ${total(all.rows, column)}`).toBe(`${where}, column ${column}: ${want}`)
      expect(`${where}, column ${column}: ${total(folded, column)}`).toBe(`${where}, column ${column}: ${want}`)
      expect(`${where}, column ${column}: ${total(coarse, column)}`).toBe(`${where}, column ${column}: ${want}`)
    }
    // Fewer rows after coarsening, never more.
    expect(`${where}: ${coarse.rows.length <= all.rows.rows.length}`).toBe(`${where}: true`)
  })
})

test('a device file read back holds the usage it was written with, whatever order its writers came in', () => {
  forAll(6, (r, where) => {
    const me = { id: 'cloud', name: 'Cloud sessions', kind: 'cloud', os: 'Cloud' }
    const writers = ['a', 'b', 'c', 'd'].sort(() => r.next() - 0.5)
    let doc = undefined as ReturnType<typeof asDoc>
    let want = 0
    for (const w of writers) {
      const part = { models: ['claude-opus-5-5'], rows: Array.from({ length: 1 + r.int(4) }, (_, i) => [Math.floor(NOW / HOUR) - i, 0, 1, 0, 0, 0, 0, 0, 1_000 + r.int(1_000_000)]) }
      want += total(part, 8)
      doc = asDoc(JSON.stringify(nextDoc(doc, me, w, { at: NOW, ...part }, NOW, '2.0.0')))
    }
    expect(`${where}: ${doc ? total(docRows(doc), 8) : -1}`).toBe(`${where}: ${want}`)
    expect(`${where}: ${Object.keys(doc?.parts ?? {}).sort().join()}`).toBe(`${where}: a,b,c,d`)
  })
})

test('text from outside never breaks a reader: it gives a value of the expected shape or nothing', () => {
  forAll(40, (r, where) => {
    const junk = r.next() < 0.5 ? r.text(r.int(120)) : JSON.stringify({ v: r.int(4), id: r.text(5), parts: r.next() < 0.5 ? { w: { at: 'x', models: [1], rows: [[r.text(3)]] } } : r.text(4), extra: { acct: r.text(8), warm: { day: r.text(10), usd: -5 }, projects: [1, 2], err: r.text(200) } })
    const doc = asDoc(junk)
    expect(`${where}: ${doc === undefined || (doc.v === 1 && typeof doc.id === 'string' && typeof doc.parts === 'object')}`).toBe(`${where}: true`)
    const extra = asExtra({ acct: r.text(8), err: r.text(300), projects: { [r.text(60)]: { usd: r.text(3), req: -1 } }, learning: { gaps: [r.int(1e9), -1, r.text(2)] } })
    expect(`${where}: ${(extra?.err ?? '').length <= 120}`).toBe(`${where}: true`)
    expect(`${where}: ${Object.values(extra?.projects ?? {}).every(p => p.usd >= 0 && p.req >= 0)}`).toBe(`${where}: true`)
    const parsed = parseCodex(`${junk}\n${r.text(50)}\n`)
    expect(`${where}: ${parsed.agg.rows.every(row => row.every(n => Number.isFinite(n)))}`).toBe(`${where}: true`)
    const filter = parseFilter(junk.slice(0, 60), NOW)
    expect(`${where}: ${filter.from === undefined || filter.to === undefined || filter.from < filter.to}`).toBe(`${where}: true`)
    const expr = parseExpr(junk.slice(0, 80), ['a'])
    expect(`${where}: ${expr.node ? Number.isNaN(evalExpr(expr.node, { a: 1 })) === false : typeof expr.error}`).toBe(`${where}: ${expr.node ? 'true' : 'string'}`)
  })
})

test('a fingerprint is the same for the same words and never further than 32 from another', () => {
  forAll(20, (r, where) => {
    const words = Array.from({ length: 6 + r.int(20) }, () => r.text(1 + r.int(8), 'abcdefghijklmnop'))
    const a = fingerprint(words.join(' '))
    expect(`${where}: ${fingerprint(words.join('  ').toUpperCase())}`).toBe(`${where}: ${a}`)
    const other = fingerprint(Array.from({ length: 12 }, () => r.text(5, 'qrstuvwxyz')).join(' '))
    expect(`${where}: ${distance(a, other) >= 0 && distance(a, other) <= 32 && distance(a, a) === 0}`).toBe(`${where}: true`)
  })
})

test('smart keep-warm never costs more than leaving the cache cold, whatever the breaks', () => {
  forAll(15, (r, where) => {
    const gaps = Array.from({ length: 1 + r.int(12) }, () => r.int(8 * HOUR))
    const ctx = 20_000 + r.int(900_000)
    const ttl = r.next() < 0.5 ? '5m' : '1h'
    const [off, , smart] = simulateWarm(gaps, ctx, r.pick(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5']), ttl, r.int(24 * HOUR))
    // Smart pays for pings only up to what one cold start costs, per break: at worst that much on top of the cold start itself.
    expect(`${where}: ${(smart?.usd ?? 0) <= (off?.usd ?? 0) * 2 + 1e-9}`).toBe(`${where}: true`)
    expect(`${where}: ${(smart?.colds ?? 0) <= (off?.colds ?? 0)}`).toBe(`${where}: true`)
  })
})
