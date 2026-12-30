import { post } from '../client/src/lib/api.ts'
import { accessUrl } from './endpoint.mjs'
import { contribute } from '../client/src/lib/contribution.ts'

const [owner, mode] = process.argv.slice(2)
const result = await contribute(owner, async (path, body) => {
  if (path === '/contributions') {
    if (mode === 'prepare') return body
    if (mode === 'fail') body.seal = '0x00'
  }
  return post(accessUrl, path, body)
}, () => {})
console.log(JSON.stringify(result))
