// Pure helpers for `invite-venue-owner` (T14.5), kept free of Deno imports so Vitest can test them.
import { BUTTON_STYLE, escapeHtml } from './emailTemplates.ts'
import { venueSiteBase, type VenueSiteInput } from './venueSite.ts'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** A trimmed, lowercased email, or null when it doesn't look like one. */
export function normalizeInviteEmail(input: unknown): string | null {
  if (typeof input !== 'string') return null
  const email = input.trim().toLowerCase()
  return email.length <= 254 && EMAIL.test(email) ? email : null
}

/** Where the invite link ends up: the venue's own admin area. */
export function inviteRedirectTo(input: VenueSiteInput): string | null {
  const base = venueSiteBase(input)
  return base ? `${base}/admin` : null
}

/** A venue membership role (`venue_members.role`). Staff have the same admin rights as owners for now (T24.1). */
export type MemberRole = 'owner' | 'staff'

export type InviteBody = { ok: true; venueId: string; email: string; role: MemberRole } | { ok: false; error: 'invalid_input' }

/** `role` is optional and defaults to `owner`, so callers from before T24.1 are unchanged. */
export function parseInviteBody(body: unknown): InviteBody {
  const input = (body ?? {}) as { venue_id?: unknown; email?: unknown; role?: unknown }
  const email = normalizeInviteEmail(input.email)
  if (typeof input.venue_id !== 'string' || !UUID.test(input.venue_id) || !email) return { ok: false, error: 'invalid_input' }
  if (input.role !== undefined && input.role !== 'owner' && input.role !== 'staff') return { ok: false, error: 'invalid_input' }
  return { ok: true, venueId: input.venue_id, email, role: input.role ?? 'owner' }
}

/** The role a (re)invite leaves a member with: owner wins, so a staff invite never demotes an owner (T24.1). */
export function mergeMemberRole(existing: MemberRole | null, requested: MemberRole): MemberRole {
  return existing === 'owner' || requested === 'owner' ? 'owner' : 'staff'
}

/** An email that already has an account gets the membership only, no invite email. */
export function inviteOutcome(existingUserId: string | null): { invite: boolean } {
  return { invite: existingUserId === null }
}

type OwnerAccount = { invited_at?: string | null; user_metadata?: Record<string, unknown> | null }

/** What an owner email does for the account (T17.25): set up a new account, a fresh access link, or a welcome. */
export type OwnerEmailKind = 'invite' | 'link' | 'welcome'

/**
 * What a (re)send does for an owner's account: no account gets an account-setup invitation; an account that was invited
 * but never set a password gets a fresh access link (the first may be used up, expired or never delivered); any other
 * account signs in on its own, so it gets a welcome email with the venue's sign-in URL and no password reset (T17.25).
 * The password rule matches the app's `needsPassword`.
 */
export function ownerLinkAction(user: OwnerAccount | null): OwnerEmailKind {
  if (!user) return 'invite'
  return user.invited_at && user.user_metadata?.password_set !== true ? 'link' : 'welcome'
}

export const OWNER_SUPPORT_EMAIL = 'plotline.admin1@gmail.com'
export const OWNER_FACEBOOK_URL = 'https://www.facebook.com/profile.php?id=61595759948011'
export const OWNER_MESSENGER_URL = 'https://m.me/61595759948011'
export const OWNER_GUIDE_FILE = 'venue-owner-manual-v1.2.pdf'
/** The owner setup walkthrough video (Google Drive, anyone with the link). Linked, not attached: it is about 50 MB. */
export const OWNER_SETUP_VIDEO_URL = 'https://drive.google.com/file/d/1NfonHrIJLTC32LYJFzpGiPqm6k-BnFlY/view'

/** The owner PDF's download link on the venue site (T17.24). */
export function ownerGuideUrl(siteBase: string): string {
  return `${siteBase.replace(/\/+$/, '')}/guides/${OWNER_GUIDE_FILE}`
}

/** Where the function fetches the PDF to attach: OWNER_GUIDE_URL when it is an http(s) URL, else the download link. */
export function ownerGuideSource(siteBase: string, override?: string | null): string {
  const configured = override?.trim()
  return configured && /^https?:\/\/\S+$/.test(configured) ? configured : ownerGuideUrl(siteBase)
}

/**
 * `venueAddress` is the venue's Plotline address (e.g. `forty.plotline.fit`), named so the owner knows which venue it is.
 * `venueStatus` is `venues.status`: only an `active` venue's address is a link, because anon sees "Venue not found" for
 * any other (T16.6).
 */
type OwnerEmailInput = {
  kind: OwnerEmailKind
  venueName: string
  venueUrl: string
  link?: string
  guideUrl: string
  venueAddress?: string
  venueStatus?: string
  /** Who the email is for; defaults to `owner` (T24.1). */
  role?: MemberRole
}

