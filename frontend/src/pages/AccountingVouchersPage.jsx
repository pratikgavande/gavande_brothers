import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import AccountingNav from '../components/AccountingNav.jsx'
import {
  fetchVouchers,
  getAccountingErrorMessage,
} from '../services/accountingService.js'
import { formatAccountingDate } from '../services/accountingFormat.js'
import { formatCustomerMoney } from '../services/customerLedgerService.js'
import './Accounting.css'

const voucherTypes = [
  ['', 'All types'],
  ['expense', 'Expense'],
  ['income', 'Income'],
  ['receipt', 'Receipt'],
  ['payment', 'Payment'],
  ['contra', 'Cash / bank transfer'],
  ['journal', 'Journal'],
  ['opening', 'Opening balance'],
  ['adjustment', 'Adjustment'],
]

function voucherAmount(voucher) {
  const cents = voucher.lines.reduce(
    (total, line) => total + BigInt(line.debit.replace('.', '')),
    0n,
  )
  return `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`
}

function AccountingVouchersPage() {
  const [filters, setFilters] = useState({ voucherType: '', status: '', startDate: '', endDate: '' })
  const [page, setPage] = useState(1)
  const [result, setResult] = useState({ records: [], total: 0, limit: 25 })
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    fetchVouchers(page, filters, { signal: controller.signal })
      .then((response) => {
        if (!controller.signal.aborted) {
          setResult(response)
          setError('')
        }
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) {
          setResult({ records: [], total: 0, limit: 25 })
          setError(getAccountingErrorMessage(requestError))
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false)
      })
    return () => controller.abort()
  }, [filters, page])

  function changeFilter(field, value) {
    setIsLoading(true)
    setPage(1)
    setFilters((current) => ({ ...current, [field]: value }))
  }

  const pageCount = Math.max(1, Math.ceil(result.total / result.limit))

  return (
    <section className="accounting-page">
      <div className="page-eyebrow mb-2">Financial workspace</div>
      <div className="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
        <div>
          <h1 className="page-title mb-2">Vouchers</h1>
          <p className="accounting-subtitle mb-0">Review drafts, posted entries, and reversals.</p>
        </div>
        <Link className="btn customer-primary-button" to="/accounting/vouchers/new?type=journal">
          <i className="bi bi-plus-lg me-2" aria-hidden="true" />
          Create voucher
        </Link>
      </div>
      <AccountingNav />

      <div className="accounting-card accounting-card-body mb-4">
        <div className="accounting-filter-grid">
          <div>
            <label className="form-label" htmlFor="voucher-type-filter">Voucher type</label>
            <select
              className="form-select"
              id="voucher-type-filter"
              onChange={(event) => changeFilter('voucherType', event.target.value)}
              value={filters.voucherType}
            >
              {voucherTypes.map(([value, label]) => <option key={value || 'all'} value={value}>{label}</option>)}
            </select>
          </div>
          <div>
            <label className="form-label" htmlFor="voucher-status-filter">Status</label>
            <select
              className="form-select"
              id="voucher-status-filter"
              onChange={(event) => changeFilter('status', event.target.value)}
              value={filters.status}
            >
              <option value="">All statuses</option>
              <option value="draft">Draft</option>
              <option value="posted">Posted</option>
              <option value="reversed">Reversed</option>
            </select>
          </div>
          <div>
            <label className="form-label" htmlFor="voucher-start-date">From</label>
            <input
              className="form-control"
              id="voucher-start-date"
              onChange={(event) => changeFilter('startDate', event.target.value)}
              type="date"
              value={filters.startDate}
            />
          </div>
          <div>
            <label className="form-label" htmlFor="voucher-end-date">To</label>
            <input
              className="form-control"
              id="voucher-end-date"
              onChange={(event) => changeFilter('endDate', event.target.value)}
              type="date"
              value={filters.endDate}
            />
          </div>
        </div>
      </div>

      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      <div className="accounting-card">
        <div className="accounting-card-heading">
          <h2 className="bill-section-title mb-1">Financial entries</h2>
          <p className="accounting-muted mb-0">{result.total.toLocaleString('en-IN')} vouchers</p>
        </div>
        {isLoading ? (
          <div className="customer-state-panel" role="status">
            <span className="spinner-border text-secondary mb-3" aria-hidden="true" />
            <h3>Loading vouchers</h3>
          </div>
        ) : result.records.length === 0 ? (
          <div className="customer-state-panel">
            <span className="customer-state-icon"><i className="bi bi-journal-text" aria-hidden="true" /></span>
            <h3>No vouchers found</h3>
            <p>Create a voucher to start recording double-entry transactions.</p>
          </div>
        ) : (
          <div className="table-responsive">
            <table className="table accounting-table align-middle mb-0">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Voucher number</th>
                  <th scope="col">Type</th>
                  <th scope="col">Description</th>
                  <th scope="col" className="text-end">Amount</th>
                  <th scope="col">Status</th>
                  <th scope="col">Action</th>
                </tr>
              </thead>
              <tbody>
                {result.records.map((voucher) => (
                  <tr key={voucher.voucher_number}>
                    <td>{formatAccountingDate(voucher.voucher_date)}</td>
                    <td className="fw-semibold">{voucher.voucher_number}</td>
                    <td className="text-capitalize">{voucher.voucher_type}</td>
                    <td>{voucher.description}</td>
                    <td className="text-end fw-semibold">{formatCustomerMoney(voucherAmount(voucher))}</td>
                    <td><span className={`badge text-bg-${voucher.status === 'posted' ? 'success' : voucher.status === 'draft' ? 'warning' : 'secondary'}`}>{voucher.status}</span></td>
                    <td>
                      <Link
                        className="btn btn-outline-secondary btn-sm"
                        to={`/accounting/voucher?number=${encodeURIComponent(voucher.voucher_number)}`}
                      >
                        View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {result.total > result.limit && (
          <div className="accounting-card-body border-top d-flex align-items-center justify-content-between">
            <span className="accounting-muted">Page {page} of {pageCount}</span>
            <div className="btn-group">
              <button
                className="btn btn-outline-secondary btn-sm"
                disabled={page <= 1 || isLoading}
                onClick={() => { setIsLoading(true); setPage(page - 1) }}
                type="button"
              >
                Previous
              </button>
              <button
                className="btn btn-outline-secondary btn-sm"
                disabled={page >= pageCount || isLoading}
                onClick={() => { setIsLoading(true); setPage(page + 1) }}
                type="button"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}

export default AccountingVouchersPage
