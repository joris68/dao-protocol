export const source = 'https://api.github.com/user'
export const profileRequest = { url: source, method: 'GET' }
export const fields = ['public_repos', 'followers', 'following', 'public_gists', 'created_at'] as const
export type Profile = Record<Exclude<typeof fields[number], 'created_at'>, number> & { created_at: string }

export const fingerprint = '0x' + '11'.repeat(32)
