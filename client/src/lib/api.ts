export async function post(apiBase: string, path: string, body: object) {
  const response = await fetch(apiBase + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
  })
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw Error('Start the local access service and try again.')
  }
  const result = await response.json()
  if (!response.ok) throw Error(result.error || 'Local service unavailable')
  return result
}
