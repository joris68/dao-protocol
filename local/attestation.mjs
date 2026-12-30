import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { check, mac, matches } from './validation.mjs'

export function createAttestationVerifier(dir) {
  const attester = process.env.MOCK_ATTESTER || 'local-attester'
  const measurement = process.env.MOCK_MEASUREMENT || 'local-compose'
  const replayFile = dir + '/nonces.json'
  const used = new Map(existsSync(replayFile) ? JSON.parse(readFileSync(replayFile, 'utf8')) : [])

  return function attest(operation, { timestamp, nonce, encryptedCID = '', attestation }) {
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
}
