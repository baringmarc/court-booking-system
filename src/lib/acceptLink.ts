// The venue's /admin/accept page (T53.1): an emailed invite, fresh access or password-reset link (T53.3) opens it with
// Supabase's hashed token, and only its button uses the token. A mail scanner's or preview's GET loads the page and leaves
// the token alone.

/** The link types the page takes: an invite, a fresh access link and a password reset. */
export type AcceptType = 'invite' | 'magiclink' | 'recovery'

const TYPES: readonly AcceptType[] = ['invite', 'magiclink', 'recovery']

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

/** True for the forgot-password page's path, which `main.tsx` also mounts on its own, before the venue and the router (T53.3). */
export function isForgotPasswordPath(pathname: string): boolean {
  return /^\/admin\/forgot-password\/?$/.test(pathname)
}
