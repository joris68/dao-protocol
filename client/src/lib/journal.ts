import { AbiCoder, sha256, toUtf8Bytes } from 'ethers'
import { fields as profileFields, fingerprint, profileRequest } from './github.ts'

type Journal = {
  notaryKeyFingerprint: string
  method: string
  url: string
  tlsTimestamp: number
  extractionHash: string
}

const abi = AbiCoder.defaultAbiCoder()
const fields = ['bytes32', 'string', 'string', 'uint256', 'bytes32', 'string']

export function encodeJournal(journal: Journal, rawData: string) {
  const { notaryKeyFingerprint, method, url, tlsTimestamp, extractionHash } = journal
  return abi.encode(fields, [notaryKeyFingerprint, method, url, tlsTimestamp, extractionHash, rawData])
}

export function decodeJournal(bytes: string) {
  const [notaryKeyFingerprint, method, url, timestamp, extractionHash, rawData] = abi.decode(fields, bytes)
  const tlsTimestamp = Number(timestamp)
  const journal = { notaryKeyFingerprint, method, url, tlsTimestamp, extractionHash }
  if (!Number.isSafeInteger(tlsTimestamp) || encodeJournal(journal, rawData) !== bytes.toLowerCase()) {
    throw Error('Invalid journal encoding')
  }
  // The digest covers all six fields. Only the first five belong in calldata.
  return { journal, rawData, journalHash: sha256(bytes) }
}

const extractionHash = sha256(toUtf8Bytes(JSON.stringify(profileFields)))

export function githubJournal(tlsTimestamp: number) {
  return { notaryKeyFingerprint: fingerprint, ...profileRequest, tlsTimestamp, extractionHash }
}

export function matchesJournal(journal: Journal) {
  return journal.url === profileRequest.url &&
    journal.method === profileRequest.method &&
    journal.notaryKeyFingerprint === fingerprint &&
    journal.extractionHash === extractionHash
}
