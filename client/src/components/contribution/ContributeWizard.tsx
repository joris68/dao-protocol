import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useQueryData } from '@/hooks/useQueryData'
import { sellers, source } from '@/lib/contribution'

const stages = ['Requesting web proof', 'Compressing proof', 'Encrypting and storing', 'Submitting to registry']

export function ContributeWizard({ onClose }: { onClose: () => void }) {
  const [owner, setOwner] = useState(sellers[0])
  const { assets, error, offline, step, submit } = useQueryData()
  const records = assets.filter(a => a.owner === owner)
  const submitted = records.some(a => a.status !== 'Failed')

  return (
    <section className="w-full max-w-2xl rounded-2xl border border-purple-400/30 bg-card p-6 text-left space-y-5">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-xl">Local contribution</h2>
        <Button variant="ghost" disabled={step !== null} onClick={onClose}>Close</Button>
      </div>
      <p className="text-sm text-muted-foreground">
        Simulated accounts, web proofs, chain and attestation. Only synthetic data is used.
      </p>
      <div className="flex gap-2">
        {sellers.map((address, i) => (
          <Button key={address} variant={owner === address ? 'default' : 'outline'}
            aria-pressed={owner === address} disabled={step !== null}
            onClick={() => setOwner(address)}>Seller {i + 1} · {address.slice(0, 6)}</Button>
        ))}
      </div>
      <div className="bg-muted rounded-xl p-4 text-sm space-y-2">
        <div className="font-medium">Exchange information · ETH/USDC</div>
        <div className="break-all text-muted-foreground">{source}</div>
        <code>timezone = UTC</code>
      </div>
      {offline && <p role="alert">Access service offline. Start Docker Compose to connect.</p>}
      {error && <p role="alert" className="text-red-400">{error}</p>}
      {!submitted && <Button className="bg-purple-600 text-white" disabled={step !== null || offline}
        onClick={() => submit(owner)}>{step === null ? 'Prove and contribute' : stages[step] + '…'}</Button>}
      <div aria-live="polite">
        {records.map(asset => (
          <article key={asset.id} className="border-t py-3 space-y-2">
            <h3 className="font-medium">Asset #{asset.id} · {asset.status}</h3>
            {asset.status === 'Contributed' && <p>Waiting for the local transformation worker…</p>}
            {asset.status === 'Failed' && <p>Proof rejected. This file will be skipped.</p>}
            <p className="text-xs break-all text-muted-foreground">Encrypted input · {asset.rawCID}</p>
            {asset.transformedCID && <p className="text-xs break-all text-purple-300">
              Encrypted records · {asset.transformedCID}</p>}
          </article>
        ))}
      </div>
    </section>
  )
}
