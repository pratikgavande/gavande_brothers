import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import CustomerLedgerPdfAction from '../components/CustomerLedgerPdfAction.jsx'
import {
  customerLedgerEntryAmounts,
  customerLedgerSummaryAmounts,
  fetchCustomerLedger,
  formatLedgerCellAmount,
  formatCustomerMoney,
} from '../services/customerLedgerService.js'
import { getCustomerErrorMessage } from '../services/customerService.js'
import { formatDisplayDate } from '../services/dateFormat.js'
import './CustomerPages.css'

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]
const INITIAL_DATE = new Date()
const CURRENT_YEAR = INITIAL_DATE.getFullYear()
const CURRENT_MONTH = INITIAL_DATE.getMonth() + 1
const CURRENT_FINANCIAL_YEAR_START =
  INITIAL_DATE.getMonth() < 3 ? CURRENT_YEAR - 1 : CURRENT_YEAR

function localDate(year, month, day) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
}

function dateRangeFor(preset, year, month, fromDate, toDate) {
  if (preset === 'financial_year') {
    return {
      startDate: localDate(year, 4, 1),
      endDate: localDate(year + 1, 3, 31),
    }
  }
  if (preset === 'year') {
    return { startDate: localDate(year, 1, 1), endDate: localDate(year, 12, 31) }
  }
  if (preset === 'month') {
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate()
    return { startDate: localDate(year, month, 1), endDate: localDate(year, month, lastDay) }
  }
  return { startDate: fromDate, endDate: toDate }
}

