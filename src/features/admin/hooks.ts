import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import {
  adminCancelBooking,
  adminKeys,
  deleteVenueExtra,
  fetchVenueExtras,
  reorderVenueExtras,
  saveVenueExtra,
  type VenueExtra,
  type VenueExtraInput,
  createWalkIn,
  createWalkInGroup,
  fetchActiveMovedParts,
  fetchDailyBookings,
  fetchAdminBookings,
  fetchAdminGroup,
  fetchBookingsForExport,
  fetchBookingsInRange,
  fetchPaymentsForExport,
  fetchEarnings,
  fetchProofQueueCount,
  fetchSchedule,
  fetchClosureConflicts,
  saveSchedule,
  previewScheduleImpact,
  type ScheduleDraft,
  type ScheduleChanges,
  fetchSetupStatus,
  fetchStatementCharges,
  fetchStatementInvoices,
  fetchStatementInvoicePdf,
  fetchStatementSummary,
  publishVenue,
  fetchProofUrl,
  deleteCourt,
  reorderCourts,
  removeBanner,
  removeLogo,
  removeCourtPhoto,
  addCourtPhoto,
  reorderCourtPhotos,
  saveBanner,
  saveLogo,
  saveOpenPlay,
  deleteOpenPlay,
  saveSocialLinks,
  saveInfoSection,
  deleteInfoSection,
  reorderInfoSections,
  savePaymentAccount,
  deletePaymentAccount,
  reorderPaymentAccounts,
  type PaymentAccountInput,
  type QrChange,
  setBuiltinAmenity,
  addCustomAmenity,
  removeAmenity,
  type InfoSectionInput,
  reviewPayment,
  rescheduleBooking,
  type Reschedule,
  type BannerInput,
  type LogoInput,
  type WalkInGroupInput,
  type WalkInInput,
  STATEMENT_PAGE_SIZE,
  createVenueLiveStack,
  fetchRefundsOwedCount,
  updateRefund,
  type UpdateRefundInput,
} from './api'
import { catalogKeys, updateVenueSettings, type Court, type CourtPhotoRow, type CourtWithPhotos, type Sport, type VenueSettings } from '../catalog/api'
import { setCourtOrder } from '../catalog/sportOrder'
import { accountKeys } from '../account/hooks'
import { bookingKeys } from '../booking/hooks'
import { openPlayKeys, type OpenPlayInput } from '../openPlay/api'
import { venueKeys, type Amenity, type InfoSection, type PaymentAccount } from '../venue/api'
import type { AmenityKey } from '../venue/amenities'
import type { SocialPlatform } from '../venue/social'
import { parseEarnings } from './earnings'
import type { BookingFilters } from './bookingFilters'
import { currentVenueId } from '../../lib/currentVenue'

export function useAdminBookings(filters: BookingFilters, timeZone: string | undefined) {
  return useQuery({
    queryKey: adminKeys.bookings(filters),
    queryFn: () => fetchAdminBookings(filters, timeZone!),
    enabled: !!timeZone,
    staleTime: 15_000,
    refetchInterval: 60_000,
  })
}

/** Every court of a checkout (T33.4); off for a booking without a group. */
export function useAdminGroup(groupId: string | null | undefined) {
  return useQuery({
    queryKey: adminKeys.group(groupId ?? ''),
    queryFn: () => fetchAdminGroup(groupId!),
    enabled: !!groupId,
    staleTime: 15_000,
  })
}

export function useProofUrl(path: string | null) {
  return useQuery({
    queryKey: adminKeys.proofUrl(path ?? ''),
    queryFn: () => fetchProofUrl(path!),
    enabled: !!path,
    staleTime: 45_000, // links are valid for 60 s
  })
}

export function useReviewPayment() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ bookingId, approve, note }: { bookingId: string; approve: boolean; note: string | null }) =>
      reviewPayment(bookingId, approve, note),
    onSettled: () => Promise.all([
      qc.invalidateQueries({ queryKey: adminKeys.allBookings() }),
      qc.invalidateQueries({ queryKey: adminKeys.proofQueue() }),
      qc.invalidateQueries({ queryKey: adminKeys.allEarnings() }),
      qc.invalidateQueries({ queryKey: bookingKeys.allAvailability() }),
    ]),
  })
}

