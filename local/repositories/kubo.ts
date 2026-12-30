import { StorageError } from './storage-error.ts'
import { isCID, request, uploadForm, type StorageRepository } from "./repository.ts"

// The same 256 KiB chunk size must be used for uploads and CID verification.
const options = 'cid-version=1&hash=sha2-256&raw-leaves=true&chunker=size-262144&progress=false'

export function createRepository({ api }: { api: string }): StorageRepository {
  function rpc(path: string, body?: FormData) {
    return request(api + '/api/v0/' + path, { method: 'POST', body },
      'Local IPFS unavailable or object missing')
  }

  // Kubo's add command can store a file or just compute its CID.
  async function add(bytes: Buffer, mode: string) {
    const result = await rpc('add?' + options + '&' + mode, uploadForm(bytes))
    const name = JSON.parse(result.toString()).Hash
    if (!isCID(name)) throw new StorageError('Invalid CID from Kubo')
    return name
  }

  return {
    async pin(bytes) {
      const name = await add(bytes, 'pin=true')
      await rpc('pin/ls?type=recursive&arg=' + name)
      return name
    },
    async retrieve(name) {
      if (!isCID(name)) throw Error('Invalid CID')
      const bytes = await rpc('cat?arg=' + name)
      // Rebuild the UnixFS root without storing a second copy.
      if (await add(bytes, 'only-hash=true&pin=false') !== name) throw new StorageError('CID mismatch')
      return bytes
    },
  }
}
