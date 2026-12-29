// Fixed six-field ABI layout used by protocol/scripts/getZKProof.js.
// The local prover returns decoded fields alongside the bytes for display.
export const source = 'https://data-api.binance.vision/api/v3/exchangeInfo?symbol=ETHUSDC'
export const fingerprint = '0x' + '11'.repeat(32)
export const sellers = ['0x' + 'aa'.repeat(20), '0x' + 'bb'.repeat(20)]
export type Journal = {
  notaryKeyFingerprint: string
  method: string
  url: string
  tlsTimestamp: number
  extractionHash: string
}
export type Asset = {
  id: number
  owner: string
  rawCID: string
  transformedCID: string
  status: 'Failed' | 'Contributed' | 'Finished'
}

function word(n: number) {
  return n.toString(16).padStart(64, '0')
}

function dynamic(value: string) {
  const bytes = new TextEncoder().encode(value)
  const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
  return word(bytes.length) + hex.padEnd(Math.ceil(bytes.length / 32) * 64, '0')
}

export function encodeJournal(j: Journal, raw: string) {
  const method = dynamic(j.method)
  const url = dynamic(j.url)
  return '0x' + [
    j.notaryKeyFingerprint.slice(2), word(192), word(192 + method.length / 2),
    word(j.tlsTimestamp), j.extractionHash.slice(2), word(192 + (method.length + url.length) / 2),
    method, url, dynamic(raw),
  ].join('')
}

export async function digest(hex: string) {
  if (!/^0x([a-f0-9]{2})+$/i.test(hex)) throw Error('Invalid journal bytes')
  const bytes = Uint8Array.from(hex.slice(2).match(/../g)!, pair => parseInt(pair, 16))
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return '0x' + Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('')
}

type Send = (path: string, body: object) => Promise<unknown>
export async function contribute(owner: string, send: Send, progress: (step: number) => void) {
  progress(0)
  const presentation = await send('/prove', { url: source, method: 'GET' })
  progress(1)
  const { data } = await send('/compress-web-proof', {
    presentation, extraction: { 'response.body': { jmespath: ['timezone'] } },
  }) as { data: { journal: Journal, rawData: string, journalDataAbi: string, zkProof: string } }
  const { notaryKeyFingerprint, method, url, tlsTimestamp, extractionHash } = data.journal
  const journal = { notaryKeyFingerprint, method, url, tlsTimestamp, extractionHash }
  if (url !== source || method !== 'GET' || notaryKeyFingerprint !== fingerprint ||
      encodeJournal(journal, data.rawData) !== data.journalDataAbi) throw Error('Journal mismatch')
  const journalHash = await digest(data.journalDataAbi)
  progress(2)
  const { cid } = await send('/encrypt', { kind: 'raw', data: data.rawData }) as { cid: string }
  progress(3)
  return await send('/contributions', { owner, journal, journalHash, seal: data.zkProof, rawCID: cid }) as Asset
}
