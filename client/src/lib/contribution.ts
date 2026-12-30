import { source, fingerprint, fields, type Profile } from '../config.ts'
import { decodeJournal } from './journal.ts'

export type Asset = {
  id: number
  owner: string
  rawCID: string
  transformedCID: string
  status: 'Failed' | 'Contributed' | 'Finished'
}

type Send = (path: string, body: object) => Promise<unknown>
export async function contribute(owner: string, send: Send, progress: (step: number) => void, preview?: Profile) {
  progress(0)
  const presentation = await send('/prove', { url: source, method: 'GET' })
  progress(1)
  const { data } = await send('/compress-web-proof', {
    presentation, extraction: { 'response.body': { jmespath: fields } },
  }) as { data: { journalDataAbi: string, zkProof: string } }
  const { journal, rawData, journalHash } = decodeJournal(data.journalDataAbi)
  if (journal.url !== source || journal.method !== 'GET' || journal.notaryKeyFingerprint !== fingerprint) {
    throw Error('Journal mismatch')
  }
  if (preview && rawData !== JSON.stringify(preview)) throw Error('Profile changed. Review it and retry.')
  progress(2)
  const receipt = await send('/encrypt', { kind: 'raw', data: rawData, journal, owner }) as {
    cid: string, journalHash: string, signature: string
  }
  if (receipt.journalHash !== journalHash) throw Error('Encryption receipt journal mismatch')
  progress(3)
  return await send('/contributions', { owner, journal, journalHash, seal: data.zkProof, rawCID: receipt.cid, signature: receipt.signature }) as Asset
}
