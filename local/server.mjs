import { createServer } from 'node:http'
import { access } from './access.mjs'
import { contribute } from './contributions.mjs'
import { port } from './endpoint.mjs'
import { github } from './github.mjs'
import { registry } from './registry.mjs'
import { storageConfig } from './repositories/config.ts'
import { loadRepository } from './repositories/index.ts'
import { StorageError } from './repositories/storage-error.ts'
import { check } from './validation.mjs'

const dir = process.env.DATA_DIR || '.local'
const storage = storageConfig()
const vault = access(dir, await loadRepository(storage))
const chain = await registry(dir, vault.encryptionSigner)
const githubSource = github()

async function handle(path, body, key) {
  switch (path) {
    case '/profile':
      return { oauth: githubSource.enabled, profile: githubSource.profile(key), provider: storage.provider }
    // The browser proxy does not expose worker uploads.
    case '/worker/encrypt':
      check(body.kind === 'records' || body.kind === 'database')
      return vault.encrypt(body)
    case '/decrypt': return vault.decrypt(body)
    case '/signing-key': return vault.signingKey(body)
    case '/chain': return chain.state
    case '/transformations': {
      const { id, transformedCID, previousCID, databaseCID, signature } = body
      check(Number.isSafeInteger(id) && typeof previousCID === 'string')
      check(vault.verify([id, transformedCID, previousCID, databaseCID].join('|'), signature),
        'Invalid transformation signature')
      await vault.requireFile(transformedCID, 'records')
      await vault.requireFile(databaseCID, 'database')
      return chain.finish({ id, transformedCID, previousCID, databaseCID })
    }
    default:
      return contribute(path, body, githubSource.profile(key), vault, chain)
  }
}

async function respond(path, body, key) {
  try { return { status: 200, result: await handle(path, body, key) } }
  catch (error) {
    if (error instanceof StorageError) return { status: 503, result: { error: error.message } }
    return { status: 400, result: { error: error.code || error instanceof TypeError ?
      'Invalid request or missing file' : error.message } }
  }
}

createServer(async (req, res) => {
  res.setHeader('content-type', 'application/json')
  res.setHeader('cache-control', 'no-store')
  try {
    const key = req.headers.cookie?.match(/(?:^|; *)dao_github=([a-zA-Z0-9_-]+)/)?.[1]
    if (req.method === 'GET') return await githubSource.authorize(req.url, res, key)
    check(req.method === 'POST' && req.headers['content-type']?.startsWith('application/json'))
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      check(size <= 32 * 1024 * 1024)
      chunks.push(chunk)
    }
    const { status, result } = await respond(req.url, JSON.parse(Buffer.concat(chunks)), key)
    res.writeHead(status).end(JSON.stringify(result))
  } catch { res.writeHead(400).end('{"error":"Bad request"}') }
}).listen(port, process.env.BIND || '127.0.0.1')