const COPY: Record<OwnerEmailKind, { subject: (venue: string) => string; intro: (venue: string) => string; button: string; does: string }> = {
  invite: {
    subject: (venue) => `Set up your Plotline account for ${venue}`,
    intro: (venue) => `Welcome to Plotline! You've been added as the owner of ${venue}, where you'll manage your venue’s courts, schedule, bookings and payments.`,
    button: 'Set up your account',
    does: 'Click the button to sign in and choose your password. This link can only be used once and will expire. If it no longer works, reply to this email and we’ll send you a new one.',
  },
  link: {
    subject: (venue) => `Your fresh Plotline access link for ${venue}`,
    intro: (venue) => `Here is a fresh access link to ${venue} on Plotline, where you manage its courts, schedule, bookings and payments.`,
    button: 'Sign in and set your password',
    does: 'Click the button to sign in and choose your password. This link can only be used once and will expire. If it no longer works, reply to this email and we’ll send you a new one.',
  },
  welcome: {
    subject: (venue) => `Welcome to ${venue} on Plotline`,
    intro: (venue) => `You've been added as the owner of ${venue} on Plotline, where you manage its courts, schedule, bookings and payments.`,
    button: 'Sign in to your venue',
    does: 'The button opens the venue admin sign-in page. Sign in with your usual email and password or Google account.',
  },
}

const ONE_USE = 'Click the button to sign in and choose your password. This link can only be used once and will expire. If it no longer works, reply to this email and we’ll send you a new one.'

// Staff emails (T24.1): no setup checklist or publish steps, and the owner manual is linked, not attached.
const STAFF_COPY: typeof COPY = {
  invite: {
    subject: (venue) => `Set up your Plotline staff account for ${venue}`,
    intro: (venue) => `Welcome to Plotline! You've been added as staff at ${venue}, where you'll help manage the venue’s bookings and payments.`,
    button: 'Set up your account',
    does: ONE_USE,
  },
  link: {
    subject: (venue) => `Your fresh Plotline staff access link for ${venue}`,
    intro: (venue) => `Here is a fresh access link to ${venue} on Plotline, where you've been added as staff.`,
    button: 'Sign in and set your password',
    does: ONE_USE,
  },
  welcome: {
    subject: (venue) => `You've been added as staff at ${venue} on Plotline`,
    intro: (venue) => `You've been added as staff at ${venue} on Plotline, where you can help manage the venue’s bookings and payments.`,
    button: 'Sign in to your venue',
    does: COPY.welcome.does,
  },
}

/** The branded email an owner gets for each account state (T17.25): the button first, then what happens next (T16.6). */
export function ownerEmail(input: OwnerEmailInput): { subject: string; html: string; text: string } {
  if (input.role === 'staff') return staffEmail(input)
  const venue = input.venueName.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim() || 'your venue'
  const copy = COPY[input.kind]
  const target = input.kind === 'welcome' ? input.venueUrl : (input.link ?? '')
  const live = input.venueStatus === 'active'
  const address = input.venueAddress?.replace(/\s+/g, '').trim()
  const a = (href: string, label: string, style?: string) =>
    `<a href="${escapeHtml(href)}"${style ? ` style="${style}"` : ''}>${escapeHtml(label)}</a>`

  // A draft venue shows "Venue not found" until it is published, so its address is plain text and goes last.
  // An active venue was set up by Plotline and soft-launched: the owner checks it, then we launch together (T41.3).
  const signIn = input.kind === 'welcome' ? 'Sign in with the button above.' : 'Set up your account with the button above.'
  const steps = (where: (address: string) => string) =>
    live
      ? [
          signIn,
          `Check your booking page${address ? ` at ${where(address)}` : ''}: your courts, rates and payment instructions above all, and tell us what to change.`,
          'Then we launch together and walk your team through approving a payment proof, changing a rate and blocking a court.',
        ]
      : [
          signIn,
          'Complete the setup checklist in your venue admin.',
          address ? `Publish your venue, and your booking page goes live at ${where(address)}.` : 'Publish your venue, and your booking page goes live.',
        ]
  const siteLink = (label: string) => (live ? a(new URL('/', input.venueUrl).href, label) : escapeHtml(label))

  const guide = `Your venue owner guide is attached to help you get started, from setting up your venue to managing day-to-day operations. You can also download the guide here: ${input.guideUrl}`
  const video = `Prefer to watch? Our owner setup video walks you through it step by step. Play it alongside your venue admin and set up your own venue account as you go: ${OWNER_SETUP_VIDEO_URL}`
  const help = `Need a hand? Reply to this email or contact us at ${OWNER_SUPPORT_EMAIL}. We’re also available on Facebook (${OWNER_FACEBOOK_URL}) and Messenger (${OWNER_MESSENGER_URL}).`
  const walkthrough = 'If you’d prefer a guided walkthrough, let us know and we’ll arrange a call.'
  const text = [
    copy.intro(venue),
    `${copy.button}: ${target}`,
    copy.does,
    ['What happens next:', ...steps((x) => x).map((step, i) => `${i + 1}. ${step}`)].join('\n'),
    guide,
    video,
    help,
    walkthrough,
    'See you on court,\nThe Plotline team',
  ].join('\n\n')
  const html = [
    `<p>${copy.intro(`<strong>${escapeHtml(venue)}</strong>`)}</p>`,
    `<p>${a(target, copy.button, BUTTON_STYLE)}</p>`,
    `<p>${escapeHtml(copy.does)}</p>`,
    '<p><strong>What happens next</strong></p>',
    `<ol>${steps(siteLink).map((step) => `<li>${step}</li>`).join('')}</ol>`,
    `<p>Your <strong>venue owner guide</strong> is attached to help you get started, from setting up your venue to managing day-to-day operations. You can also ${a(input.guideUrl, 'download the guide here')}.</p>`,
    `<p>Prefer to watch? Our ${a(OWNER_SETUP_VIDEO_URL, 'owner setup video')} walks you through it step by step. Play it alongside your venue admin and set up your own venue account as you go.</p>`,
    `<p>Need a hand? Reply to this email or contact us at ${a(`mailto:${OWNER_SUPPORT_EMAIL}`, OWNER_SUPPORT_EMAIL)}. We’re also available on ${a(OWNER_FACEBOOK_URL, 'Facebook')} and ${a(OWNER_MESSENGER_URL, 'Messenger')}.</p>`,
    `<p>${escapeHtml(walkthrough)}</p>`,
    '<p>See you on court,<br><strong>The Plotline team</strong></p>',
  ].join('')
  return { subject: copy.subject(venue), html, text }
}

