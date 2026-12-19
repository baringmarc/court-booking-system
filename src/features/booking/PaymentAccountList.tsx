import { Download, Maximize2 } from 'lucide-react'
import { useId, useState } from 'react'
import { ErrorMessage } from '../../components/ErrorMessage'
import { PhotoViewer } from '../../components/PhotoViewer'
import { qrDownloadUrl, qrImageUrl, type PaymentAccount } from '../venue/api'
import { usePaymentAccounts } from '../venue/hooks'
import { CopyButton } from './CopyButton'
import { useCopy } from './useCopy'

type ListProps = {
  /** The account chosen for this payment (shared with the proof form's "Paid with", T27.4); null until the player picks. */
  selectedId: string | null
  onSelect: (id: string) => void
}

/** The number's last four characters, spaces and hyphens left out ("0917 555 0188" → "0188"). */
function lastFour(number: string) {
  return number.replace(/[\s-]/g, '').slice(-4)
}

/**
 * The venue's payment accounts while a player pays (T11.11), as a radio list (T54.1): one row per account, and only the
 * chosen row opens to show its number, name and QR. With 2+ accounts nothing is chosen until the player picks; a lone
 * account is chosen from the start (T27.4).
 */
export function PaymentAccountList({ selectedId, onSelect }: ListProps) {
  const accounts = usePaymentAccounts()
  const group = useId()
  if (accounts.isPending) return <p className="muted small" role="status">Loading payment options…</p>
  if (accounts.isError) return <ErrorMessage error={accounts.error} onRetry={() => accounts.refetch()} />
  if (accounts.data.length === 0) return null
  const chosen = selectedId ?? (accounts.data.length === 1 ? accounts.data[0].id : null)
  return (
    <fieldset className="payment-accounts">
      <legend>Choose how you'll pay</legend>
      <div className="pay-choices">
        {accounts.data.map((a) => (
          <AccountRow key={a.id} account={a} group={group} selected={a.id === chosen} onSelect={() => onSelect(a.id)} />
        ))}
      </div>
    </fieldset>
  )
}

function AccountRow({ account, group, selected, onSelect }: {
  account: PaymentAccount; group: string; selected: boolean; onSelect: () => void
}) {
  // Kept on the row, not in its details, so a QR that failed stays hidden when the row closes and opens again.
  const [qrFailed, setQrFailed] = useState<string | null>(null)
  const qr = account.qr_path && qrFailed !== account.qr_path ? account.qr_path : null
  const id = `${group}-${account.id}`
  const name = account.account_name
  const last4 = account.account_number ? lastFour(account.account_number) : ''
  return (
    <div className={selected ? 'pay-choice is-selected' : 'pay-choice'}>
      {/* The whole header is the radio's label. Its name is the account label alone; the second line describes it. */}
      <label className="pay-choice-head">
        <span className="pay-choice-text">
          <span id={`${id}-label`} className="pay-choice-label">{account.label}</span>
          {(name || last4) && (
            <span id={`${id}-meta`} className={last4 ? 'pay-choice-meta has-tail' : 'pay-choice-meta'}>
              {name && <span className="pay-choice-name">{name}</span>}
              {name && last4 && <span className="pay-choice-sep" aria-hidden="true"> · </span>}
              {last4 && (
                <>
                  <span aria-hidden="true">{`•••• ${last4}`}</span>
                  <span className="sr-only">{`${name ? ', ' : ''}ending in ${last4}`}</span>
                </>
              )}
            </span>
          )}
        </span>
        <input type="radio" name={group} checked={selected} onChange={onSelect}
          aria-labelledby={`${id}-label`} aria-describedby={name || last4 ? `${id}-meta` : undefined} />
      </label>
      {selected && <AccountDetails account={account} qr={qr} onQrError={setQrFailed} />}
    </div>
  )
}

/** The line under the details (wider screens only): what to do with this account. */
function hintFor(hasNumber: boolean, hasQr: boolean) {
  if (hasQr && hasNumber) return 'Scan the QR with your phone, or send to the number.'
  if (hasNumber) return 'Send to the number. This account has no QR.'
  if (hasQr) return 'Scan the QR with your phone.'
  return null
}

function AccountDetails({ account, qr, onQrError }: { account: PaymentAccount; qr: string | null; onQrError: (path: string) => void }) {
  const [viewing, setViewing] = useState(false)
  const alt = `QR code for ${account.label}`
  const hint = hintFor(!!account.account_number, !!qr)
  return (
    <div className="pay-choice-body">
      {(account.account_number || account.account_name) && (
        <dl className="account-facts">
          {account.account_number && (
            <div className="account-number-box">
              <dt>Account number</dt>
              <dd><CopyNumber label={account.label} number={account.account_number} /></dd>
            </div>
          )}
          {account.account_name && (
            <div>
              <dt>Account name</dt>
              <dd className="account-name">{account.account_name}</dd>
            </div>
          )}
        </dl>
      )}
      {hint && <p className="pay-choice-hint small muted">{hint}</p>}
      {qr && (
        // A plain picture, with no button or link around it, so iPhone Safari's press-and-hold menu offers Save to Photos.
        <div className="pay-qr">
          <div className="qr-tile">
            <img src={qrImageUrl(qr)} alt={alt} width={230} height={230} loading="lazy" onError={() => onQrError(qr)} />
          </div>
          <p className="touch-only small muted">Press and hold the QR to save it to Photos</p>
          <div className="qr-actions">
            <a className="btn btn-outline icon-btn" href={qrDownloadUrl(qr, account.label)} aria-label={`Download the ${account.label} QR code`}>
              <Download size={20} aria-hidden="true" />
            </a>
            <button type="button" className="btn btn-outline icon-btn" aria-label={`Show the ${account.label} QR code full size`}
              onClick={() => setViewing(true)}>
              <Maximize2 size={20} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}
      {viewing && qr && (
        <PhotoViewer photos={[{ src: qrImageUrl(qr), alt }]} start={0} label={`${account.label} QR code`} onClose={() => setViewing(false)} />
      )}
    </div>
  )
}

function CopyNumber({ label, number }: { label: string; number: string }) {
  const { state, copy } = useCopy(number)
  return (
    <>
      <span className="account-number-row">
        <span className="account-number-value">{number}</span>
        <CopyButton name={`Copy the ${label} number`} copied={state === 'copied'} onCopy={copy} />
      </span>
      <span className="sr-only" role="status">
        {state === 'copied' ? `${label} number copied` : state === 'failed' ? `Couldn't copy. Select the number to copy it.` : ''}
      </span>
      {state === 'failed' && <span className="small muted block" aria-hidden="true">Couldn't copy. Select the number instead.</span>}
    </>
  )
}
