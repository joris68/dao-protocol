import { StorageError } from './storage-error.ts'
export const isCID = (name: unknown): name is string => typeof name === 'string' && /^b[a-z2-7]{58}$/.test(name)

export async function request(url: string, options: RequestInit, message: string) {
  try {
    const response = await fetch(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(15000) })
    if (!response.ok) throw new StorageError(message)
    return Buffer.from(await response.arrayBuffer())
  } catch {
    // Never propagate provider responses or request credentials to the client.
    throw new StorageError(message)
  }
}

export function uploadForm(bytes: Buffer) {
  const body = new FormData()
  body.append('file', new Blob([new Uint8Array(bytes)]), 'encrypted.bin')
  return body
}

/** The access layer only exchanges ciphertext and CIDv1 strings with storage. */
export interface StorageRepository {
  pin(bytes: Buffer): Promise<string>
  retrieve(cid: string): Promise<Buffer>
}
