export const port = Number(process.env.ACCESS_PORT ?? 8787)
if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error('Invalid ACCESS_PORT')

export const accessUrl = process.env.ACCESS_URL || 'http://127.0.0.1:' + port