export function useAdminCancelBooking() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ bookingId, reason }: { bookingId: string; reason: string }) => adminCancelBooking(bookingId, reason),
    // Cancelling a paid booking records a refund owed (T30.5), so the owed count and earnings change too.
    onSettled: () => Promise.all([
      qc.invalidateQueries({ queryKey: adminKeys.allBookings() }),
      qc.invalidateQueries({ queryKey: adminKeys.refundsOwed() }),
      qc.invalidateQueries({ queryKey: adminKeys.allEarnings() }),
      qc.invalidateQueries({ queryKey: adminKeys.proofQueue() }),
      qc.invalidateQueries({ queryKey: adminKeys.allMovedParts() }),
      qc.invalidateQueries({ queryKey: bookingKeys.allAvailability() }),
    ]),
  })
}

/** Staff move a booking: every view of bookings, the grids, earnings (hours moved days) and the player's pages refresh. */
export function useRescheduleBooking() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: Reschedule) => rescheduleBooking(input),
    onSettled: () => Promise.all([
      qc.invalidateQueries({ queryKey: adminKeys.allBookings() }),
      qc.invalidateQueries({ queryKey: adminKeys.allEarnings() }),
      qc.invalidateQueries({ queryKey: adminKeys.allMovedParts() }),
      qc.invalidateQueries({ queryKey: bookingKeys.allAvailability() }),
      qc.invalidateQueries({ queryKey: bookingKeys.allDetails }),
      qc.invalidateQueries({ queryKey: accountKeys.allMyBookings() }),
    ]),
  })
}

/** The moved parts of a booking that are still booked, for the cancel form's warning. */
export function useActiveMovedParts(bookingId: string, enabled: boolean) {
  return useQuery({
    queryKey: adminKeys.movedParts(bookingId),
    queryFn: () => fetchActiveMovedParts(bookingId),
    enabled,
    staleTime: 15_000,
  })
}

export function useRefundsOwedCount() {
  return useQuery({ queryKey: adminKeys.refundsOwed(), queryFn: fetchRefundsOwedCount, refetchInterval: 60_000 })
}

/** Staff record a refund's outcome: the bookings lists, the owed count, earnings and the player's page refresh. */
export function useUpdateRefund() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: UpdateRefundInput) => updateRefund(input),
    onSettled: () => Promise.all([
      qc.invalidateQueries({ queryKey: adminKeys.allBookings() }),
      qc.invalidateQueries({ queryKey: adminKeys.refundsOwed() }),
      qc.invalidateQueries({ queryKey: adminKeys.allEarnings() }),
      qc.invalidateQueries({ queryKey: bookingKeys.allDetails }),
    ]),
  })
}

export function useProofQueueCount() {
  return useQuery({ queryKey: adminKeys.proofQueue(), queryFn: fetchProofQueueCount, staleTime: 15_000, refetchInterval: 60_000 })
}

/** Reads every booking or payment in [startIso, endIso) for a CSV export (T10.8). */
export function useExportRows() {
  return useMutation({
    mutationFn: async ({ kind, startIso, endIso }: { kind: 'bookings' | 'payments'; startIso: string; endIso: string }) =>
      kind === 'bookings'
        ? { kind, bookings: await fetchBookingsForExport(startIso, endIso) } as const
        : { kind, payments: await fetchPaymentsForExport(startIso, endIso) } as const,
  })
}

/**
 * T40.4: accepted payments in a range (the headline numbers' same-time cut). The end moves with the clock, so the last
 * figures stay on screen while the next range loads.
 */
export function usePaymentsInRange(startIso: string, endIso: string, enabled = true) {
  return useQuery({
    queryKey: adminKeys.paymentsRange(startIso, endIso),
    queryFn: () => fetchPaymentsForExport(startIso, endIso),
    staleTime: 30_000,
    enabled,
    placeholderData: keepPreviousData,
  })
}

/** T48.1: the confirmed bookings played on one venue day, for Reports > Daily bookings. */
export function useDailyBookings(startIso: string, endIso: string) {
  return useQuery({ queryKey: adminKeys.dailyBookings(startIso, endIso), queryFn: () => fetchDailyBookings(startIso, endIso), staleTime: 30_000 })
}

/** T40.4: the light bookings read in a range (the headline numbers' bookings trend). */
export function useBookingsInRange(startIso: string, endIso: string, enabled = true) {
  return useQuery({
    queryKey: adminKeys.bookingsRange(startIso, endIso),
    queryFn: () => fetchBookingsInRange(startIso, endIso),
    staleTime: 30_000,
    enabled,
    placeholderData: keepPreviousData,
  })
}

