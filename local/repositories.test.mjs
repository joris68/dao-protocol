import { StorageError } from './repositories/storage-error.ts'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { storageConfig } from './repositories/config.ts'
import { loadRepository } from './repositories/index.ts'
import { isCID } from './repositories/repository.ts'

// The integration suite provides the offline Kubo daemon. Stand in for Pinata
// over HTTP to verify the upload and gateway wire formats without publishing.
const bytes = Buffer.from([0, 255, 0, 128, 88, 42])
const fixture = 'b' + 'a'.repeat(58)
let uploadCount = 0
let downloadCount = 0
const stub = createServer(async (req, res) => {
  if (req.method === 'POST' && req.url === '/v3/files') {
    assert.equal(req.headers.authorization, 'Bearer offline-token')
    const form = await new Request('http://localhost/', {
      method: 'POST', headers: req.headers, body: req, duplex: 'half',
    }).formData()
    assert.equal(form.get('network'), 'public')
    assert.deepEqual(Buffer.from(await form.get('file').arrayBuffer()), bytes)
    uploadCount++
    res.end(JSON.stringify({ data: { cid: fixture } }))
  } else if (req.method === 'GET' && req.url === '/ipfs/' + fixture) {
    assert.equal(req.headers.authorization, undefined)
    downloadCount++
    res.end(bytes)
  } else res.writeHead(404).end()
})
stub.listen(0, '127.0.0.1')
await once(stub, 'listening')
const url = 'http://127.0.0.1:' + stub.address().port
try {
  assert.throws(() => storageConfig({ STORAGE_PROVIDER: 'other' }), /STORAGE_PROVIDER/)
  assert.throws(() => storageConfig({ STORAGE_PROVIDER: 'pinata' }), /PINATA_JWT/)
  assert.equal(storageConfig({}).provider, 'kubo')
  for (const env of [
    { STORAGE_PROVIDER: 'kubo', PINATA_UPLOAD_URL: 'ignored' },
    { STORAGE_PROVIDER: 'pinata', KUBO_API: 'ignored', PINATA_JWT: 'offline-token',
      PINATA_UPLOAD_URL: url, PINATA_GATEWAY_URL: url },
  ]) {
    const repo = await loadRepository(storageConfig(env))
    const cid = await repo.pin(bytes)
    assert.ok(isCID(cid))
    assert.deepEqual(await repo.retrieve(cid), bytes)
    await assert.rejects(repo.retrieve('../bad'), /Invalid CID/)
    await assert.rejects(repo.retrieve('bafkreib' + 'a'.repeat(51)), StorageError)
  }
  assert.equal(uploadCount, 1)
  assert.equal(downloadCount, 1)
} finally {
  stub.close()
}
