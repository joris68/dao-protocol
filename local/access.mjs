// Local Lit and TDX substitutes. Never use these credentials outside the demo.
import { Wallet, sha256 } from 'ethers'
import { metadataHash, receiptTypes } from '../protocol/receipt.ts'
import { encodeJournal } from '../client/src/lib/journal.ts'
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

export function access({ dir, attester, measurement }, storage) {
  mkdirSync(dir, { recursive: true })
  const file = dir + '/vault'
  if (!existsSync(file)) writeFileSync(file, randomBytes(96), { mode: 0o600, flag: 'wx' })
  const vault = readFileSync(file)
  check(vault.length === 96)
  const key = vault.subarray(0, 32)
  const auth = vault.subarray(32, 64)
  const signing = vault.subarray(64).toString('hex')
  // Dedicated encryption authority. The worker's signing-key endpoint never returns this key.
  const signerFile = dir + '/encryption-signer'
  if (!existsSync(signerFile)) {
    writeFileSync(signerFile, Wallet.createRandom().privateKey, { mode: 0o600, flag: 'wx' })
  }
  const signer = new Wallet(readFileSync(signerFile, 'utf8'))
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

  // Bind each raw upload to the profile that produced it, without storing plaintext.
  function fileTag(name, kind, data) {
    return mac(auth, 'type|' + name + '|' + kind + (kind === 'raw' ? hash(data) : ''))
  }

  async function encrypt({ kind, data }) {
    check(['raw', 'records', 'database'].includes(kind) && typeof data === 'string')
    const iv = randomBytes(16)
    const cipher = createCipheriv('aes-256-ctr', key, iv)
    const payload = Buffer.concat([iv, cipher.update(JSON.stringify({ kind, data })), cipher.final()])
    const envelope = Buffer.concat([payload, Buffer.from(mac(auth, payload), 'hex')])
    const name = await storage.pin(envelope)
    // Authenticate the file type without decrypting outside the attestation path.
    const tag = fileTag(name, kind, data)
    const binding = mac(auth, 'content|' + name + '|' + hash(envelope))
    writeFileSync(dir + '/' + name + '.type', tag + binding, { mode: 0o600 })
    return { cid: name }
  }

  // A gateway must not be able to substitute a different valid encrypted file.
  async function load(name, kind, raw) {
    const envelope = await storage.retrieve(name)
    const path = dir + '/' + name + '.type'
    if (kind || existsSync(path)) {
      const receipt = readFileSync(path, 'utf8')
      if (kind) check(matches(receipt.slice(0, 64), fileTag(name, kind, raw)),
        'Expected ' + kind + ' file')
      check(matches(receipt.slice(64),
        mac(auth, 'content|' + name + '|' + hash(envelope))), 'Corrupt ciphertext')
    }
    return envelope
  }

  async function decrypt(request) {
    attest('decrypt', request)
    const name = request.encryptedCID
    check(isCID(name), 'Invalid CID')
    const envelope = await load(name)
    const payload = envelope.subarray(0, -32)
    check(matches(envelope.subarray(-32).toString('hex'), mac(auth, payload)),
      'Corrupt ciphertext')
    const cipher = createDecipheriv('aes-256-ctr', key, payload.subarray(0, 16))
    return JSON.parse(Buffer.concat([cipher.update(payload.subarray(16)), cipher.final()]).toString())
  }

  return {
    encrypt, decrypt,
    encryptionSigner: signer.address,
    async encryptContribution(data, journal, seller, domain) {
      // Only sign a CID returned by pinning the exact bytes used for this journal.
      const journalHash = sha256(encodeJournal(journal, data))
      const { cid } = await encrypt({ kind: 'raw', data })
      const signature = await signer.signTypedData(domain, receiptTypes, {
        seller, journalHash, metadataHash: metadataHash(journal), rawCID: cid,
      })
      return { cid, journalHash, signature }
    },
    signingKey(request) {
      attest('sign', request)
      return { key: signing }
    },
    verify(message, signature) { return matches(signature, mac(signing, message)) },
    async requireFile(name, kind, raw) {
      check(isCID(name), 'Invalid CID')
      await load(name, kind, raw)
    },
    prove(message) { return mac(auth, 'presentation|' + message) },
  }
}
