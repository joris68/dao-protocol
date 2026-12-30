import { createHash, createHmac, timingSafeEqual } from 'node:crypto'

export const hash = data => createHash('sha256').update(data).digest('hex')
export const mac = (key, data) => createHmac('sha256', key).update(data).digest('hex')
export function check(value, message = 'Invalid request') {
  if (!value) throw Error(message)
}
export function matches(value, expected) {
  return typeof value === 'string' && /^[a-f0-9]{64}$/.test(value) &&
    timingSafeEqual(Buffer.from(value), Buffer.from(expected))
}
