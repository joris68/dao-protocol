import { accessUrl } from './endpoint.mjs'

const response = await fetch(accessUrl + '/chain', {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
})
process.exitCode = response.ok ? 0 : 1
