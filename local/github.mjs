import { createHash, randomBytes } from 'node:crypto'
import { source, fields } from '../client/src/lib/github.ts'

const sample = { public_repos: 42, followers: 128, following: 56, public_gists: 8, created_at: '2018-03-15T10:30:00Z' }
const random = () => randomBytes(32).toString('base64url')
const ttl = 600

export function github(env = process.env, request = fetch) {
  const id = env.GITHUB_CLIENT_ID
  const secret = env.GITHUB_CLIENT_SECRET
  if (!!id !== !!secret) throw Error('Set both GitHub OAuth credentials or neither')
  const callback = 'http://localhost:' + (env.CLIENT_PORT || 5173) + '/github/callback'
  const sessions = new Map()

  function redirect(res, location, session) {
    const key = random()
    if (session) {
      sessions.set(key, session)
      setTimeout(() => sessions.delete(key), ttl * 1000).unref()
    }
    res.writeHead(303, {
      Location: location,
      'Referrer-Policy': 'no-referrer',
      'Set-Cookie': 'dao_github=' + key + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + (session ? ttl : 0),
    }).end()
  }

  async function load(code, verifier) {
    const token = await request('https://github.com/login/oauth/access_token', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { Accept: 'application/json' },
      body: new URLSearchParams({ client_id: id, client_secret: secret, code,
        code_verifier: verifier, redirect_uri: callback }),
    })
    if (!token.ok) throw Error('Token exchange failed')
    const { access_token } = await token.json()
    if (!access_token) throw Error('GitHub authorization failed')
    const response = await request(source, {
      redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { Authorization: 'Bearer ' + access_token, Accept: 'application/vnd.github+json' },
    })
    if (!response.ok) throw Error('GitHub profile unavailable')
    const data = await response.json()
    return Object.fromEntries(fields.map(field => {
      const value = data[field]
      if (field === 'created_at' ? typeof value !== 'string' || !Number.isFinite(Date.parse(value))
        : !Number.isSafeInteger(value) || value < 0) throw Error('Invalid GitHub profile')
      return [field, value]
    }))
  }

  return {
    profile(key) {
      return id ? sessions.get(key)?.profile ?? null : sample
    },
    async authorize(path, res, key) {
      const url = new URL(path, callback)
      if (!id || !['/github/start', '/github/callback'].includes(url.pathname)) {
        return res.writeHead(404).end()
      }
      const session = sessions.get(key)
      sessions.delete(key)
      if (url.pathname === '/github/start') {
        const state = random()
        const verifier = random()
        const query = new URLSearchParams({ client_id: id, redirect_uri: callback, state,
          scope: '', code_challenge_method: 'S256',
          code_challenge: createHash('sha256').update(verifier).digest('base64url') })
        return redirect(res, 'https://github.com/login/oauth/authorize?' + query, { state, verifier })
      }
      const code = url.searchParams.get('code')
      if (code && session?.verifier && session.state === url.searchParams.get('state')) {
        try {
          const profile = await load(code, session.verifier)
          return redirect(res, '/#github', { profile })
        } catch { /* Never forward provider errors or credentials. */ }
      }
      return redirect(res, '/#github-error')
    },
    enabled: Boolean(id),
  }
}
