import type { Preview } from '@/hooks/useGithubContribution'
import { source } from '@/lib/github'

export function GithubPreview({ preview }: { preview?: Preview }) {
  const profile = preview?.profile
  return (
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
  )
}