/** The earnings summary for venue dates from–to (T10.7), parsed (T40.4: the headline numbers read several ranges). */
export function useEarnings(from: string, to: string, enabled = true) {
  return useQuery({ queryKey: adminKeys.earnings(from, to), queryFn: () => fetchEarnings(from, to), select: parseEarnings, staleTime: 30_000, enabled })
}

export function useCreateWalkIn() {
  const qc = useQueryClient()
  return useMutation({
    // One run is a plain walk-in; several are one walk-in group (T49.2).
    mutationFn: (input: WalkInInput | WalkInGroupInput) => ('items' in input ? createWalkInGroup(input) : createWalkIn(input)),
    onSettled: () => Promise.all([
      qc.invalidateQueries({ queryKey: adminKeys.allBookings() }),
      qc.invalidateQueries({ queryKey: adminKeys.allEarnings() }),
      qc.invalidateQueries({ queryKey: bookingKeys.allAvailability() }),
    ]),
  })
}

// --- ordering (T9.4) --------------------------------------------------------------

// Reorders update the screen at once but are saved one at a time (`scope`), so quick repeated presses reach the
// server in order. onMutate is synchronous on purpose: TanStack calls it inside mutate(), so the next press already
// sees the new order. An in-flight refetch is then cancelled without reverting, so it can't overwrite it. Only the last pending reorder refreshes from the server or rolls
// back: an earlier one finishing would otherwise overwrite the newer order on screen, move the row back and
// drop keyboard focus (T9.4 review). The current mutation is still counted by isMutating while it settles.
const MOVE_COURT_KEY = ['move-court'] as const
const SPORT_ORDER_KEY = ['save-sport-order'] as const

/**
 * Saves a sport's courts in a new order (a drag or a menu move, T11.5a). The admin list (all courts) is reordered at
 * once, then refetched; public lists and the /book grid refetch too.
 */
export function useReorderCourts() {
  const qc = useQueryClient()
  const key = catalogKeys.courts(true)
  const isLast = () => qc.isMutating({ mutationKey: MOVE_COURT_KEY }) <= 1
  return useMutation({
    mutationKey: MOVE_COURT_KEY,
    scope: { id: 'move-court' },
    mutationFn: ({ sport, ids }: { sport: Sport; ids: string[] }) => reorderCourts(sport, ids),
    onMutate: ({ sport, ids }) => {
      const previous = qc.getQueryData<Court[]>(key)
      if (previous) qc.setQueryData(key, setCourtOrder(previous, sport, ids))
      void qc.cancelQueries({ queryKey: key }, { revert: false })
      return { previous }
    },
    onError: (_error, _vars, context) => {
      if (isLast() && context?.previous) qc.setQueryData(key, context.previous)
    },
    onSettled: () => {
      if (!isLast()) return
      return Promise.all([
        qc.invalidateQueries({ queryKey: catalogKeys.allCourts() }),
        qc.invalidateQueries({ queryKey: bookingKeys.allAvailability() }),
      ])
    },
  })
}

/** Saves the sport order. Settings update at once; court lists and the /book grid refetch in the new order. */
export function useSaveSportOrder() {
  const qc = useQueryClient()
  const isLast = () => qc.isMutating({ mutationKey: SPORT_ORDER_KEY }) <= 1
  return useMutation({
    mutationKey: SPORT_ORDER_KEY,
    scope: { id: 'save-sport-order' },
    mutationFn: (order: Sport[]) => updateVenueSettings({ sport_order: order }),
    onMutate: (order) => {
      const previous = qc.getQueryData<VenueSettings>(catalogKeys.settings())
      if (previous) qc.setQueryData(catalogKeys.settings(), { ...previous, sport_order: order })
      void qc.cancelQueries({ queryKey: catalogKeys.settings() }, { revert: false })
      return { previous }
    },
    onSuccess: (saved) => {
      if (isLast()) qc.setQueryData(catalogKeys.settings(), saved)
    },
    onError: (_error, _order, context) => {
      if (isLast() && context?.previous) qc.setQueryData(catalogKeys.settings(), context.previous)
    },
    onSettled: () => {
      if (!isLast()) return
      // Settings come from the last save's response (onSuccess); courts and the grid refetch in the new order.
      return Promise.all([
        qc.invalidateQueries({ queryKey: catalogKeys.allCourts() }),
        qc.invalidateQueries({ queryKey: bookingKeys.allAvailability() }),
      ])
    },
  })
}

