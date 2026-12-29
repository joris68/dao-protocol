import { source, fingerprint } from '../config.ts'
import { decodeJournal } from './journal.ts'

export type Asset = {
  id: number
  owner: string
  rawCID: string
  transformedCID: string
  status: 'Failed' | 'Contributed' | 'Finished'
}

type Send = (path: string, body: object) => Promise<unknown>
export async function contribute(owner: string, send: Send, progress: (step: number) => void) {
  progress(0)
  const presentation = await send('/prove', { url: source, method: 'GET' })
  progress(1)
  const { data } = await send('/compress-web-proof', {
    presentation, extraction: { 'response.body': { jmespath: ['timezone'] } },
  }) as { data: { journalDataAbi: string, zkProof: string } }
  const { journal, rawData, journalHash } = decodeJournal(data.journalDataAbi)
  if (journal.url !== source || journal.method !== 'GET' || journal.notaryKeyFingerprint !== fingerprint) {
    throw Error('Journal mismatch')
  }
  progress(2)
  const { cid } = await send('/encrypt', { kind: 'raw', data: rawData }) as { cid: string }
  progress(3)
  return await send('/contributions', { owner, journal, journalHash, seal: data.zkProof, rawCID: cid }) as Asset
}
