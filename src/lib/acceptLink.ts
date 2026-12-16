// The venue's /admin/accept page (T53.1): an emailed invite or fresh access link opens it with Supabase's hashed token,
// and only its button signs the owner in. A mail scanner's or preview's GET loads the page and leaves the token alone.

/** The link types the page takes. T53.3 adds `recovery`. */
export type AcceptType = 'invite' | 'magiclink'

const TYPES: readonly AcceptType[] = ['invite', 'magiclink']

/** The token hash and type of an accept link's query, or null when either is missing, blank or not allowed. */
export function parseAcceptParams(search: string): { tokenHash: string; type: AcceptType } | null {
  const params = new URLSearchParams(search)
  const tokenHash = params.get('token_hash') ?? ''
  const type = params.get('type') ?? ''
  if (!tokenHash.trim() || !TYPES.includes(type as AcceptType)) return null
  return { tokenHash, type: type as AcceptType }
}

/** True for the accept page's path, which `main.tsx` mounts on its own, before the venue and the router. */
export function isAcceptPath(pathname: string): boolean {
  return /^\/admin\/accept\/?$/.test(pathname)
}
