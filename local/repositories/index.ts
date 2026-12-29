import type { StorageRepository } from './repository.ts'
import type { storageConfig } from './config.ts'

export async function loadRepository(config: ReturnType<typeof storageConfig>): Promise<StorageRepository> {
  switch (config.environment) {
    case 'local': return (await import('./kubo.ts')).createRepository(config)
    case 'production': return (await import('./pinata.ts')).createRepository(config)
    default: throw Error('Unsupported storage environment')
  }
}