/** Deletes a court that was never booked (T9.5). Its page and the lists drop it; the /book grid refetches. */
export function useDeleteCourt(courtId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => deleteCourt(courtId),
    onSuccess: () => {
      // Not awaited, so the page can navigate away straight after; the deleted court's own query is dropped.
      qc.removeQueries({ queryKey: catalogKeys.court(courtId) })
      void qc.invalidateQueries({ queryKey: catalogKeys.allCourts() })
      void qc.invalidateQueries({ queryKey: catalogKeys.blackouts() }) // its court blackouts went with it
      void qc.invalidateQueries({ queryKey: bookingKeys.allAvailability() })
    },
  })
}

// --- venue media -----------------------------------------------------------------

const REORDER_PHOTOS_KEY = ['reorder-court-photos'] as const

/** After a gallery change: the court page and every court list (covers on cards) refetch. */
function refreshCourt(qc: QueryClient, courtId: string) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: catalogKeys.court(courtId) }),
    qc.invalidateQueries({ queryKey: catalogKeys.allCourts() }),
  ])
}

/** Adds an already downscaled image (see imageResize.ts) at the given place in the gallery. */
export function useAddCourtPhoto(courtId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ image, sortOrder }: { image: Blob; sortOrder: number }) => addCourtPhoto(courtId, image, sortOrder),
    onSettled: () => refreshCourt(qc, courtId),
  })
}

export function useRemoveCourtPhoto(courtId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (photo: CourtPhotoRow) => removeCourtPhoto(photo),
    onSettled: () => refreshCourt(qc, courtId),
  })
}

/**
 * Reorders the gallery (the first photo is the cover). Same pattern as useReorderCourts: the page updates at once
 * (synchronous onMutate), saves run one at a time, and only the last pending one refetches or rolls back.
 */
export function useReorderCourtPhotos(courtId: string) {
  const qc = useQueryClient()
  const key = catalogKeys.court(courtId)
  const isLast = () => qc.isMutating({ mutationKey: REORDER_PHOTOS_KEY }) <= 1
  return useMutation({
    mutationKey: REORDER_PHOTOS_KEY,
    scope: { id: `reorder-court-photos-${courtId}` },
    mutationFn: (ids: string[]) => reorderCourtPhotos(courtId, ids),
    onMutate: (ids) => {
      const previous = qc.getQueryData<CourtWithPhotos>(key)
      if (previous) {
        const byId = new Map(previous.court_photos.map((p) => [p.id, p]))
        const court_photos = ids.flatMap((id, i) => {
          const photo = byId.get(id)
          return photo ? [{ ...photo, sort_order: i }] : []
        })
        qc.setQueryData<CourtWithPhotos>(key, { ...previous, court_photos })
      }
      void qc.cancelQueries({ queryKey: key }, { revert: false })
      return { previous }
    },
    onError: (_error, _ids, context) => {
      if (isLast() && context?.previous) qc.setQueryData(key, context.previous)
    },
    onSettled: () => (isLast() ? refreshCourt(qc, courtId) : undefined),
  })
}

function useSettingsMediaMutation<V>(run: (vars: V) => Promise<VenueSettings>) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: run,
    onSuccess: (saved) => qc.setQueryData(catalogKeys.settings(), saved),
    onError: () => qc.invalidateQueries({ queryKey: catalogKeys.settings() }),
  })
}

/** Image (if any) must already be downscaled (see imageResize.ts). */
export function useSaveBanner(settings: Pick<VenueSettings, 'banner_path'>) {
  return useSettingsMediaMutation((input: BannerInput) => saveBanner(settings, input))
}

export function useRemoveBanner(settings: Pick<VenueSettings, 'banner_path'>) {
  return useSettingsMediaMutation<void>(() => removeBanner(settings))
}

/** Image must already be cropped to a square (cropSquareImage, T29.6). */
export function useSaveLogo(settings: Pick<VenueSettings, 'logo_path'>) {
  return useSettingsMediaMutation((input: LogoInput) => saveLogo(settings, input))
}

export function useRemoveLogo(settings: Pick<VenueSettings, 'logo_path'>) {
  return useSettingsMediaMutation<void>(() => removeLogo(settings))
}

