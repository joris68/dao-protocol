import type { StorageRepository } from './repository.ts'
import type { storageConfig } from './config.ts'

export async function loadRepository(config: ReturnType<typeof storageConfig>): Promise<StorageRepository> {
  switch (config.provider) {
    case 'kubo': return (await import('./kubo.ts')).createRepository(config)
    case 'pinata': return (await import('./pinata.ts')).createRepository(config)
    default: throw Error('Unsupported storage provider')
  }
}
