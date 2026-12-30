import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { github } from './github.mjs'

const env = { GITHUB_CLIENT_ID: 'test-client', GITHUB_CLIENT_SECRET: 'test-secret' }

async function redirect(provider, path, key) {
  let headers
  await provider.authorize(path, {
    writeHead(status, values) {
      assert.equal(status, 303)
      headers = values
      return { end() {} }
    },
  }, key)
  assert.match(headers['Set-Cookie'], /HttpOnly; SameSite=Lax/)
  return { key: headers['Set-Cookie'].split(';')[0].split('=')[1], url: headers.Location }
}

test('GitHub OAuth uses PKCE and retains only public profile fields', async () => {
  const profile = { public_repos: 5, followers: 0, following: 12, public_gists: 0, created_at: '2021-01-01T00:00:00Z' }
  const calls = []
  const provider = github(env, async (url, options) => {
    calls.push({ url, options })
    return Response.json(calls.length === 1 ? { access_token: 'test-token' }
      : { ...profile, login: 'private', email: 'private', id: 123 })
  })
  const start = await redirect(provider, '/github/start')
  const query = new URL(start.url).searchParams
  assert.equal(query.get('scope'), '')
  const callback = '/github/callback?code=example&state=' + query.get('state')
  const result = await redirect(provider, callback, start.key)
  assert.equal(result.url, '/#github')
  assert.deepEqual(provider.profile(result.key), profile)
  assert.equal(provider.profile(start.key), null)
  assert.equal(calls[0].url, 'https://github.com/login/oauth/access_token')
  const verifier = calls[0].options.body.get('code_verifier')
  assert.equal(createHash('sha256').update(verifier).digest('base64url'), query.get('code_challenge'))
  assert.equal(calls[1].url, 'https://api.github.com/user')
  assert.equal(calls[1].options.headers.Authorization, 'Bearer test-token')
  assert.equal((await redirect(provider, callback, start.key)).url, '/#github-error')
  assert.equal(calls.length, 2)
})

test('invalid OAuth state never requests a token or falls back to sample data', async () => {
  let called = false
  const provider = github(env, () => { called = true })
  const start = await redirect(provider, '/github/start')
  const result = await redirect(provider, '/github/callback?code=test&state=wrong', start.key)
  assert.equal(result.url, '/#github-error')
  assert.equal(provider.profile(result.key), null)
  assert.equal(called, false)
  assert.throws(() => github({ GITHUB_CLIENT_ID: 'missing-secret' }))
})
