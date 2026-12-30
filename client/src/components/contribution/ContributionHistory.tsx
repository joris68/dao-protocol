import type { Asset } from '@/lib/contribution'

export function ContributionHistory({ records }: { records: Asset[] }) {
  return (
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
  )
}
