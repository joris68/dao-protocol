// Shared by Vite and the local Node proof fixture. Only public values belong here.
declare const process: { env: { SOURCE_URL?: string } }
const defaultSource = 'https://data-api.binance.vision/api/v3/exchangeInfo?symbol=ETHUSDC'
export const source = (import.meta.env ? import.meta.env.VITE_SOURCE_URL : process.env.SOURCE_URL) || defaultSource
export const apiBase = (import.meta.env?.VITE_API_BASE || '/api').replace(/\/+$/, '')
export const fingerprint = '0x' + '11'.repeat(32)
export const sellers = ['0x' + 'aa'.repeat(20), '0x' + 'bb'.repeat(20)]
