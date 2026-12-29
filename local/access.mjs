// Local Lit, Pinata and TDX substitutes. Never use these credentials outside the demo.
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'

export const hash = data => createHash('sha256').update(data).digest('hex')
export const mac = (key, data) => createHmac('sha256', key).update(data).digest('hex')
export function check(value, message = 'Invalid request') {
  if (!value) throw Error(message)
}
export function matches(value, expected) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value) &&
    timingSafeEqual(Buffer.from(value), Buffer.from(expected))
}
export const cidPattern = /^b[a-z2-7]{58}$/

// CIDv1, raw multicodec, SHA2-256 multihash, lowercase base32.
function cid(bytes) {
  const input = Buffer.concat([Buffer.from([1, 0x55, 0x12, 32]), Buffer.from(hash(bytes), 'hex')])
  const bits = Array.from(input, b => b.toString(2).padStart(8, '0')).join('')
  return 'b' + bits.match(/.{1,5}/g).map(group =>
    'abcdefghijklmnopqrstuvwxyz234567'[parseInt(group.padEnd(5, '0'), 2)]).join('')
}

export function access(dir, attester, measurement) {
  mkdirSync(dir, { recursive: true })
  const file = dir + '/vault'
  if (!existsSync(file)) writeFileSync(file, randomBytes(96), { mode: 0o600, flag: 'wx' })
  const vault = readFileSync(file)
  check(vault.length === 96)
  const key = vault.subarray(0, 32)
  const auth = vault.subarray(32, 64)
  const signing = vault.subarray(64).toString('hex')
  const used = new Map()

  function attest(operation, { timestamp, nonce, encryptedCID = '', attestation }) {
    const now = Math.floor(Date.now() / 1000)
    for (const [id, expiry] of used) if (expiry < now) used.delete(id)
    check(Number.isSafeInteger(timestamp) && Math.abs(now - timestamp) <= 60, 'Stale quote')
    check(attestation?.composeHash === measurement, 'Wrong measurement')
    check(/^[0-9a-f]{32}$/.test(nonce) && !used.has(nonce), 'Invalid or repeated nonce')
    const report = [operation, encryptedCID, timestamp, nonce, measurement].join('|')
    check(matches(attestation.quote, mac(attester, report)), 'Invalid mock quote')
    used.set(nonce, timestamp + 60)
  }

  function encrypt({ kind, data }) {
    check(['raw', 'records', 'database'].includes(kind) && typeof data === 'string')
    const iv = randomBytes(16)
    const cipher = createCipheriv('aes-256-ctr', key, iv)
    const payload = Buffer.concat([iv, cipher.update(JSON.stringify({ kind, data })), cipher.final()])
    const envelope = Buffer.concat([payload, Buffer.from(mac(auth, payload), 'hex')])
    const name = cid(envelope)
    writeFileSync(dir + '/' + name, envelope, { mode: 0o600 })
    return { cid: name }
  }

  function decrypt(request) {
    attest('decrypt', request)
    const name = request.encryptedCID
    check(cidPattern.test(name), 'Invalid CID')
    const envelope = readFileSync(dir + '/' + name)
    const payload = envelope.subarray(0, -32)
    check(cid(envelope) === name && matches(envelope.subarray(-32).toString('hex'), mac(auth, payload)),
      'Corrupt ciphertext')
    const cipher = createDecipheriv('aes-256-ctr', key, payload.subarray(0, 16))
    return JSON.parse(Buffer.concat([cipher.update(payload.subarray(16)), cipher.final()]).toString())
  }

  return {
    encrypt, decrypt,
    signingKey(request) {
      attest('sign', request)
      return { key: signing }
    },
    verify(message, signature) { return matches(signature, mac(signing, message)) },
    exists(name) { return cidPattern.test(name) && existsSync(dir + '/' + name) },
    prove(message) { return mac(auth, 'presentation|' + message) },
  }
}
