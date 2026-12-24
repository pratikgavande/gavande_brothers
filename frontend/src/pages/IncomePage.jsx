import { useEffect, useState } from 'react'
import AccountingDashboardHeader from '../components/AccountingDashboardHeader.jsx'
import SearchControl from '../components/SearchControl.jsx'
import useAccountingDateRange from '../context/useAccountingDateRange.js'
import {
  fetchAccountingSummary,
  fetchIncome,
  getAccountingErrorMessage,
} from '../services/accountingService.js'
import { formatAccountingDate } from '../services/accountingFormat.js'
import { formatCustomerMoney } from '../services/customerLedgerService.js'
import './Accounting.css'

function IncomePage() {
  const { dateRange } = useAccountingDateRange()
  const [filters, setFilters] = useState({ search: '' })
  const [draftSearch, setDraftSearch] = useState('')
  const [page, setPage] = useState(1)
  const [result, setResult] = useState({ records: [], total: 0, limit: 25 })
  const [summary, setSummary] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    Promise.all([
      fetchIncome(page, { ...filters, ...dateRange }, { signal: controller.signal }),
      fetchAccountingSummary(dateRange, { signal: controller.signal }),
    ])
      .then(([response, accountingSummary]) => {
        if (!controller.signal.aborted) {
          setResult(response)
          setSummary(accountingSummary)
          setError('')
        }
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) {
          setResult({ records: [], total: 0, limit: 25 })
          setSummary(null)
          setError(getAccountingErrorMessage(requestError))
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false)
      })
    return () => controller.abort()
  }, [dateRange, filters, page])

  function applyFilters(event) {
    event.preventDefault()
    setError('')
    setIsLoading(true)
    setPage(1)
    setFilters({ search: draftSearch })
  }

  function clearFilters() {
    setDraftSearch('')
    setFilters({ search: '' })
    setIsLoading(true)
    setPage(1)
  }

  function handleDateRangeChange() {
    setError('')
    setIsLoading(true)
    setPage(1)
  }

  function changePage(nextPage) {
    setIsLoading(true)
    setPage(nextPage)
  }

  const pageCount = Math.max(1, Math.ceil(result.total / result.limit))

  return (
    <section className="accounting-page">
      <AccountingDashboardHeader
        isLoading={isLoading}
        onDateRangeChange={handleDateRangeChange}
        summary={summary}
      />

      <div className="accounting-card accounting-card-body mb-4">
        <div className="accounting-list-filter-form accounting-income-search-row">
          <SearchControl
            ariaLabel="Search by customer or payment method"
            className="accounting-search-control"
            disabled={isLoading}
            id="income-search"
            label="Search by customer or payment method"
            maxLength={100}
            onChange={(event) => setDraftSearch(event.target.value)}
            onSubmit={applyFilters}
            placeholder="Customer or payment method"
            value={draftSearch}
          />
          <button className="btn btn-outline-secondary" disabled={isLoading} onClick={clearFilters} type="button">Clear</button>
        </div>
      </div>

      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
          <button className="btn btn-sm btn-outline-danger ms-3" onClick={() => { setError(''); setIsLoading(true); setFilters({ ...filters }) }} type="button">
            Retry
          </button>
        </div>
      )}

      <div className="accounting-card">
        <div className="accounting-card-heading d-flex justify-content-between gap-2">
          <div>
            <h2 className="bill-section-title mb-1">Customer payments received</h2>
            <p className="accounting-muted mb-0">
              {result.total.toLocaleString('en-IN')} entries
              {summary && ` · Period total ${formatCustomerMoney(summary.total_income)}`}
            </p>
          </div>
        </div>
        {isLoading ? (
          <div className="customer-state-panel" role="status">
            <span className="spinner-border text-secondary mb-3" aria-hidden="true" />
            <h3>Loading income history</h3>
          </div>
        ) : result.records.length === 0 ? (
          <div className="customer-state-panel">
            <span className="customer-state-icon"><i className="bi bi-cash-stack" aria-hidden="true" /></span>
            <h3>No income entries</h3>
            <p>Customer payment receipts will appear here.</p>
          </div>
        ) : (
          <div className="table-responsive">
            <table className="table accounting-table align-middle mb-0">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Customer</th>
                  <th scope="col">Payment method</th>
                  <th scope="col">Amount received</th>
                </tr>
              </thead>
              <tbody>
                {result.records.map((record, index) => (
                  <tr key={`${record.date}-${index}`}>
                    <td>{formatAccountingDate(record.date)}</td>
                    <td>{record.customer_name || 'Customer details unavailable'}</td>
                    <td>{record.payment_method}</td>
                    <td className="fw-semibold">{formatCustomerMoney(record.amount_received)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {result.total > result.limit && (
          <div className="accounting-card-body border-top d-flex align-items-center justify-content-between">
            <span className="accounting-muted">
              Page {page} of {pageCount}
            </span>
            <div className="btn-group">
              <button
                className="btn btn-outline-secondary btn-sm"
                disabled={page <= 1 || isLoading}
                onClick={() => changePage(page - 1)}
                type="button"
              >
                Previous
              </button>
              <button
                className="btn btn-outline-secondary btn-sm"
                disabled={page >= pageCount || isLoading}
                onClick={() => changePage(page + 1)}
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

export default IncomePage
