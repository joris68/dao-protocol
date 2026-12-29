import { AbiCoder, sha256 } from 'ethers'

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
