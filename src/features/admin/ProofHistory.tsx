// "Payment proofs" (T50.1, SPEC §7): the reviewed manual proofs in the admin booking and checkout panels. A file is
// signed only when staff tap View proof (the hook lives in ProofViewer), and a purged file says when it was deleted.
import { useState } from 'react'
import { formatMoney } from '../../lib/format'
import { formatDateTimeInZone, formatInZone } from '../../lib/time'
import { paymentLabel } from '../booking/proofInput'
import type { AdminPayment } from './api'
import { useProofUrl } from './hooks'
import { isSupersededProof } from './paymentFlags'
import { ProofPreview, type ProofLink } from './ProofPreview'

type Props = { proofs: AdminPayment[]; timeZone: string; currency: string }

export function ProofHistory({ proofs, timeZone, currency }: Props) {
  if (proofs.length === 0) return null
  return (
    <div className="stack">
      <h3>Payment proofs</h3>
      <ul className="list">
        {proofs.map((p) => <ProofRow key={p.id} proof={p} timeZone={timeZone} currency={currency} />)}
      </ul>
    </div>
  )
}

function statusOf(p: AdminPayment) {
  if (isSupersededProof(p)) return { label: 'Closed (paid online instead)', note: null }
  return p.review_status === 'approved' ? { label: 'Approved', note: null } : { label: 'Rejected', note: p.review_note }
}

function ProofRow({ proof, timeZone, currency }: { proof: AdminPayment; timeZone: string; currency: string }) {
  const [open, setOpen] = useState(false)
  const { label, note } = statusOf(proof)
  return (
    <li className="stack">
      <div className="list-row">
        <span className="small">
          {paymentLabel(proof)} · {formatMoney(proof.amount, currency)}
          {proof.reference_number ? ` · Ref ${proof.reference_number}` : ''} · {formatDateTimeInZone(proof.submitted_at, timeZone)}
          {note && <span className="muted block">{note}</span>}
        </span>
        <span className={`badge review-${proof.review_status}`}>{label}</span>
      </div>
      {proof.proof_deleted_at ? (
        <p className="muted small">
          Proof file deleted on {formatInZone(proof.proof_deleted_at, timeZone, { month: 'short', day: 'numeric', year: 'numeric' })} (files
          are kept 60 days after play).
        </p>
      ) : !proof.storage_path ? (
        <ProofPreview path={null} proof={{ state: 'none' }} />
      ) : open ? (
        <ProofViewer path={proof.storage_path} />
      ) : (
        <div>
          <button type="button" className="btn btn-small btn-outline" onClick={() => setOpen(true)}>View proof</button>
        </div>
      )}
    </li>
  )
}

function ProofViewer({ path }: { path: string }) {
  const url = useProofUrl(path)
  const link: ProofLink = url.isPending ? { state: 'loading' } : url.isError || !url.data ? { state: 'error' } : { state: 'ready', url: url.data }
  return <ProofPreview path={path} proof={link} />
}
