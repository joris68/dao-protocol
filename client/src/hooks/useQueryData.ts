import { useEffect, useState } from 'react'
import { contribute, type Asset } from '@/lib/contribution'

async function send(path: string, body: object) {
  const response = await fetch('/api' + path, {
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

export function useQueryData() {
  const [assets, setAssets] = useState<Asset[]>([])
  const [error, setError] = useState('')
  const [offline, setOffline] = useState(false)
  const [step, setStep] = useState<number | null>(null)
  useEffect(() => {
    let closed = false
    let timeout: ReturnType<typeof setTimeout>
    async function refresh() {
      try {
        const chain = await send('/chain', {})
        if (!closed) {
          setAssets(chain.assets)
          setOffline(false)
        }
      } catch {
        if (!closed) setOffline(true)
      } finally {
        if (!closed) timeout = setTimeout(refresh, 2000)
      }
    }
    void refresh()
    return () => { closed = true; clearTimeout(timeout) }
  }, [])

  async function submit(owner: string) {
    setError('')
    try {
      const asset = await contribute(owner, send, setStep)
      setAssets(current => [...current.filter(a => a.id !== asset.id), asset])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Contribution failed')
    } finally {
      setStep(null)
    }
  }
  return { assets, error, offline, step, submit }
}
