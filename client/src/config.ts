// Public constants shared by the browser and the local prover.
export const source = 'https://api.github.com/user'
export const fields = ['public_repos', 'followers', 'following', 'public_gists', 'created_at'] as const
export type Profile = Record<Exclude<typeof fields[number], 'created_at'>, number> & { created_at: string }
export const apiBase = (import.meta.env?.VITE_API_BASE || '/api').replace(/\/+$/, '')
export const fingerprint = '0x' + '11'.repeat(32)
export const sellers = ['0x' + 'aa'.repeat(20), '0x' + 'bb'.repeat(20)]
