// Reviewed manual proofs (T50.1, SPEC §7): every approved or rejected proof of a booking or a checkout, oldest first.
// A checkout's proof is one payment row per court (same time, method, reference and status; the file on one of them),
// so those rows are listed once with their amounts summed.
import type { AdminBooking, AdminPayment } from './api'

const isManual = (p: AdminPayment) => p.method !== 'paymongo'

/** Every manual payment (proof) on these courts, pending or reviewed: "No proof is waiting" shows only without any. */
export function hasManualProof(courts: Pick<AdminBooking, 'payments'>[]) {
  return courts.some((c) => c.payments.some(isManual))
}

// The row that carries the file, else the one that says the file was purged, else the first.
const rank = (p: AdminPayment) => (p.storage_path ? 2 : p.proof_deleted_at ? 1 : 0)

export function reviewedProofs(courts: Pick<AdminBooking, 'payments'>[]): AdminPayment[] {
  const bySubmission = new Map<string, { payment: AdminPayment; centavos: number }>()
  for (const p of courts.flatMap((c) => c.payments)) {
    if (!isManual(p) || p.review_status === 'pending') continue
    const key = JSON.stringify([p.submitted_at, p.method, p.reference_number, p.review_status])
    const seen = bySubmission.get(key)
    const centavos = Math.round(p.amount * 100)
    if (!seen) { bySubmission.set(key, { payment: p, centavos }); continue }
    seen.centavos += centavos
    if (rank(p) > rank(seen.payment)) seen.payment = p
  }
  return [...bySubmission.values()]
    .map(({ payment, centavos }) => ({ ...payment, amount: centavos / 100 }))
    .sort((a, b) => a.submitted_at.localeCompare(b.submitted_at))
}
