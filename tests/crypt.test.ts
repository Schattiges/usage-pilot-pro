import { expect, test } from 'claude-code/testing'

import { asEnvelope, chacha20, fromBase64, hex, hmac, isStrong, KDF_MIN, keyRing, makeKey, open, openText, passphraseBits, passphraseFrom, pbkdf2, poly1305, seal, sealText, sha256, toBase64, utf8 } from '../hooks/crypt'

// Every expected value below was worked out by Node's own crypto module, not by the code under test.
const SHA: [string, string][] = [["", "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"], ["abc", "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"], ["aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "9f4390f8d30c2dd92ec9f095b65e2b9ae9b0a925a5258e241c9f1e910f734318"], ["aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "b35439a4ac6f0948b6d6f9e3c6af0f5f590ce20f1bde7090ef7970686ec6738a"], ["aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb"], ["The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox The quick brown fox ", "a58e579ea183f89d186541aa09592c9d27eb6bf3132ad50aaabb6f1b7263b1a7"]]
const HMAC: [string, string, string][] = [["key", "The quick brown fox jumps over the lazy dog", "f7bc83f430538424b13298e6aa6fb143ef4d59a14946175997479dbc2d1a3cd8"], ["kkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkk", "mmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmmm", "a6bca6f4482167eeffadc0449a346c21ffe8f96177eceecaeb182b610f6128c8"], ["", "", "b613679a0814d9ec772f95d778c35fc5ff1697c493715653c6c712144292c5ad"]]
const KDF: [string, string, number, string][] = [["password", "salt", 1, "120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b"], ["password", "salt", 4096, "c5e478d59288c841aa530db6845c4c8d962893a001ce4e11a4963873aa98134a"], ["pässwörd-Ω", "saltsaltsaltsalt", 1000, "d34d625617e3950d8bb1ac93bb625877c82ab657333929c3ab2526fb89dd142a"]]
const RFC_8439 = "d31a8d34648e60db7b86afbc53ef7ec2a4aded51296e08fea9e2b5a736ee62d63dbea45e8ca9671282fafb69da92728b1a71de0a9e060b2905d6a5b67ecd3b3692ddbd7f2d778b8c9803aee328091b58fab324e4fad675945585808b4831d7bc3ff4def08e4b7a9de576d26586cec64b61161ae10b594f09e26a7e902ecbd0600691"
const AEAD: [number, string][] = [[0, "5f6d696e2f3aeb475edc568ae2ac124a"], [1, "bca8d4344348c70907ab331fdf4b9788a9"], [15, "5b20d371cc122e48e0aca33ddee262d57340f7531344165d5df7d0499729da"], [16, "01aaf8aa2b5f5e11d00e606d78bb0a1b4210c486ec5a84380bb2cb4465d7edaa"], [17, "97ccd4eb557a13411852ade9644ec0d7a69b4d5920c15b293df7ff9b44d89c3b73"], [63, "32e60c6a8853f10baa2906ddd8ffa6b723768ab57db336ec0e1033f852544176db3c6008eec51c1ca8dd4918f5df1ae2eb8972fa29ee34b717fd5a46b72bbb7fd698c087911c366c9e963ee5fbcffd"], [64, "cde25cf8177e72dbbd5220eece84ce9a4039901b0ec9c10d88caef6426cc8d01e9a80f3b03e41f8834c28b0051a60c61ef39c55a13bc1452a3b3747b7b31f4bf2ac030908ff9ece537d1bdbcba0408dc"], [65, "f27a4c544c326c9ed45f510d0a05c0b77223fc8c83c0c788c845f65c6d581e27c3d6c96bbf3484e748a16e76d798b65371e65c0fac6818fd97acdb1cdb95ba51d24d1c8362e31328371e92ac1cd2e90cfc"], [300, "0bed9d6a90921d7b60b31c389cf05bb52c5ff0acf7943dedbbe895a568a679d6a85c1f46710b2a7a5f2c5c5429177557f78f45be9aadb3ceb019e1ef1b24696b6287e7b5c4495e85de1ca290246ce24867be6c6dcbd78c7e968a312b60697c71e44f3f7b126115f2c4b074abca18728cf8584c79e690807bdec2b564b6f3c9b63f3a2ce80f8498a07c8988f43696cc39b89f51a180659f3cfee6bb23fa644ac79db26194b6ae7b641e0c2b27fec230a5715623ae0a3a0dff437c7be087c63fe6caec79546988be19edb6b962ec1e1ffd549f22f70723d8f361de726bde4c8112c3f87329f146b24077650c1fa80dda8ee4c628eef1a18b37d620f59a127824e662f01113daa55af3b7e4b72dfccdb0a222b75f1dfc447c88e47692cf1e19ca5039130d72f6ed90cc04f7cc264d572c495684784415f14b975d782c69"]]

