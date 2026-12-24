import { useEffect, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import AccountingNav from '../components/AccountingNav.jsx'
import {
  fetchVoucherByNumber,
  getAccountingErrorMessage,
  postDraftVoucher,
  reverseAccountingVoucher,
} from '../services/accountingService.js'
import { formatAccountingDate, todayDateInputValue } from '../services/accountingFormat.js'
import { formatCustomerMoney } from '../services/customerLedgerService.js'
import './Accounting.css'

function sumDebits(lines) {
  const cents = lines.reduce((total, line) => total + BigInt(line.debit.replace('.', '')), 0n)
  return `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`
}

function sumCredits(lines) {
  const cents = lines.reduce((total, line) => total + BigInt(line.credit.replace('.', '')), 0n)
  return `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`
}

function AccountingVoucherDetailsPage() {
  const [searchParams] = useSearchParams()
  const location = useLocation()
  const voucherNumber = searchParams.get('number') || ''
  const [voucher, setVoucher] = useState(null)
  const [reversalDate, setReversalDate] = useState(todayDateInputValue())
  const [remarks, setRemarks] = useState('')
  const [isLoading, setIsLoading] = useState(Boolean(voucherNumber))
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState(location.state?.notice || '')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (!voucherNumber) return undefined
    const controller = new AbortController()
    fetchVoucherByNumber(voucherNumber, { signal: controller.signal })
      .then((record) => {
        if (!controller.signal.aborted) {
          setVoucher(record)
          setError('')
        }
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) {
          setVoucher(null)
          setError(getAccountingErrorMessage(requestError))
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false)
      })
    return () => controller.abort()
  }, [voucherNumber, reloadKey])

  async function postDraft() {
    setIsSaving(true)
    setError('')
    setNotice('')
    try {
      await postDraftVoucher(voucherNumber)
      setNotice('Voucher posted successfully.')
      setReloadKey((key) => key + 1)
    } catch (requestError) {
      setError(getAccountingErrorMessage(requestError))
    } finally {
      setIsSaving(false)
    }
  }

  async function reverseVoucher() {
    if (!window.confirm(`Reverse voucher ${voucherNumber}? This creates a separate correcting entry.`)) return
    setIsSaving(true)
    setError('')
    setNotice('')
    try {
      const reversal = await reverseAccountingVoucher(voucherNumber, reversalDate, remarks)
      setNotice(`Reversal created: ${reversal.voucher_number}`)
      setReloadKey((key) => key + 1)
    } catch (requestError) {
      setError(getAccountingErrorMessage(requestError))
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <section className="accounting-page">
      <div className="page-eyebrow mb-2">Financial workspace</div>
      <div className="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
        <div>
          <h1 className="page-title mb-2">Voucher details</h1>
          <p className="accounting-subtitle mb-0">Review the accounting entry and its debit and credit lines.</p>
        </div>
      </div>
      <AccountingNav />

      {notice && <div className="alert alert-success" role="status">{notice}</div>}
      {(error || (!voucherNumber ? 'Voucher number is required.' : '')) && (
        <div className="alert alert-danger" role="alert">{error || 'Voucher number is required.'}</div>
      )}
      {isLoading ? (
        <div className="customer-state-panel accounting-card" role="status"><h3>Loading voucher details</h3></div>
      ) : voucher ? (
        <>
          <div className="accounting-card mb-4">
            <div className="accounting-card-heading d-flex flex-wrap justify-content-between align-items-start gap-3">
              <div>
                <span className="accounting-muted text-uppercase">{voucher.voucher_type} voucher</span>
                <h2 className="bill-section-title mb-1">{voucher.voucher_number}</h2>
                <p className="accounting-muted mb-0">{formatAccountingDate(voucher.voucher_date)} · {voucher.description}</p>
                {voucher.source_module && (
                  <p className="accounting-muted mb-0 mt-1">
                    Automatically linked to {voucher.source_module === 'bills' ? 'a bill' : 'a customer payment'}.
                  </p>
                )}
              </div>
              <span className={`badge text-bg-${voucher.status === 'posted' ? 'success' : voucher.status === 'draft' ? 'warning' : 'secondary'}`}>
                {voucher.status}
              </span>
            </div>
            <div className="table-responsive">
              <table className="table accounting-table align-middle mb-0">
                <thead>
                  <tr>
                    <th scope="col">Account</th>
                    <th scope="col">Description</th>
                    <th scope="col" className="text-end">Debit</th>
                    <th scope="col" className="text-end">Credit</th>
                  </tr>
                </thead>
                <tbody>
                  {voucher.lines.map((line, index) => (
                    <tr key={`${line.account_code}-${index}`}>
                      <td><span className="fw-semibold">{line.account_code}</span><span className="d-block accounting-muted">{line.account_name}</span></td>
                      <td>{line.description || '—'}</td>
                      <td className="text-end">{formatCustomerMoney(line.debit)}</td>
                      <td className="text-end">{formatCustomerMoney(line.credit)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="fw-bold">
                    <td colSpan="2">Total</td>
                    <td className="text-end">{formatCustomerMoney(sumDebits(voucher.lines))}</td>
                    <td className="text-end">{formatCustomerMoney(sumCredits(voucher.lines))}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            {voucher.remarks && <div className="accounting-card-body border-top"><span className="accounting-muted">Remarks</span><p className="mb-0">{voucher.remarks}</p></div>}
          </div>

          <div className="d-flex flex-wrap justify-content-end gap-2">
            {voucher.status === 'draft' && (
              <>
                <Link
                  className="btn btn-outline-secondary"
                  to={`/accounting/vouchers/new?number=${encodeURIComponent(voucher.voucher_number)}`}
                >
                  Edit draft
                </Link>
                <button className="btn customer-primary-button" disabled={isSaving} onClick={postDraft} type="button">
                  {isSaving ? 'Posting…' : 'Post voucher'}
                </button>
              </>
            )}
          </div>
          {voucher.status === 'posted' && !voucher.source_module && (
            <div className="accounting-card accounting-card-body mt-4">
              <h2 className="bill-section-title mb-3">Reverse posted voucher</h2>
              <p className="accounting-muted">A reversal creates a new correcting entry. The original voucher remains available for audit.</p>
              <div className="row g-3">
                <div className="col-md-4">
                  <label className="form-label" htmlFor="reversal-date">Reversal date</label>
                  <input className="form-control" id="reversal-date" onChange={(event) => setReversalDate(event.target.value)} type="date" value={reversalDate} />
                </div>
                <div className="col-md-8">
                  <label className="form-label" htmlFor="reversal-remarks">Remarks</label>
                  <input className="form-control" id="reversal-remarks" maxLength={65535} onChange={(event) => setRemarks(event.target.value)} value={remarks} />
                </div>
              </div>
              <div className="d-flex justify-content-end mt-3">
                <button className="btn btn-outline-danger" disabled={isSaving} onClick={reverseVoucher} type="button">
                  {isSaving ? 'Reversing…' : 'Reverse voucher'}
                </button>
              </div>
            </div>
          )}
        </>
      ) : null}
    </section>
  )
}

export default AccountingVoucherDetailsPage
