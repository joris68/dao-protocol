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
const raw = '{"public_repos":42,"followers":128,"following":56,"public_gists":8,"created_at":"2018-03-15T10:30:00Z"}'
const bytes = encodeJournal(journal, raw)

test('only the encryption request receives the raw extraction', async () => {
  const owner = sellers[0]
  const journalHash = '0x' + createHash('sha256').update(Buffer.from(bytes.slice(2), 'hex')).digest('hex')
  const calls = []
  await contribute(owner, async (path, body) => {
    calls.push([path, body])
    if (path === '/prove') return { data: 'presentation' }
    if (path === '/compress-web-proof') return { data: { journalDataAbi: bytes, zkProof: '0xab' } }
    if (path === '/encrypt') return { cid: 'encrypted', journalHash, signature: 'receipt' }
  }, () => {})
  assert.deepEqual(calls.slice(2), [
    ['/encrypt', { kind: 'raw', data: raw, journal, owner }],
    ['/contributions', { owner, journal, journalHash, seal: '0xab', rawCID: 'encrypted', signature: 'receipt' }],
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

test('a different profile cannot be uploaded after preview', async () => {
  const calls = []
  const preview = { ...JSON.parse(raw), followers: 0 }
  await assert.rejects(contribute(sellers[0], async path => {
    calls.push(path)
    return { data: { journalDataAbi: bytes, zkProof: '0xab' } }
  }, () => {}, preview), /Profile changed/)
  assert.deepEqual(calls, ['/prove', '/compress-web-proof'])
})

test('rejects a receipt for a different journal before submission', async () => {
  const calls = []
  await assert.rejects(contribute(sellers[0], async path => {
    calls.push(path)
    if (path === '/encrypt') return { cid: 'encrypted', journalHash: 'wrong', signature: 'receipt' }
    return { data: { journalDataAbi: bytes, zkProof: '0xab' } }
  }, () => {}), /receipt journal mismatch/)
  assert.deepEqual(calls, ['/prove', '/compress-web-proof', '/encrypt'])
})
