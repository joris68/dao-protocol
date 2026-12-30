import { ContributionHistory } from './ContributionHistory'
import { GithubPreview } from './GithubPreview'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useGithubContribution } from '@/hooks/useGithubContribution'
import { sellers } from '@/config'

const stages = ['Requesting web proof', 'Compressing proof', 'Encrypting and storing', 'Submitting to registry']

export function ContributeWizard({ onClose }: { onClose: () => void }) {
  const [owner, setOwner] = useState(sellers[0])
  const { preview, assets, error, offline, step, submit } = useGithubContribution()
  const profile = preview?.profile
  const records = assets.filter(a => a.owner === owner)
  const submitted = records.some(a => a.status !== 'Failed')

  return (
    <section className="w-full max-w-2xl rounded-2xl border border-purple-400/30 bg-card p-6 text-left space-y-5">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-xl">Local contribution</h2>
        <Button variant="ghost" disabled={step !== null} onClick={onClose}>Close</Button>
      </div>
      <p className="text-sm text-muted-foreground">
        Seller accounts, proofs, the chain and attestation are simulated.
      </p>
      <div className="flex gap-2">
        {sellers.map((address, i) => (
          <Button key={address} variant={owner === address ? 'default' : 'outline'}
            aria-pressed={owner === address} disabled={step !== null}
            onClick={() => setOwner(address)}>Seller {i + 1} · {address.slice(0, 6)}</Button>
        ))}
      </div>
      <GithubPreview preview={preview} />
      {offline && <p role="alert">Access service offline. Start Docker Compose to connect.</p>}
      {error && <p role="alert" className="text-red-400">{error}</p>}
      {!submitted && profile && <Button className="bg-purple-600 text-white" disabled={step !== null || offline}
        onClick={() => submit(owner)}>{step === null ? 'Prove and contribute' : stages[step] + '…'}</Button>}
      <ContributionHistory records={records} />
    </section>
  )
}
