import { chainConfig } from "../protocol/config.ts"
import { config } from "./config.mjs"
import { loadRepository } from "./repositories/index.ts"
import { StorageError } from "./repositories/repository.ts"
import { createServer } from 'node:http'
import { access, check, hash, matches } from './access.mjs'
import { registry } from './registry.mjs'
import { encodeJournal } from '../client/src/lib/journal.ts'
import { fingerprint, sellers, source } from '../client/src/config.ts'

const vault = access(config, await loadRepository(config.storage))
const chain = await registry(config.dir)
const rawData = JSON.stringify({ timezone: 'UTC' })
const extractionHash = '0x' + hash('timezone')
const image = chainConfig.imageId.slice(2)

function proof(timestamp) {
  const journal = { notaryKeyFingerprint: fingerprint, method: 'GET', url: source,
    tlsTimestamp: timestamp, extractionHash }
  const journalDataAbi = encodeJournal(journal, rawData)
  const journalHash = hash(Buffer.from(journalDataAbi.slice(2), 'hex'))
  const zkProof = '0x' + hash(Buffer.from(image + journalHash, 'hex'))
  return { journal, journalDataAbi, journalHash: '0x' + journalHash, zkProof }
}

async function handle(path, body) {
  switch (path) {
    case '/prove': {
      check(body.url === source && body.method === 'GET', 'Unapproved source')
      const timestamp = Math.floor(Date.now() / 1000)
      return { data: vault.prove(timestamp), version: 'local', meta: { timestamp } }
    }
    case '/compress-web-proof': {
      const { data, meta } = body.presentation
      check(Number.isSafeInteger(meta.timestamp) && matches(data, vault.prove(meta.timestamp)))
      check(JSON.stringify(body.extraction?.['response.body']?.jmespath) === '["timezone"]')
      const { journalDataAbi, zkProof } = proof(meta.timestamp)
      return { data: { journalDataAbi, zkProof } }
    }
    case '/encrypt':
      check(body.kind === 'raw' && body.data === rawData, 'Expected the proven local fixture')
      return vault.encrypt(body)
    // The browser proxy does not expose worker uploads.
    case '/worker/encrypt':
      check(body.kind === 'records' || body.kind === 'database')
      return vault.encrypt(body)
    case '/decrypt': return vault.decrypt(body)
    case '/signing-key': return vault.signingKey(body)
    case '/contributions': {
      const { owner, journal, journalHash, seal, rawCID } = body
      check(sellers.includes(owner) && Number.isSafeInteger(journal.tlsTimestamp))
      await vault.requireFile(rawCID, 'raw')
      const expected = proof(journal.tlsTimestamp)
      const valid = Object.entries(expected.journal).every(([k, v]) => journal[k] === v) &&
        expected.journalHash === journalHash && expected.zkProof === seal
      // Whitelist the public fields, even for failed transactions.
      return chain.submit({ owner, journal: expected.journal, journalHash: expected.journalHash, rawCID }, valid ? seal : '0x')
    }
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
    default: throw Error('Unknown action')
  }
}

async function respond(path, body) {
  try { return { status: 200, result: await handle(path, body) } }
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
    check(req.method === 'POST' && req.headers['content-type']?.startsWith('application/json'))
    const chunks = []
    let size = 0
    for await (const chunk of req) {
      size += chunk.length
      check(size <= 32 * 1024 * 1024)
      chunks.push(chunk)
    }
    const { status, result } = await respond(req.url, JSON.parse(Buffer.concat(chunks)))
    res.writeHead(status).end(JSON.stringify(result))
  } catch { res.writeHead(400).end('{"error":"Bad request"}') }
}).listen(config.port, config.host)
