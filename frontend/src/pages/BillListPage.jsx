import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import BillActions from '../components/BillActions.jsx'
import FilterToggle from '../components/FilterToggle.jsx'
import SearchControl from '../components/SearchControl.jsx'
import {
  fetchAllBills,
  fetchAllCustomers,
  formatBillNumber,
  getBillErrorMessage,
} from '../services/billService.js'
import { formatDisplayDate } from '../services/dateFormat.js'
import './Bills.css'

const PAGE_SIZE = 10
const EMPTY_BILLS = []
const currencyFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
})
function formatCurrency(value) {
  return currencyFormatter.format(value)
}

const summaryConfig = [
  { key: 'customers', label: 'Total Customers', icon: 'bi-people-fill' },
  { key: 'count', label: 'Total Bills', icon: 'bi-file-earmark-text' },
]

function BillSummaryCard({ card, value, isLoading }) {
  return (
    <article className="bill-summary-card">
      <span className="bill-summary-icon">
        <i className={`bi ${card.icon}`} aria-hidden="true" />
      </span>
      <div className="bill-summary-copy min-w-0">
        <div className="bill-summary-label">{card.label}</div>
        {isLoading ? (
          <div className="placeholder-glow mt-2" aria-label="Loading statistic">
            <span className="placeholder col-8 bill-summary-placeholder" />
          </div>
        ) : (
          <div className="bill-summary-value">
            {value === null ? '—' : value.toLocaleString('en-IN')}
          </div>
        )}
      </div>
    </article>
  )
}

