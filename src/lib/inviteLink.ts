// An owner invite (`auth.admin.inviteUserByEmail`) or the resend that follows it (an admin-generated magic link, T14.5d)
// can only be sent as an implicit-flow link: the session arrives in the URL hash. The client is PKCE (Google, sign-up), and a PKCE client rejects such a hash, so the invitee would land
// signed out. The client is told to ignore invite hashes, and `consumeInviteLink` signs the invitee in before render.

type InviteParams = Record<string, string | undefined>

const LINK_TYPES = ['invite', 'magiclink']

/** The tokens of an invite or sign-in link's hash, or null for any other hash. */
export function parseInviteHash(hash: string): { accessToken: string; refreshToken: string } | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''))
  const accessToken = params.get('access_token')
  const refreshToken = params.get('refresh_token')
  if (!LINK_TYPES.includes(params.get('type') ?? '') || !accessToken || !refreshToken) return null
  return { accessToken, refreshToken }
}

/** True for the URL params of an invite link, which the client must leave alone (`consumeInviteLink` handles it). */
export function isInviteCallback(params: InviteParams): boolean {
  return LINK_TYPES.includes(params.type ?? '') && Boolean(params.access_token && params.refresh_token)
}

type AuthLike = { auth: { setSession(tokens: { access_token: string; refresh_token: string }): Promise<unknown> } }
type LocationLike = { hash: string; pathname: string; search: string }
type HistoryLike = { replaceState(data: unknown, unused: string, url: string): void }

/**
 * True for the hash Supabase's verify endpoint returns when an emailed link was already used or has expired
 * (`#error=access_denied&error_code=otp_expired&…`, T53.2). Links sent before T53.1 still go through that endpoint.
 */
export function isExpiredLinkHash(hash: string): boolean {
  return new URLSearchParams(hash.replace(/^#/, '')).get('error_code') === 'otp_expired'
}

/** True when the query asks the sign-in form to say the emailed link has expired (`?link=expired`, T53.2). */
export function isExpiredLinkSearch(search: string): boolean {
  return new URLSearchParams(search).get('link') === 'expired'
}

const ADMIN_PATH = /^\/admin(\/|$)/

/**
 * A used or expired emailed link lands on the venue's `/admin` with Supabase's error in the hash, and nothing would say
 * why the owner is signed out. On an `/admin` path this replaces the address with `/admin/login?link=expired` (other
 * query params kept, the hash dropped) and returns it, so the sign-in form can explain; `main.tsx` runs it before render
 * and moves the router there too. (The Supabase client has already read the hash by then, on import: it reports a failed
 * URL sign-in, keeps any stored session and leaves the address bar alone, auth-js 2.118.) Any other hash, or the same
 * hash off `/admin`, is left alone (null). Never throws.
 */
export function consumeExpiredLink(location: LocationLike = window.location, history: HistoryLike = window.history): string | null {
  if (!ADMIN_PATH.test(location.pathname) || !isExpiredLinkHash(location.hash)) return null
  const params = new URLSearchParams(location.search)
  params.set('link', 'expired')
  const url = `/admin/login?${params.toString()}`
  try {
    history.replaceState(null, '', url)
  } catch (e) {
    console.error('Could not leave the expired link', e)
  }
  return url
}

/** Signs in with an invite link's tokens, then removes them from the address bar. Never throws. */
export async function consumeInviteLink(
  client: AuthLike,
  location: LocationLike = window.location,
  history: HistoryLike = window.history,
): Promise<void> {
  const tokens = parseInviteHash(location.hash)
  if (!tokens) return
  history.replaceState(null, '', location.pathname + location.search)
  try {
    await client.auth.setSession({ access_token: tokens.accessToken, refresh_token: tokens.refreshToken })
  } catch (e) {
    console.error('Could not sign in from the invite link', e)
  }
}
