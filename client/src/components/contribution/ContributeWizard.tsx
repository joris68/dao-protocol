import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useQueryData } from '@/hooks/useQueryData'
import { sellers, source } from '@/config'

const stages = ['Requesting web proof', 'Compressing proof', 'Encrypting and storing', 'Submitting to registry']

export function ContributeWizard({ onClose }: { onClose: () => void }) {
  const [owner, setOwner] = useState(sellers[0])
  const { preview, assets, error, offline, step, submit } = useQueryData()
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
      <div className="bg-muted rounded-xl p-4 text-sm space-y-2">
        <div className="font-medium">GitHub profile {preview && (preview.oauth ? '· OAuth' : '· Sample data')}</div>
        <div className="break-all text-muted-foreground">{source}</div>
        {profile ? (
          <dl className="grid grid-cols-2 gap-2">
            <dt>Public repositories</dt><dd>{profile.public_repos}</dd>
            <dt>Followers</dt><dd>{profile.followers}</dd>
            <dt>Following</dt><dd>{profile.following}</dd>
            <dt>Public gists</dt><dd>{profile.public_gists}</dd>
            <dt>Account created</dt><dd>{profile.created_at}</dd>
          </dl>
        ) : preview?.oauth && (
          <a className="block underline" href="/github/start">Sign in with GitHub</a>
        )}
        {preview?.oauth && <p>Only these five public fields are contributed. They may identify you.
          Use a test account. The local service can read your profile.</p>}
        {preview?.provider === 'pinata' && <p>Encrypted data will be published to public IPFS.</p>}
      </div>
      {offline && <p role="alert">Access service offline. Start Docker Compose to connect.</p>}
      {error && <p role="alert" className="text-red-400">{error}</p>}
      {!submitted && profile && <Button className="bg-purple-600 text-white" disabled={step !== null || offline}
        onClick={() => submit(owner)}>{step === null ? 'Prove and contribute' : stages[step] + '…'}</Button>}
      <div aria-live="polite">
        {records.map(asset => (
          <article key={asset.id} className="border-t py-3 space-y-2">
            <h3 className="font-medium">Asset #{asset.id} · {asset.status}</h3>
            {asset.status === 'Contributed' && <p>Waiting for the local transformation worker…</p>}
            {asset.status === 'Failed' && <p>Proof or encryption receipt rejected. This file will be skipped.</p>}
            <p className="text-xs break-all text-muted-foreground">Encrypted input · {asset.rawCID}</p>
            {asset.transformedCID && <p className="text-xs break-all text-purple-300">
              Encrypted records · {asset.transformedCID}</p>}
          </article>
        ))}
      </div>
    </section>
  )
}