/** An open play change moves slots in and out of open play, so availability refetches too (T9.11d). */
function useInvalidateOpenPlay() {
  const qc = useQueryClient()
  return () => {
    void qc.invalidateQueries({ queryKey: openPlayKeys.all() })
    void qc.invalidateQueries({ queryKey: bookingKeys.allAvailability() })
  }
}

export function useSaveOpenPlay() {
  const invalidate = useInvalidateOpenPlay()
  return useMutation({
    mutationFn: ({ id, input }: { id: string | null; input: OpenPlayInput }) => saveOpenPlay(id, input),
    onSuccess: invalidate,
  })
}

export function useDeleteOpenPlay() {
  const invalidate = useInvalidateOpenPlay()
  return useMutation({ mutationFn: (id: string) => deleteOpenPlay(id), onSuccess: invalidate })
}

// --- Venue info (T9.11h) -------------------------------------------------------

export function useSaveSocialLinks() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (links: Record<SocialPlatform, string>) => saveSocialLinks(links),
    // Only on success: a refetch remounts the form, which would drop what the admin typed.
    onSuccess: () => qc.invalidateQueries({ queryKey: venueKeys.socials() }),
  })
}

export function useSaveInfoSection() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: { id: string | null; input: InfoSectionInput }) => saveInfoSection(id, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: venueKeys.sections() }),
  })
}

export function useDeleteInfoSection() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deleteInfoSection(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: venueKeys.sections() }),
  })
}

const REORDER_SECTIONS_KEY = ['reorder-info-sections'] as const

/**
 * Saves the sections in a new order (T11.5a): shown at once, back to the old order if saving fails. Saves queue one
 * at a time and only the last one rolls back or refetches (the T9.4 pattern above), so quick moves can't overtake.
 */
export function useReorderInfoSections() {
  const qc = useQueryClient()
  const isLast = () => qc.isMutating({ mutationKey: REORDER_SECTIONS_KEY }) <= 1
  return useMutation({
    mutationKey: REORDER_SECTIONS_KEY,
    scope: { id: 'reorder-info-sections' },
    mutationFn: (ids: string[]) => reorderInfoSections(ids),
    onMutate: (ids) => {
      const previous = qc.getQueryData<InfoSection[]>(venueKeys.sections())
      if (previous) {
        const byId = new Map(previous.map((s) => [s.id, s]))
        qc.setQueryData(venueKeys.sections(), ids.flatMap((id, i) => (byId.has(id) ? [{ ...byId.get(id)!, sort_order: i }] : [])))
      }
      void qc.cancelQueries({ queryKey: venueKeys.sections() }, { revert: false })
      return { previous }
    },
    onError: (_error, _ids, context) => {
      if (isLast() && context?.previous) qc.setQueryData(venueKeys.sections(), context.previous)
    },
    onSettled: () => {
      if (isLast()) return qc.invalidateQueries({ queryKey: venueKeys.sections() })
    },
  })
}

/** The section shows the change at once (its own state); on success the cache takes it over, then refetches. */
export function useSetBuiltinAmenity() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ key, on }: { key: AmenityKey; on: boolean }) => setBuiltinAmenity(key, on),
    onSuccess: (_data, { key, on }) => {
      qc.setQueryData<Amenity[]>(venueKeys.amenities(), (rows = []) => on
        ? [...rows.filter((r) => r.builtin_key !== key),
            { id: `saved-${key}`, builtin_key: key, custom_name: null, created_at: new Date().toISOString() }]
        : rows.filter((r) => r.builtin_key !== key))
      void qc.invalidateQueries({ queryKey: venueKeys.amenities() })
    },
  })
}

export function useAddCustomAmenity() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (name: string) => addCustomAmenity(name),
    onSuccess: () => qc.invalidateQueries({ queryKey: venueKeys.amenities() }),
  })
}

export function useRemoveAmenity() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => removeAmenity(id),
    onSettled: () => qc.invalidateQueries({ queryKey: venueKeys.amenities() }),
  })
}

export function useSavePaymentAccount() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ existing, input, qr }: { existing: PaymentAccount | null; input: PaymentAccountInput; qr: QrChange }) =>
      savePaymentAccount(existing, input, qr),
    onSettled: () => Promise.all([
      qc.invalidateQueries({ queryKey: venueKeys.paymentAccounts() }),
      qc.invalidateQueries({ queryKey: adminKeys.setup() }),
    ]),
  })
}

