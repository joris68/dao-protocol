import { contribute } from '../client/src/lib/contribution.ts'

const [owner, mode] = process.argv.slice(2)
const result = await contribute(owner, async (path, body) => {
  if (path === '/contributions' && mode === 'fail') body.seal = '0x00'
  const response = await fetch('http://127.0.0.1:8787' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  })
  if (!response.ok) throw Error(await response.text())
  return response.json()
}, () => {})
console.log(JSON.stringify(result))
