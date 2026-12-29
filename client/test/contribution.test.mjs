import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import test from 'node:test'
import { fingerprint, sellers, source } from '../src/config.ts'
import { contribute } from '../src/lib/contribution.ts'
import { encodeJournal } from '../src/lib/journal.ts'

const journal = {
  notaryKeyFingerprint: fingerprint, method: 'GET', url: source,
  tlsTimestamp: 123, extractionHash: '0x' + '33'.repeat(32),
}
const raw = '{"timezone":"UTC"}'
const bytes = encodeJournal(journal, raw)

test('only the encryption request receives the raw extraction', async () => {
  const owner = sellers[0]
  const calls = []
  await contribute(owner, async (path, body) => {
    calls.push([path, body])
    if (path === '/prove') return { data: 'presentation' }
    if (path === '/compress-web-proof') return { data: { journalDataAbi: bytes, zkProof: '0xab' } }
    if (path === '/encrypt') return { cid: 'encrypted' }
  }, () => {})
  const journalHash = '0x' + createHash('sha256').update(Buffer.from(bytes.slice(2), 'hex')).digest('hex')
  assert.deepEqual(calls.slice(2), [
    ['/encrypt', { kind: 'raw', data: raw }],
    ['/contributions', { owner, journal, journalHash, seal: '0xab', rawCID: 'encrypted' }],
  ])
})

test('rejects noncanonical or unapproved journals before uploading', async () => {
  for (const journalDataAbi of [bytes + '00', encodeJournal({ ...journal, method: 'POST' }, raw)]) {
    await assert.rejects(contribute(sellers[0], async path => {
      if (path === '/prove') return {}
      assert.equal(path, '/compress-web-proof')
      return { data: { journalDataAbi, zkProof: '0xab' } }
    }, () => {}), /Invalid journal encoding|Journal mismatch/)
  }
})