function CustomerLedgerPage() {
  const { id } = useParams()
  const location = useLocation()
  const [preset, setPreset] = useState('financial_year')
  const [year, setYear] = useState(CURRENT_FINANCIAL_YEAR_START)
  const [month, setMonth] = useState(CURRENT_MONTH)
  const [fromDate, setFromDate] = useState('')
  const [toDate, setToDate] = useState('')
  const [range, setRange] = useState(() =>
    dateRangeFor('financial_year', CURRENT_FINANCIAL_YEAR_START, CURRENT_MONTH, '', ''),
  )
  const [page, setPage] = useState(1)
  const [ledger, setLedger] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    fetchCustomerLedger(id, page, range, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) {
          setLedger(result)
          setError('')
        }
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) {
          setLedger(null)
          setError(getCustomerErrorMessage(requestError))
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false)
      })
    return () => controller.abort()
  }, [id, page, range])

  const yearOptions = Array.from({ length: 21 }, (_, index) => CURRENT_YEAR - index)
  const pageCount = ledger
    ? Math.max(1, Math.ceil(ledger.total / ledger.limit))
    : 1
  const summaryAmounts = ledger
    ? customerLedgerSummaryAmounts(ledger)
    : null

  function applyFilters(event) {
    event.preventDefault()
    if (preset === 'custom' && (!fromDate || !toDate || fromDate > toDate)) {
      setError('Choose a valid custom date range.')
      return
    }
    setIsLoading(true)
    setPage(1)
    setRange(dateRangeFor(preset, Number(year), Number(month), fromDate, toDate))
  }

  return (
    <section className="customer-page customer-ledger-page">
      <div className="customer-ledger-heading mb-4">
        <div>
          <h1 className="page-title mb-2">Customer Ledger</h1>
          <p className="customer-page-subtitle mb-0">
            {ledger?.customer?.name || 'View customer transactions and balances.'}
          </p>
        </div>
        <div className="d-flex flex-wrap gap-2">
          <Link className="btn customer-ledger-all-button" to="/ledger">
            All Customers
          </Link>
          {ledger?.customer && (
            <Link
              aria-label={`Record payment for ${ledger.customer.name}`}
              className="btn customer-payment-action"
              to={`/ledger/customers/${id}/payment`}
            >
              <i className="bi bi-plus-circle me-2" aria-hidden="true" />
              Payment
            </Link>
          )}
        </div>
      </div>

      {location.state?.notice && (
        <div className="alert alert-success" role="status">{location.state.notice}</div>
      )}
      <form className="customer-ledger-filter-card mb-4" onSubmit={applyFilters}>
        <div className={`customer-ledger-filter-grid${preset === 'custom' || preset === 'month' ? ' customer-ledger-filter-grid-custom' : ''}`}>
          <div className="customer-ledger-filter-fields">
            <div>
              <label className="form-label" htmlFor="ledger-period">Period</label>
              <select
                className="form-select customer-form-control"
                id="ledger-period"
                onChange={(event) => setPreset(event.target.value)}
                value={preset}
              >
                <option value="financial_year">Financial Year</option>
                <option value="year">Year</option>
                <option value="month">Month</option>
                <option value="custom">Custom date range</option>
              </select>
            </div>
            {preset !== 'custom' && (
              <div>
                <label className="form-label" htmlFor="ledger-year">
                  {preset === 'financial_year' ? 'Financial year starting' : 'Year'}
                </label>
                <select
                  className="form-select customer-form-control"
                  id="ledger-year"
                  onChange={(event) => setYear(Number(event.target.value))}
                  value={year}
                >
                  {yearOptions.map((option) => (
                    <option key={option} value={option}>
                      {preset === 'financial_year' ? `${option}–${String(option + 1).slice(-2)}` : option}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {preset === 'month' && (
              <div>
                <label className="form-label" htmlFor="ledger-month">Month</label>
                <select
                  className="form-select customer-form-control"
                  id="ledger-month"
                  onChange={(event) => setMonth(Number(event.target.value))}
                  value={month}
                >
                  {MONTHS.map((name, index) => (
                    <option key={name} value={index + 1}>{name}</option>
                  ))}
                </select>
              </div>
            )}
            {preset === 'custom' && (
              <>
                <div>
                  <label className="form-label" htmlFor="ledger-from-date">From date</label>
                  <input
                    className="form-control customer-form-control"
                    id="ledger-from-date"
                    onChange={(event) => setFromDate(event.target.value)}
                    type="date"
                    value={fromDate}
                  />
                </div>
                <div>
                  <label className="form-label" htmlFor="ledger-to-date">To date</label>
                  <input
                    className="form-control customer-form-control"
                    id="ledger-to-date"
                    onChange={(event) => setToDate(event.target.value)}
                    type="date"
                    value={toDate}
                  />
                </div>
              </>
            )}
          </div>
          <div className="customer-ledger-filter-actions">
            <button className="btn customer-ledger-apply-button" disabled={isLoading} type="submit">
              <i className="bi bi-funnel" aria-hidden="true" />
              Apply
            </button>
            {ledger && (
              <CustomerLedgerPdfAction
                customerId={id}
                customerName={ledger.customer.name}
                dateRange={range}
              />
            )}
            {ledger?.customer && (
              <Link
                className="btn customer-ledger-edit-button"
                to={`/ledger/customers/${ledger.customer.customer_id}/payments`}
              >
                <i className="bi bi-pencil" aria-hidden="true" />
                Edit Payments
              </Link>
            )}
          </div>
        </div>
      </form>

      {error ? (
        <div className="customer-state-panel customer-page-card" role="alert">
          <span className="customer-state-icon error"><i className="bi bi-exclamation-circle" aria-hidden="true" /></span>
          <h3>Customer ledger could not be loaded</h3>
          <p>{error}</p>
          <button
            className="btn btn-outline-secondary btn-sm"
            onClick={() => {
              setIsLoading(true)
              setRange({ ...range })
            }}
            type="button"
          >
            Retry
          </button>
        </div>
      ) : isLoading || !ledger ? (
        <div className="customer-state-panel customer-page-card" role="status">
          <span className="spinner-border text-secondary mb-3" aria-hidden="true" />
          <h3>Loading customer ledger</h3>
        </div>
      ) : (
        <>
          <div className="customer-ledger-balance-row mb-4">
            <article className="customer-ledger-balance-card">
              <span aria-hidden="true" className="customer-ledger-balance-icon">
                <i className="bi bi-file-earmark-text" />
              </span>
              <div className="customer-ledger-balance-copy">
                <span>Total Billed</span>
                <strong>{formatCustomerMoney(summaryAmounts.totalBilled)}</strong>
              </div>
            </article>
            <article className="customer-ledger-balance-card">
              <span aria-hidden="true" className="customer-ledger-balance-icon">
                <i className="bi bi-wallet2" />
              </span>
              <div className="customer-ledger-balance-copy">
                <span>Total Amount Received</span>
                <strong>{formatCustomerMoney(summaryAmounts.totalAmountReceived)}</strong>
              </div>
            </article>
            <article className="customer-ledger-balance-card closing">
              <span aria-hidden="true" className="customer-ledger-balance-icon">
                <i className="bi bi-graph-up-arrow" />
              </span>
              <div className="customer-ledger-balance-copy">
                <span>Amount Pending</span>
                <strong>{formatCustomerMoney(summaryAmounts.amountPending)}</strong>
              </div>
            </article>
          </div>

          <section className="customer-list-card customer-ledger-card">
            <div className="customer-list-toolbar">
              <div className="customer-ledger-entries-title">
                <span aria-hidden="true" className="customer-ledger-entries-icon">
                  <i className="bi bi-journal-text" />
                </span>
                <div>
                  <h2 className="customer-section-title mb-1">Ledger Entries</h2>
                  <p className="customer-section-caption mb-0">
                    {formatDisplayDate(ledger.start_date)} – {formatDisplayDate(ledger.end_date)}
                  </p>
                </div>
              </div>
              <span className="customer-ledger-entry-count">
                {ledger.total.toLocaleString('en-IN')} entries
              </span>
            </div>
            {ledger.entries.length === 0 ? (
              <div className="customer-associated-empty">No transactions in this period.</div>
            ) : (
              <div className="table-responsive">
                <table className="table customer-table customer-ledger-table align-middle mb-0">
                  <thead>
                    <tr>
                      <th scope="col">Date</th>
                      <th scope="col">Particulars</th>
                      <th scope="col">Vch Type</th>
                      <th scope="col">Vch No.</th>
                      <th className="text-end" scope="col">Received / TDS</th>
                      <th className="text-end" scope="col">Bill Amount</th>
                      <th className="text-end" scope="col">Balance</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ledger.entries.map((entry, index) => {
                      const amounts = customerLedgerEntryAmounts(entry)
                      return (
                        <tr key={`${entry.date}-${entry.voucher_number}-${entry.voucher_type}-${index}`}>
                          <td className="text-nowrap">{formatDisplayDate(entry.date)}</td>
                          <td>
                            {entry.voucher_type === 'Purchase'
                              ? entry.voucher_number
                              : entry.particulars}
                          </td>
                          <td>{entry.voucher_type}</td>
                          <td>{entry.voucher_number}</td>
                          <td className="text-end text-nowrap">{formatLedgerCellAmount(amounts.receivedOrTds)}</td>
                          <td className="text-end text-nowrap">{formatLedgerCellAmount(amounts.billAmount)}</td>
                          <td className="text-end text-nowrap">{formatCustomerMoney(amounts.balance)}</td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {ledger.total > ledger.limit && (
              <div className="customer-pagination d-flex align-items-center justify-content-between gap-3">
                <span className="customer-pagination-label">
                  Page {page} of {pageCount}
                </span>
                <div className="customer-pagination-controls">
                  <button
                    aria-label="Previous page"
                    className="btn btn-outline-secondary btn-sm"
                    disabled={page <= 1 || isLoading}
                    onClick={() => {
                      setIsLoading(true)
                      setPage((value) => value - 1)
                    }}
                    type="button"
                  >
                    <i className="bi bi-chevron-left" aria-hidden="true" />
                  </button>
                  <span className="customer-page-number">{page}</span>
                  <button
                    aria-label="Next page"
                    className="btn btn-outline-secondary btn-sm"
                    disabled={page >= pageCount || isLoading}
                    onClick={() => {
                      setIsLoading(true)
                      setPage((value) => value + 1)
                    }}
                    type="button"
                  >
                    <i className="bi bi-chevron-right" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </section>
        </>
      )}
    </section>
  )
}

export default CustomerLedgerPage
