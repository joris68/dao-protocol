import type { Profile } from '@/lib/github'
import { useEffect, useState } from 'react'
import { contribute, type Asset } from '@/lib/contribution'
import { post } from '@/lib/api'

const send = post.bind(null, import.meta.env.VITE_API_BASE)

export type Preview = { oauth: boolean, profile: Profile | null, provider: string }

export function useGithubContribution() {
  const [preview, setPreview] = useState<Preview>()
  const [assets, setAssets] = useState<Asset[]>([])
  const [error, setError] = useState(location.hash === '#github-error' ? 'GitHub sign-in failed or was cancelled.' : '')
  const [offline, setOffline] = useState(false)
  const [step, setStep] = useState<number | null>(null)
  useEffect(() => {
    let closed = false
    let timeout: ReturnType<typeof setTimeout>
    async function refresh() {
      try {
        const [chain, current] = await Promise.all([send('/chain', {}), send('/profile', {})])
        if (!closed) {
          setPreview(current)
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
    if (!preview?.profile) return
    setError('')
    try {
      const asset = await contribute(owner, send, setStep, preview.profile)
      setAssets(current => [...current.filter(a => a.id !== asset.id), asset])
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Contribution failed')
    } finally {
      setStep(null)
    }
  }
  return { preview, assets, error, offline, step, submit }
}