const unhex = (text: string): Uint8Array => new Uint8Array((text.match(/../g) ?? []).map(b => Number.parseInt(b, 16)))

test('SHA-256, HMAC and PBKDF2 give the reference values', async () => {
  for (const [message, digest] of SHA) expect(hex(sha256(utf8(message)))).toBe(digest)
  for (const [key, message, mac] of HMAC) expect(hex(hmac(utf8(key), utf8(message)))).toBe(mac)
  let pauses = 0
  for (const [password, salt, rounds, key] of KDF) {
    expect(hex(await pbkdf2(utf8(password.normalize('NFKC')), utf8(salt), rounds))).toBe(key)
    // Giving way between rounds changes nothing of the key.
    expect(hex(await pbkdf2(utf8(password.normalize('NFKC')), utf8(salt), rounds, async () => void pauses++))).toBe(key)
  }
  expect(pauses).toBe(4)
})

test('ChaCha20-Poly1305 gives the RFC 8439 example and the reference values at every block edge', () => {
  const key = new Uint8Array(32).map((_, i) => 0x80 + i)
  const nonce = unhex('070000004041424344454647')
  const aad = unhex('50515253c0c1c2c3c4c5c6c7')
  const plain = utf8("Ladies and Gentlemen of the class of '99: If I could offer you only one tip for the future, sunscreen would be it.")
  const sealed = seal(key, nonce, plain, aad)
  expect(hex(sealed)).toBe(RFC_8439)
  expect(hex(open(key, nonce, sealed, aad) ?? new Uint8Array())).toBe(hex(plain))
  for (const [n, expected] of AEAD) {
    const k = sha256(utf8(`k${n}`))
    const no = sha256(utf8(`n${n}`)).subarray(0, 12)
    const p = new Uint8Array(n).map((_, i) => (i * 7 + n) & 255)
    const a = utf8(`aad-${n}`)
    expect(hex(seal(k, no, p, a))).toBe(expected)
    expect(hex(open(k, no, unhex(expected), a) ?? new Uint8Array([1]))).toBe(hex(p))
  }
  // The key stream is its own inverse, and the tag of the RFC's Poly1305 example holds.
  expect(hex(chacha20(key, 1, nonce, chacha20(key, 1, nonce, plain)))).toBe(hex(plain))
  expect(hex(poly1305(unhex('85d6be7857556d337f4452fe42d506a80103808afb0db2fd4abff6af4149f51b'), utf8('Cryptographic Forum Research Group')))).toBe('a8061dc1305136c6c22b8baf0c0127a9')
})

test('nothing opens with a changed byte, another key, another nonce or another binding', () => {
  const key = sha256(utf8('key'))
  const nonce = new Uint8Array(12).fill(7)
  const aad = utf8('bound')
  const sealed = seal(key, nonce, utf8('forty-two dollars'), aad)
  expect(new TextDecoder().decode(open(key, nonce, sealed, aad))).toBe('forty-two dollars')
  for (let i = 0; i < sealed.length; i++) {
    const bent = new Uint8Array(sealed)
    bent[i] = (bent[i] ?? 0) ^ 1
    expect(open(key, nonce, bent, aad)).toBe(undefined)
  }
  expect(open(sha256(utf8('other')), nonce, sealed, aad)).toBe(undefined)
  expect(open(key, new Uint8Array(12).fill(8), sealed, aad)).toBe(undefined)
  expect(open(key, nonce, sealed, utf8('bound elsewhere'))).toBe(undefined)
  expect(open(key, nonce, sealed.subarray(0, 10), aad)).toBe(undefined)
  expect(open(key.subarray(0, 16), nonce, sealed, aad)).toBe(undefined)
})

