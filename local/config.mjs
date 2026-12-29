import { storageConfig } from './repositories/config.ts'

const env = process.env
const port = Number(env.ACCESS_PORT ?? 8787)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid ACCESS_PORT')

export const config = {
  host: env.BIND || '127.0.0.1',
  port,
  url: env.ACCESS_URL || 'http://127.0.0.1:' + port,
  dir: env.DATA_DIR || '.local',
  attester: env.MOCK_ATTESTER || 'local-attester',
  measurement: env.MOCK_MEASUREMENT || 'local-compose',
  storage: storageConfig(env),
}
