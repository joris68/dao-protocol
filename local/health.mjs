import { config } from './config.mjs'

const response = await fetch(config.url + '/chain', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
})
process.exitCode = response.ok ? 0 : 1