export function useDeletePaymentAccount() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (account: PaymentAccount) => deletePaymentAccount(account),
    onSettled: () => Promise.all([
      qc.invalidateQueries({ queryKey: venueKeys.paymentAccounts() }),
      qc.invalidateQueries({ queryKey: adminKeys.setup() }),
    ]),
  })
}

const REORDER_ACCOUNTS_KEY = ['reorder-payment-accounts'] as const

/** As useReorderInfoSections: shown at once, saved one at a time, and only the last pending save refreshes or rolls back. */
export function useReorderPaymentAccounts() {
  const qc = useQueryClient()
  const isLast = () => qc.isMutating({ mutationKey: REORDER_ACCOUNTS_KEY }) <= 1
  return useMutation({
    mutationKey: REORDER_ACCOUNTS_KEY,
    scope: { id: 'reorder-payment-accounts' },
    mutationFn: (ids: string[]) => reorderPaymentAccounts(ids),
    onMutate: (ids) => {
      const previous = qc.getQueryData<PaymentAccount[]>(venueKeys.paymentAccounts())
      if (previous) {
        const byId = new Map(previous.map((a) => [a.id, a]))
        qc.setQueryData(venueKeys.paymentAccounts(), ids.flatMap((id, i) => (byId.has(id) ? [{ ...byId.get(id)!, position: i }] : [])))
      }
      void qc.cancelQueries({ queryKey: venueKeys.paymentAccounts() }, { revert: false })
      return { previous }
    },
    onError: (_error, _ids, context) => {
      if (isLast() && context?.previous) qc.setQueryData(venueKeys.paymentAccounts(), context.previous)
    },
    onSettled: () => {
      if (isLast()) return Promise.all([
        qc.invalidateQueries({ queryKey: venueKeys.paymentAccounts() }),
        qc.invalidateQueries({ queryKey: adminKeys.setup() }),
      ])
    },
  })
}

export function useSetupStatus() {
  return useQuery({ queryKey: adminKeys.setup(), queryFn: fetchSetupStatus })
}

/** Publishing refreshes the checklist and the venue itself (VenueProvider's `['venue', …]` query), so the checklist goes away. */
export function usePublishVenue() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: publishVenue,
    onSuccess: () => Promise.all([
      qc.invalidateQueries({ queryKey: adminKeys.setup() }),
      qc.invalidateQueries({ queryKey: ['venue'] }),
      // A draft's availability was refused (venue_unavailable); the dashboard reads it again once published (T35.1).
      qc.invalidateQueries({ queryKey: bookingKeys.allAvailability() }),
    ]),
  })
}

/** One month's statement totals, accrual and amount due (T17.22); `month` '' is the venue's current month. */
export function useStatementSummary(month: string) {
  return useQuery({ queryKey: [...adminKeys.statement(), 'summary', month], queryFn: () => fetchStatementSummary(month), staleTime: 30_000 })
}

/** One page of a month's charges, optionally narrowed to a booking reference. */
export function useStatementCharges(input: { month: string; search: string; page: number }) {
  return useQuery({
    queryKey: [...adminKeys.statement(), 'charges', input.month, input.search, input.page],
    queryFn: () => fetchStatementCharges(input),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  })
}

/** One page of the venue's invoice history, drafts included. */
export function useStatementInvoices(input: { status?: string; page: number }, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: statementInvoicesKey(input.status ?? '', input.page),
    queryFn: () => fetchStatementInvoices(input),
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    enabled: options.enabled ?? true,
  })
}

const statementInvoicesKey = (status: string, page: number) => [...adminKeys.statement(), 'invoices', status, page]

/**
 * The invoice-history page an invoice is on (T26.7, the emailed VIEW INVOICE link), or null when the venue has no such
 * invoice. Reads the pages in order through the same cache entries `useStatementInvoices` uses, so the page found is
 * not fetched twice. An empty id locates nothing.
 */
export function useLocateStatementInvoice(invoiceId: string) {
  const queryClient = useQueryClient()
  return useQuery({
    queryKey: [...adminKeys.statement(), 'invoice-page', invoiceId],
    queryFn: async () => {
      for (let page = 1; ; page++) {
        const result = await queryClient.fetchQuery({
          queryKey: statementInvoicesKey('', page),
          queryFn: () => fetchStatementInvoices({ page }),
          staleTime: 30_000,
        })
        if (result.rows.some((r) => r.invoice_id === invoiceId)) return { page }
        if (result.rows.length === 0 || page * STATEMENT_PAGE_SIZE >= result.total) return { page: null }
      }
    },
    enabled: invoiceId !== '',
    staleTime: 30_000,
  })
}

