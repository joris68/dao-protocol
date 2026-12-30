function baseURL(value: string | undefined, key: string, remote = false) {
  let url
  try { url = new URL(value ?? "") } catch { throw Error('Invalid or missing ' + key) }
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)
  if (url.username || url.password || url.search || url.hash ||
      !(url.protocol === 'https:' || (url.protocol === 'http:' && (!remote || local)))) {
    throw Error('Invalid or insecure ' + key)
  }
  return url.href.replace(/\/+$/, '')
}

export function storageConfig(env: NodeJS.ProcessEnv = process.env) {
  const provider = env.STORAGE_PROVIDER ?? 'kubo'
  switch (provider) {
    case 'kubo':
      return { provider, api: baseURL(env.KUBO_API || 'http://127.0.0.1:5001', 'KUBO_API') } as const
    case 'pinata': {
      const jwt = env.PINATA_JWT?.trim()
      if (!jwt) throw Error('PINATA_JWT is required for Pinata')
      return {
        provider, jwt,
        api: baseURL(env.PINATA_UPLOAD_URL || 'https://uploads.pinata.cloud', 'PINATA_UPLOAD_URL', true),
        gateway: baseURL(env.PINATA_GATEWAY_URL, 'PINATA_GATEWAY_URL', true),
      } as const
    }
    default: throw Error('STORAGE_PROVIDER must be kubo or pinata')
  }
}