test('base64 goes there and back at every length, and what is not base64 is refused', () => {
  for (let n = 0; n < 40; n++) {
    const bytes = new Uint8Array(n).map((_, i) => (i * 37 + n) & 255)
    expect(hex(fromBase64(toBase64(bytes)) ?? new Uint8Array([9]))).toBe(hex(bytes))
  }
  expect(toBase64(utf8('hello'))).toBe('aGVsbG8=')
  expect(fromBase64('aGVsbG8')).toBe(undefined)
  expect(fromBase64('aGV$bG8=')).toBe(undefined)
})

const SALT = new Uint8Array(16).map((_, i) => i + 1)

test('an envelope shows whose it is and how its key is made, and opens only with the passphrase and as what it was sealed as', { timeoutMs: 30_000 }, async () => {
  const key = await makeKey('correct horse', SALT, KDF_MIN)
  const text = sealText('{"usd":42,"project":"secret-app"}', 'device', 'desk-1', key, new Uint8Array(12).fill(3))
  expect(text.includes('secret-app') || text.includes('42')).toBe(false)
  const env = asEnvelope(text)
  expect([env?.id, env?.enc, env?.kdf, env?.iter]).toEqual(['desk-1', 'chacha20-poly1305', 'pbkdf2-sha256', KDF_MIN])
  if (!env) return
  const ring = keyRing('correct horse')
  expect(openText(env, 'device', (await ring.for(env.salt, env.iter)) ?? new Uint8Array())).toBe('{"usd":42,"project":"secret-app"}')
  // The same key is not made twice, a wrong passphrase opens nothing, and neither does another purpose or owner.
  expect(ring.for(env.salt, env.iter) === ring.for(env.salt, env.iter) || (await ring.for(env.salt, env.iter)) === (await ring.for(env.salt, env.iter))).toBe(true)
  expect(openText(env, 'device', (await keyRing('wrong horse').for(env.salt, env.iter)) ?? new Uint8Array())).toBe(undefined)
  expect(openText(env, 'backup', key.key)).toBe(undefined)
  expect(openText({ ...env, id: 'laptop-2' }, 'device', key.key)).toBe(undefined)
  expect(await keyRing('').for(env.salt, env.iter)).toBe(undefined)
  expect(keyRing('').has).toBe(false)
})

test('an envelope from outside cannot ask for a day of key making, and a damaged one is no envelope', async () => {
  const good = JSON.parse(sealText('x', 'device', 'd', await makeKey('p', SALT, KDF_MIN), new Uint8Array(12))) as Record<string, unknown>
  expect(asEnvelope(JSON.stringify(good)) !== undefined).toBe(true)
  for (const bad of [{ iter: 1 }, { iter: 5_000_000 }, { iter: 60_000.5 }, { enc: 'aes' }, { kdf: 'md5' }, { salt: 'AA==' }, { nonce: 'AAAA' }, { data: '***' }, { id: '' }, { v: 2 }]) {
    expect(asEnvelope(JSON.stringify({ ...good, ...bad }))).toBe(undefined)
  }
  expect(asEnvelope('not json')).toBe(undefined)
  expect(asEnvelope('null')).toBe(undefined)
  expect(await keyRing('p').for(toBase64(SALT), 1)).toBe(undefined)
})

test('a suggested passphrase is seven even picks from the word list', () => {
  let at = 0
  const counting = (n: number) => new Uint8Array(n).map(() => (at++ * 89 + 13) & 255)
  const words = passphraseFrom(counting).split('-')
  expect(words.length).toBe(7)
  expect(words.every(w => /^[a-z]{4}$/.test(w))).toBe(true)
  // Bytes that would favour the first words of the list are drawn again, not folded in.
  let calls = 0
  const high = (n: number) => new Uint8Array(n).fill(calls++ < 3 ? 255 : 0)
  expect(passphraseFrom(high, 2)).toBe('able-able')
  expect(calls).toBe(5)
  expect(passphraseBits(7) >= 60).toBe(true)
  expect([isStrong('hunter2'), isStrong(words.join('-')), isStrong('a long sentence of my own choosing')]).toEqual([false, true, true])
})
