// A proof file's preview in the admin panels: an image link or a PDF frame, with its loading and error states.
export type ProofLink = { state: 'none' } | { state: 'loading' } | { state: 'error' } | { state: 'ready'; url: string }

export function ProofPreview({ path, proof }: { path: string | null; proof: ProofLink }) {
  if (!path) return <p className="muted small">No file attached (recorded without a proof).</p>
  if (proof.state === 'loading' || proof.state === 'none') return <p className="muted small">Loading proof…</p>
  if (proof.state === 'error') return <p className="form-error">The proof file could not be loaded.</p>
  return path.toLowerCase().endsWith('.pdf') ? (
    <div className="stack">
      <object className="proof-frame" data={proof.url} type="application/pdf" aria-label="Proof of payment (PDF)" />
      <a href={proof.url} target="_blank" rel="noreferrer">Open PDF in a new tab</a>
    </div>
  ) : (
    <a href={proof.url} target="_blank" rel="noreferrer">
      <img className="proof-preview" src={proof.url} alt="Proof of payment" />
    </a>
  )
}