function BillListPage() {
  const location = useLocation()
  const [bills, setBills] = useState([])
  const [customers, setCustomers] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState('')
  const [notice, setNotice] = useState(location.state?.notice ?? '')
  const [search, setSearch] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [billNoFilter, setBillNoFilter] = useState('')
  const [appliedBillNoFilter, setAppliedBillNoFilter] = useState('')
  const [dateFilter, setDateFilter] = useState('')
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [page, setPage] = useState(1)
  const [reloadKey, setReloadKey] = useState(0)
  const [filterRetryKey, setFilterRetryKey] = useState(0)
  const [serverFilterResult, setServerFilterResult] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    Promise.all([
      fetchAllBills(controller.signal),
      fetchAllCustomers(controller.signal),
    ])
      .then(([billRecords, customerRecords]) => {
        if (!controller.signal.aborted) {
          setBills(billRecords)
          setCustomers(customerRecords)
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setBills([])
          setCustomers([])
          setErrorMessage(getBillErrorMessage(error))
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false)
      })
    return () => controller.abort()
  }, [reloadKey])

  useEffect(() => {
    const timeout = window.setTimeout(
      () => setAppliedBillNoFilter(billNoFilter),
      300,
    )
    return () => window.clearTimeout(timeout)
  }, [billNoFilter])

  const activeServerFilterKey = JSON.stringify([appliedBillNoFilter, dateFilter])
  const hasServerFilters = Boolean(appliedBillNoFilter || dateFilter)

  useEffect(() => {
    if (!hasServerFilters) return undefined
    const controller = new AbortController()
    const filters = {
      ...(appliedBillNoFilter ? { billNo: appliedBillNoFilter } : {}),
      ...(dateFilter ? { date: dateFilter } : {}),
    }
    fetchAllBills(controller.signal, filters)
      .then((records) => {
        if (!controller.signal.aborted) {
          setServerFilterResult({
            key: activeServerFilterKey,
            records,
          })
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setServerFilterResult({
            key: activeServerFilterKey,
            error: getBillErrorMessage(error),
          })
        }
      })
    return () => controller.abort()
  }, [
    activeServerFilterKey,
    appliedBillNoFilter,
    dateFilter,
    filterRetryKey,
    hasServerFilters,
  ])

  const customerByID = useMemo(
    () => new Map(customers.map((customer) => [customer.customer_id, customer])),
    [customers],
  )
  const currentServerFilterResult =
    serverFilterResult?.key === activeServerFilterKey ? serverFilterResult : null
  const filteredSourceBills = hasServerFilters
    ? currentServerFilterResult?.records ?? EMPTY_BILLS
    : bills
  const isFiltering = hasServerFilters && !currentServerFilterResult

  const filteredBills = useMemo(() => {
    const normalizedSearch = search.trim().toLocaleLowerCase('en-IN')
    return filteredSourceBills.filter((bill) => {
      const customer = customerByID.get(bill.customer_id)
      const searchValues = [
        formatBillNumber(bill.bill_no),
        customer?.name,
        customer?.mobile,
        bill.engineers_name,
        bill.site_name,
        bill.location,
      ]
      const matchesSearch =
        !normalizedSearch ||
        searchValues.some((value) =>
          String(value ?? '').toLocaleLowerCase('en-IN').includes(normalizedSearch),
        )
      return matchesSearch
    })
  }, [customerByID, filteredSourceBills, search])

  const summaryValues = useMemo(
    () => ({ customers: customers.length, count: bills.length }),
    [bills.length, customers.length],
  )

  const pageCount = Math.max(1, Math.ceil(filteredBills.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const pageBills = filteredBills.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  )

  function retryLoading() {
    setIsLoading(true)
    setErrorMessage('')
    setReloadKey((key) => key + 1)
  }

  function clearFilters() {
    setSearch('')
    setSearchInput('')
    setBillNoFilter('')
    setDateFilter('')
    setPage(1)
    setFiltersOpen(false)
  }

  function applySearch(event) {
    event.preventDefault()
    setSearch(searchInput.trim())
    setPage(1)
  }

  return (
    <section className="bill-page">
      <div className="bill-list-page-heading">
        
        <div className="bill-list-heading-actions">
          <div className="bill-summary-grid">
            {summaryConfig.map((card) => (
              <BillSummaryCard
                card={card}
                isLoading={isLoading}
                key={card.key}
                value={errorMessage ? null : summaryValues[card.key]}
              />
            ))}
          </div>
          <Link className="btn bill-create-button" to="/bills/new">
            <i className="bi bi-file-earmark-plus me-2" aria-hidden="true" />
            Create New Bill
          </Link>
        </div>
      </div>

      {notice && (
        <div className="alert alert-success alert-dismissible" role="status">
          <i className="bi bi-check-circle me-2" aria-hidden="true" />
          {notice}
          <button
            aria-label="Dismiss"
            className="btn-close"
            onClick={() => setNotice('')}
            type="button"
          />
        </div>
      )}

      <div className="bill-list-card bill-index-list-card">
        <div className="bill-list-toolbar">
          <div className="bill-filter-grid">
            <SearchControl
              ariaLabel="Search customers, engineer, and site"
              className="bill-search-form"
              disabled={isLoading}
              id="bill-search"
              label="Search customers, engineer, and site"
              onChange={(event) => setSearchInput(event.target.value)}
              onSubmit={applySearch}
              placeholder="Customer, engineer, site..."
              value={searchInput}
            />
            <div className="input-group bill-date-filter">
              <span className="input-group-text">
                <i className="bi bi-calendar-check" aria-hidden="true" />
              </span>
              <input
                aria-label="Filter by bill date"
                className="form-control"
                id="bill-date-filter"
                onChange={(event) => {
                  setDateFilter(event.target.value)
                  setPage(1)
                }}
                type="date"
                value={dateFilter}
              />
            </div>
            <FilterToggle
              active={Boolean(billNoFilter || dateFilter)}
              className="bill-filter-toggle"
              expanded={filtersOpen}
              onClick={() => setFiltersOpen((open) => !open)}
            />
            {(search || billNoFilter || dateFilter) && (
              <button className="btn bill-clear-filter" onClick={clearFilters} type="button">
                Clear
              </button>
            )}
          </div>
          {filtersOpen && (
            <div className="bill-advanced-filters">
              <label htmlFor="bill-number-filter">Bill number</label>
              <input
                className="form-control"
                id="bill-number-filter"
                inputMode="numeric"
                onChange={(event) => {
                  setBillNoFilter(event.target.value.trim())
                  setPage(1)
                }}
                placeholder="Enter bill number"
                type="text"
                value={billNoFilter}
              />
            </div>
          )}
        </div>

        {errorMessage ? (
          <div className="customer-state-panel" role="alert">
            <span className="customer-state-icon error">
              <i className="bi bi-exclamation-circle" aria-hidden="true" />
            </span>
            <h3>Bills could not be loaded</h3>
            <p>{errorMessage}</p>
            <button className="btn btn-outline-secondary btn-sm" onClick={retryLoading} type="button">
              Retry
            </button>
          </div>
        ) : isLoading ? (
          <div className="customer-state-panel" role="status">
            <span className="spinner-border text-secondary mb-3" aria-hidden="true" />
            <h3>Loading bills</h3>
            <p>Retrieving and verifying all bill pages.</p>
          </div>
        ) : currentServerFilterResult?.error ? (
          <div className="customer-state-panel" role="alert">
            <span className="customer-state-icon error">
              <i className="bi bi-exclamation-circle" aria-hidden="true" />
            </span>
            <h3>Bill filters could not be applied</h3>
            <p>{currentServerFilterResult.error}</p>
            <button
              className="btn btn-outline-secondary btn-sm"
              onClick={() => setFilterRetryKey((key) => key + 1)}
              type="button"
            >
              Retry
            </button>
          </div>
        ) : isFiltering ? (
          <div className="customer-state-panel" role="status">
            <span className="spinner-border text-secondary mb-3" aria-hidden="true" />
            <h3>Applying bill filters</h3>
            <p>Retrieving matching records from the bill API.</p>
          </div>
        ) : pageBills.length === 0 ? (
          <div className="customer-state-panel">
            <span className="customer-state-icon">
              <i className="bi bi-receipt" aria-hidden="true" />
            </span>
            <h3>{bills.length === 0 ? 'No bills yet' : 'No matching bills'}</h3>
            <p>
              {bills.length === 0
                ? 'Create a bill for an existing customer to get started.'
                : 'Try adjusting the search or filters.'}
            </p>
            {bills.length === 0 ? (
              <Link className="btn customer-primary-button btn-sm" to="/bills/new">
                Create New Bill
              </Link>
            ) : (
              <button className="btn btn-outline-secondary btn-sm" onClick={clearFilters} type="button">
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <>
            <div className="table-responsive">
              <table className="table bill-table align-middle mb-0">
                <thead>
                  <tr>
                    <th scope="col"><i className="bi bi-receipt me-2" aria-hidden="true" />Bill Number</th>
                    <th scope="col"><i className="bi bi-person me-2" aria-hidden="true" />Customer</th>
                    <th scope="col"><i className="bi bi-calendar3 me-2" aria-hidden="true" />Date</th>
                    <th scope="col"><i className="bi bi-gear me-2" aria-hidden="true" />Engineer / Site</th>
                    <th scope="col"><i className="bi bi-currency-rupee me-2" aria-hidden="true" />Amount</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pageBills.map((bill) => {
                    const customer = customerByID.get(bill.customer_id)
                    return (
                      <tr key={bill.bill_id}>
                        <td>
                          <Link className="bill-number-link" to={`/bills/${bill.bill_id}`}>
                            #{formatBillNumber(bill.bill_no)}
                          </Link>
                        </td>
                        <td>
                          <span className="bill-cell-primary">
                            {customer?.name || 'Customer details unavailable'}
                          </span>
                          {customer?.mobile && (
                            <span className="bill-cell-secondary">{customer.mobile}</span>
                          )}
                        </td>
                        <td>{formatDisplayDate(bill.date)}</td>
                        <td>
                          <span className="bill-cell-primary">{bill.engineers_name || '—'}</span>
                          <span className="bill-cell-secondary">
                            {[bill.site_name, bill.location].filter(Boolean).join(' · ') || '—'}
                          </span>
                        </td>
                        <td>{formatCurrency(bill.amount)}</td>
                        <td>
                          <div className="bill-row-actions">
                            <Link
                              aria-label={`View bill ${bill.bill_no}`}
                              className="overview-row-action view"
                              title="View bill"
                              to={`/bills/${bill.bill_id}`}
                            >
                              <i className="bi bi-eye-fill" aria-hidden="true" />
                              <span>View</span>
                            </Link>
                            <Link
                              aria-label={`Edit bill ${bill.bill_no}`}
                              className="overview-row-action edit"
                              title="Edit bill"
                              to={`/bills/${bill.bill_id}/edit`}
                            >
                              <i className="bi bi-pencil-fill" aria-hidden="true" />
                              <span>Edit</span>
                            </Link>
                            <BillActions
                              bill={bill}
                              compact
                              showPDFLabel
                            />
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
            <div className="bill-pagination d-flex flex-wrap align-items-center justify-content-between gap-2">
              <span>
                Showing {(currentPage - 1) * PAGE_SIZE + 1} to{' '}
                {Math.min(currentPage * PAGE_SIZE, filteredBills.length)} of{' '}
                {filteredBills.length.toLocaleString('en-IN')} bills
              </span>
              <div className="d-flex align-items-center gap-2">
                <button
                  aria-label="Previous bill page"
                  className="btn btn-sm bill-page-pagination-button"
                  disabled={currentPage === 1}
                  onClick={() => setPage(currentPage - 1)}
                  type="button"
                >
                  <i className="bi bi-chevron-left" aria-hidden="true" />
                </button>
                <span aria-current="page" className="bill-page-pagination-number">
                  {currentPage}
                </span>
                <button
                  aria-label="Next bill page"
                  className="btn btn-sm bill-page-pagination-button"
                  disabled={currentPage === pageCount}
                  onClick={() => setPage(currentPage + 1)}
                  type="button"
                >
                  <i className="bi bi-chevron-right" aria-hidden="true" />
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </section>
  )
}

export default BillListPage
