import { StorageError } from './storage-error.ts'
import { isCID, request, uploadForm, type StorageRepository } from "./repository.ts"

export function createRepository({ api, gateway, jwt }: { api: string, gateway: string, jwt: string }): StorageRepository {
  return {
    async pin(bytes) {
      const body = uploadForm(bytes)
      body.append('network', 'public')
      const result = await request(api + '/v3/files', {
        method: 'POST', headers: { Authorization: 'Bearer ' + jwt }, body,
      }, 'Pinata upload failed')
      let cid
      try { cid = JSON.parse(result.toString()).data?.cid } catch { /* checked below */ }
      if (!isCID(cid)) throw new StorageError('Invalid CID from Pinata')
      return cid
    },
    async retrieve(cid) {
      if (!isCID(cid)) throw Error('Invalid CID')
      // Public encrypted IPFS files never need the upload JWT at the gateway.
      return request(gateway + '/ipfs/' + cid, {}, 'Pinata download failed')
    },
  }
}