/** The email a venue's staff member gets for each account state (T24.1). */
function staffEmail(input: OwnerEmailInput): { subject: string; html: string; text: string } {
  const venue = input.venueName.replace(/[\r\n]+/g, ' ').replace(/\s+/g, ' ').trim() || 'your venue'
  const copy = STAFF_COPY[input.kind]
  const target = input.kind === 'welcome' ? input.venueUrl : (input.link ?? '')
  const live = input.venueStatus === 'active'
  const address = input.venueAddress?.replace(/\s+/g, '').trim()
  const a = (href: string, label: string, style?: string) =>
    `<a href="${escapeHtml(href)}"${style ? ` style="${style}"` : ''}>${escapeHtml(label)}</a>`

  // Only an active venue's address is a link: anon sees "Venue not found" for any other (T16.6).
  const steps = (where: (address: string) => string) => [
    input.kind === 'welcome' ? 'Sign in with the button above.' : 'Set up your account with the button above.',
    'Manage bookings and payments in the venue admin.',
    ...(address
      ? [live ? `The venue’s booking page is at ${where(address)}.` : `The venue’s booking page will be at ${where(address)} once it goes live.`]
      : []),
  ]
  const siteLink = (label: string) => (live ? a(new URL('/', input.venueUrl).href, label) : escapeHtml(label))

  const guide = `The venue owner guide explains how the venue admin works. You can download it here: ${input.guideUrl}`
  const help = `Need a hand? Reply to this email or contact us at ${OWNER_SUPPORT_EMAIL}. We’re also available on Facebook (${OWNER_FACEBOOK_URL}) and Messenger (${OWNER_MESSENGER_URL}).`
  const walkthrough = 'If you’d prefer a guided walkthrough, let us know and we’ll arrange a call.'
  const text = [
    copy.intro(venue),
    `${copy.button}: ${target}`,
    copy.does,
    ['What happens next:', ...steps((x) => x).map((step, i) => `${i + 1}. ${step}`)].join('\n'),
    guide,
    help,
    walkthrough,
    'See you on court,\nThe Plotline team',
  ].join('\n\n')
  const html = [
    `<p>${copy.intro(`<strong>${escapeHtml(venue)}</strong>`)}</p>`,
    `<p>${a(target, copy.button, BUTTON_STYLE)}</p>`,
    `<p>${escapeHtml(copy.does)}</p>`,
    '<p><strong>What happens next</strong></p>',
    `<ol>${steps(siteLink).map((step) => `<li>${step}</li>`).join('')}</ol>`,
    `<p>The <strong>venue owner guide</strong> explains how the venue admin works. You can ${a(input.guideUrl, 'download the guide here')}.</p>`,
    `<p>Need a hand? Reply to this email or contact us at ${a(`mailto:${OWNER_SUPPORT_EMAIL}`, OWNER_SUPPORT_EMAIL)}. We’re also available on ${a(OWNER_FACEBOOK_URL, 'Facebook')} and ${a(OWNER_MESSENGER_URL, 'Messenger')}.</p>`,
    `<p>${escapeHtml(walkthrough)}</p>`,
    '<p>See you on court,<br><strong>The Plotline team</strong></p>',
  ].join('')
  return { subject: copy.subject(venue), html, text }
}