/** Fetches one sent or paid invoice's PDF (T26.7); the caller saves it. */
export function useDownloadInvoicePdf() {
  return useMutation({ mutationFn: (invoiceId: string) => fetchStatementInvoicePdf(invoiceId) })
}

export function useSchedule() {
  return useQuery({ queryKey: adminKeys.schedule(), queryFn: fetchSchedule })
}

/** Impact of a draft. Keyed by the draft itself, with no placeholder data, so another draft's answer is never shown. */
export function useScheduleImpact(draft: ScheduleDraft | null, from: string, to: string) {
  return useQuery({
    queryKey: [...adminKeys.schedule(), 'impact', from, to, draft] as const,
    queryFn: () => previewScheduleImpact(draft as ScheduleDraft, from, to),
    enabled: draft !== null,
    retry: false,
    staleTime: 60_000,
  })
}

/** One atomic save. A save refetches the schedule (and what reads it) before resolving; a stale revision refetches too. */
export function useSaveSchedule() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ revision, changes }: { revision: number; changes: ScheduleChanges }) => saveSchedule(revision, changes),
    onSuccess: () => Promise.all([
      qc.invalidateQueries({ queryKey: adminKeys.schedule() }),
      qc.invalidateQueries({ queryKey: catalogKeys.hours() }),
      qc.invalidateQueries({ queryKey: [currentVenueId(), 'court-rates'] }),
    ]),
    onError: () => qc.invalidateQueries({ queryKey: adminKeys.schedule() }),
  })
}

/** Bookings and open play already in a closure's time (T17.33); off until there is a range. */
export function useClosureConflicts(range: { start: string; end: string; courtId: string | null } | null) {
  return useQuery({
    queryKey: adminKeys.closureConflicts(range?.start ?? '', range?.end ?? '', range?.courtId ?? null),
    queryFn: () => fetchClosureConflicts(range!.start, range!.end, range!.courtId),
    enabled: range !== null,
  })
}

// --- Live stacks (T29.7) ---------------------------------------------------------------

export function useCreateVenueLiveStack() {
  return useMutation({ mutationFn: (sessionId: string) => createVenueLiveStack(sessionId) })
}

// --- Rentals & Extras (T37.2) --------------------------------------------------------------------------------------

export function useVenueExtras() {
  return useQuery({ queryKey: adminKeys.extras(), queryFn: fetchVenueExtras })
}

export function useSaveVenueExtra() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ id, input }: { id: string | null; input: VenueExtraInput }) => saveVenueExtra(id, input),
    onSuccess: () => qc.invalidateQueries({ queryKey: adminKeys.extras() }),
  })
}

export function useDeleteVenueExtra() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => deleteVenueExtra(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: adminKeys.extras() }),
  })
}

const REORDER_EXTRAS_KEY = ['reorder-venue-extras'] as const

/** As useReorderInfoSections: shown at once, saved one at a time, and only the last pending save refreshes or rolls back. */
export function useReorderVenueExtras() {
  const qc = useQueryClient()
  const isLast = () => qc.isMutating({ mutationKey: REORDER_EXTRAS_KEY }) <= 1
  return useMutation({
    mutationKey: REORDER_EXTRAS_KEY,
    scope: { id: 'reorder-venue-extras' },
    mutationFn: (ids: string[]) => reorderVenueExtras(ids),
    onMutate: (ids) => {
      const previous = qc.getQueryData<VenueExtra[]>(adminKeys.extras())
      if (previous) {
        const byId = new Map(previous.map((x) => [x.id, x]))
        qc.setQueryData(adminKeys.extras(), ids.flatMap((id, i) => (byId.has(id) ? [{ ...byId.get(id)!, sort_order: i }] : [])))
      }
      void qc.cancelQueries({ queryKey: adminKeys.extras() }, { revert: false })
      return { previous }
    },
    onError: (_error, _ids, context) => {
      if (isLast() && context?.previous) qc.setQueryData(adminKeys.extras(), context.previous)
    },
    onSettled: () => {
      if (isLast()) return qc.invalidateQueries({ queryKey: adminKeys.extras() })
    },
  })
}
