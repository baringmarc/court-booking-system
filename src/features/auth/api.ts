import type { AcceptType } from '../../lib/acceptLink'
import { unwrap } from '../../lib/queryClient'
import { supabase } from '../../lib/supabase'
import type { Profile } from './AuthContext'

/** Email + password sign-in. Throws the Supabase AuthError (its message is readable). */
export async function signInWithPassword(email: string, password: string): Promise<void> {
  const { error } = await supabase.auth.signInWithPassword({ email, password })
  if (error) throw error
}

/** The signed-in user's profile (role included). Throws if it can't be loaded. */
export async function fetchProfile(id: string): Promise<Profile | null> {
  return unwrap(await supabase.from('profiles').select('*').eq('id', id).maybeSingle())
}

/** The venues the user is staff or owner of (their own venue_members rows). Admin rights come from these (T12.10). */
export async function fetchAdminVenueIds(userId: string): Promise<string[]> {
  const rows = unwrap(await supabase.from('venue_members').select('venue_id').eq('user_id', userId).order('venue_id'))
  return rows.map((r) => r.venue_id)
}

/** The venues the user owns (their own venue_members rows with role 'owner'). Staff see operations only (T43.1). */
export async function fetchOwnerVenueIds(userId: string): Promise<string[]> {
  const rows = unwrap(
    await supabase.from('venue_members').select('venue_id').eq('user_id', userId).eq('role', 'owner').order('venue_id'),
  )
  return rows.map((r) => r.venue_id)
}

/** Whether the user is a platform admin (RLS lets them read only their own `platform_admins` row). */
export async function fetchIsPlatformAdmin(userId: string): Promise<boolean> {
  const row = unwrap(await supabase.from('platform_admins').select('user_id').eq('user_id', userId).maybeSingle())
  return row !== null
}

/** The venues the user belongs to, by slug, for the admin venue switcher (T13.4). */
export async function fetchMemberVenues(userId: string): Promise<{ id: string; slug: string }[]> {
  const rows = unwrap(await supabase.from('venue_members').select('venue_id, venues(id, slug)').eq('user_id', userId))
  return rows
    .flatMap((r) => (r.venues ? [{ id: r.venues.id, slug: r.venues.slug }] : []))
    .sort((a, b) => a.slug.localeCompare(b.slug))
}

/**
 * Signs in with an emailed accept link's token hash (T53.1). Throws the AuthError (an expired or used link is
 * `otp_expired`), or an Error if Supabase returned no session.
 */
export async function verifyEmailLink(tokenHash: string, type: AcceptType): Promise<void> {
  const { data, error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
  if (error) throw error
  if (!data.session) throw new Error('No session came back from the link.')
}

/**
 * Asks Supabase to email a password-reset link (T53.3). The email's button opens the venue's own `/admin/accept` page
 * (the recovery template, `supabase/templates/recovery.html`), so the link stays unspent until the owner presses it.
 * Supabase answers 200 for an address with no account (and sends nothing), so success says nothing about the account.
 * Throws the AuthError.
 */
export async function requestPasswordReset(email: string): Promise<void> {
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/admin/accept` })
  if (error) throw error
}

/** Sets the signed-in user's password and flags it, so an invited owner isn't asked again (T14.5b). Throws the AuthError. */
export async function setPassword(password: string): Promise<void> {
  const { error } = await supabase.auth.updateUser({ password, data: { password_set: true } })
  if (error) throw error
}
