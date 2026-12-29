// Local Lit and TDX substitutes. Never use these credentials outside the demo.
import { isCID } from "./repositories/repository.ts"
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, writeFileSync, existsSync } from 'node:fs'

export const hash = data => createHash('sha256').update(data).digest('hex')
export const mac = (key, data) => createHmac('sha256', key).update(data).digest('hex')
export function check(value, message = 'Invalid request') {
  if (!value) throw Error(message)
}
export function matches(value, expected) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value) &&
    timingSafeEqual(Buffer.from(value), Buffer.from(expected))
}

// CIDv1, raw multicodec, SHA2-256 multihash, lowercase base32.
function legacyCID(bytes) {
  const input = Buffer.concat([Buffer.from([1, 0x55, 0x12, 32]), Buffer.from(hash(bytes), 'hex')])
  const bits = Array.from(input, b => b.toString(2).padStart(8, '0')).join('')
  return 'b' + bits.match(/.{1,5}/g).map(group =>
    'abcdefghijklmnopqrstuvwxyz234567'[parseInt(group.padEnd(5, '0'), 2)]).join('')
}

export function access({ dir, attester, measurement }, storage) {
  mkdirSync(dir, { recursive: true })
  const file = dir + '/vault'
  if (!existsSync(file)) writeFileSync(file, randomBytes(96), { mode: 0o600, flag: 'wx' })
  const vault = readFileSync(file)
  check(vault.length === 96)
  const key = vault.subarray(0, 32)
  const auth = vault.subarray(32, 64)
  const signing = vault.subarray(64).toString('hex')
  const replayFile = dir + '/nonces.json'
  const used = new Map(existsSync(replayFile) ? JSON.parse(readFileSync(replayFile, 'utf8')) : [])

  function attest(operation, { timestamp, nonce, encryptedCID = '', attestation }) {
    const now = Math.floor(Date.now() / 1000)
    for (const [id, expiry] of used) if (expiry < now) used.delete(id)
    check(Number.isSafeInteger(timestamp) && Math.abs(now - timestamp) <= 60, 'Stale quote')
    check(attestation?.composeHash === measurement, 'Wrong measurement')
    check(typeof nonce === 'string' && /^[0-9a-f]{32}$/.test(nonce) && !used.has(nonce),
      'Invalid or repeated nonce')
    const report = [operation, encryptedCID, timestamp, nonce, measurement].join('|')
    check(matches(attestation.quote, mac(attester, report)), 'Invalid mock quote')
    used.set(nonce, timestamp + 60)
    writeFileSync(replayFile + '.tmp', JSON.stringify([...used]), { mode: 0o600 })
    renameSync(replayFile + '.tmp', replayFile)
  }

  async function encrypt({ kind, data }) {
    check(['raw', 'records', 'database'].includes(kind) && typeof data === 'string')
    const iv = randomBytes(16)
    const cipher = createCipheriv('aes-256-ctr', key, iv)
    const payload = Buffer.concat([iv, cipher.update(JSON.stringify({ kind, data })), cipher.final()])
    const envelope = Buffer.concat([payload, Buffer.from(mac(auth, payload), 'hex')])
    const name = await storage.pin(envelope)
    // Authenticate the file type without decrypting outside the attestation path.
    const tag = mac(auth, 'type|' + name + '|' + kind)
    const binding = mac(auth, 'content|' + name + '|' + hash(envelope))
    writeFileSync(dir + '/' + name + '.type', tag + binding, { mode: 0o600 })
    return { cid: name }
  }

  // A gateway must not be able to substitute a different valid encrypted file.
  async function load(name, kind) {
    const envelope = await storage.retrieve(name)
    const path = dir + '/' + name + '.type'
    if (kind || existsSync(path)) {
      const receipt = readFileSync(path, 'utf8')
      if (kind) check(matches(receipt.slice(0, 64), mac(auth, 'type|' + name + '|' + kind)),
        'Expected ' + kind + ' file')
      // Earlier Kubo uploads only recorded the type tag.
      if (receipt.length !== 64) check(matches(receipt.slice(64),
        mac(auth, 'content|' + name + '|' + hash(envelope))), 'Corrupt ciphertext')
    }
    return envelope
  }

  async function decrypt(request) {
    attest('decrypt', request)
    const name = request.encryptedCID
    check(isCID(name), 'Invalid CID')
    // Pre-Kubo raw CIDs remain readable for existing registered databases.
    const path = dir + '/' + name
    const legacy = existsSync(path) && !existsSync(path + '.type')
    const envelope = legacy ? readFileSync(path) : await load(name)
    const payload = envelope.subarray(0, -32)
    check((!legacy || legacyCID(envelope) === name) && matches(envelope.subarray(-32).toString('hex'), mac(auth, payload)),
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
    async requireFile(name, kind) {
      check(isCID(name), 'Invalid CID')
      await load(name, kind)
    },
    prove(message) { return mac(auth, 'presentation|' + message) },
  }
}
