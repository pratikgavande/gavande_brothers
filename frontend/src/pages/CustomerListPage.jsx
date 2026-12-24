import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import SearchControl from '../components/SearchControl.jsx'
import { fetchBillCount, getBillErrorMessage } from '../services/billService.js'
import {
  fetchCustomers,
  getCustomerErrorMessage,
} from '../services/customerService.js'
import './CustomerPages.css'

const CUSTOMER_PAGE_LIMIT = 10

function CustomerListPage() {
  const location = useLocation()
  const [customers, setCustomers] = useState([])
  const [pagination, setPagination] = useState(null)
  const [summary, setSummary] = useState({ customers: null, bills: null })
  const [isSummaryLoading, setIsSummaryLoading] = useState(true)
  const [summaryError, setSummaryError] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState('')
  const [notice, setNotice] = useState(location.state?.notice ?? '')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    const controller = new AbortController()

    fetchCustomers({
      page,
      search,
      limit: CUSTOMER_PAGE_LIMIT,
      signal: controller.signal,
    })
      .then((result) => {
        if (!controller.signal.aborted) {
          setCustomers(result.customers)
          setPagination(result.pagination)
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setCustomers([])
          setPagination(null)
          setErrorMessage(getCustomerErrorMessage(error))
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false)
      })

    return () => controller.abort()
  }, [page, search, reloadKey])

  useEffect(() => {
    const controller = new AbortController()
    Promise.all([
      fetchCustomers({ page: 1, signal: controller.signal }),
      fetchBillCount(controller.signal),
    ])
      .then(([customerResult, billCount]) => {
        if (!controller.signal.aborted) {
          setSummary({
            customers: customerResult.pagination.total,
            bills: billCount,
          })
          setSummaryError('')
        }
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setSummary({ customers: null, bills: null })
          setSummaryError(
            error.response
              ? getCustomerErrorMessage(error)
              : getBillErrorMessage(error),
          )
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsSummaryLoading(false)
      })
    return () => controller.abort()
  }, [reloadKey])

  function retryLoading() {
    setIsLoading(true)
    setIsSummaryLoading(true)
    setErrorMessage('')
    setSummaryError('')
    setReloadKey((key) => key + 1)
  }

  function submitSearch(event) {
    event.preventDefault()
    const nextSearch = searchInput.trim()
    if (nextSearch === search && page === 1) {
      retryLoading()
      return
    }
    setIsLoading(true)
    setErrorMessage('')
    setPage(1)
    setSearch(nextSearch)
  }

  function clearSearch() {
    setIsLoading(true)
    setErrorMessage('')
    setSearchInput('')
    setSearch('')
    setPage(1)
  }

  function changePage(nextPage) {
    setIsLoading(true)
    setErrorMessage('')
    setPage(nextPage)
  }

  const pageCount = pagination
    ? Math.max(1, Math.ceil(pagination.total / pagination.limit))
    : 1
  const firstRecord = pagination?.total ? (page - 1) * pagination.limit + 1 : 0
  const lastRecord = pagination
    ? Math.min(page * pagination.limit, pagination.total)
    : 0

  return (
    <section className="customer-page customer-directory-page">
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

      {summaryError && (
        <div className="alert alert-warning d-flex flex-wrap align-items-center justify-content-between gap-3" role="status">
          <span>{summaryError}</span>
          <button className="btn overview-row-action" onClick={retryLoading} type="button">
            Retry totals
          </button>
        </div>
      )}

      <div className="customer-directory-summary-row">
        <div className="row g-3 g-xl-3 customer-directory-summary-cards">
          <div className="col-12 col-sm-6">
            <article className="customer-directory-summary-card">
              <span className="customer-directory-summary-icon">
                <i className="bi bi-people-fill" aria-hidden="true" />
              </span>
              <div>
                <span className="customer-directory-summary-label">Total Customers</span>
                <strong className="customer-directory-summary-value">
                  {isSummaryLoading ? '—' : summary.customers?.toLocaleString('en-IN') ?? '—'}
                </strong>
              </div>
            </article>
          </div>
          <div className="col-12 col-sm-6">
            <article className="customer-directory-summary-card">
              <span className="customer-directory-summary-icon">
                <i className="bi bi-file-earmark-text" aria-hidden="true" />
              </span>
              <div>
                <span className="customer-directory-summary-label">Total Bills</span>
                <strong className="customer-directory-summary-value">
                  {isSummaryLoading ? '—' : summary.bills?.toLocaleString('en-IN') ?? '—'}
                </strong>
              </div>
            </article>
          </div>
        </div>
      </div>

      <div className="customer-list-card customer-directory-card">
        <div className="customer-directory-search-panel">
          <SearchControl
            ariaLabel="Search customers by name, phone, or email"
            className="customer-search-form"
            disabled={isLoading}
            id="customer-directory-search"
            label="Search customers by name, phone, or email"
            maxLength={250}
            onChange={(event) => setSearchInput(event.target.value)}
            onClear={clearSearch}
            onSubmit={submitSearch}
            placeholder="Search customers by name, phone or email..."
            showClear={Boolean(search)}
            value={searchInput}
          />
          <Link className="btn customer-directory-add" to="/customers/new">
            <i className="bi bi-person-plus me-2" aria-hidden="true" />
            Add Customer
          </Link>
        </div>

        {errorMessage ? (
          <div className="customer-state-panel" role="alert">
            <span className="customer-state-icon error">
              <i className="bi bi-exclamation-circle" aria-hidden="true" />
            </span>
            <h3>Customers could not be loaded</h3>
            <p>{errorMessage}</p>
            <button
              className="btn btn-outline-secondary btn-sm"
              onClick={retryLoading}
              type="button"
            >
              Retry
            </button>
          </div>
        ) : isLoading ? (
          <div className="customer-state-panel" role="status">
            <span className="spinner-border text-secondary mb-3" aria-hidden="true" />
            <h3>Loading customers</h3>
            <p>Please wait while customer records are retrieved.</p>
          </div>
        ) : customers.length === 0 ? (
          <div className="customer-state-panel">
            <span className="customer-state-icon">
              <i className="bi bi-person-lines-fill" aria-hidden="true" />
            </span>
            <h3>{search ? 'No matching customers' : 'No customers yet'}</h3>
            <p>
              {search
                ? 'Try another name or mobile number.'
                : 'Add a customer to start building your customer directory.'}
            </p>
            {search ? (
              <button className="btn btn-outline-secondary btn-sm" onClick={clearSearch} type="button">
                Clear search
              </button>
            ) : (
              <Link className="btn customer-directory-add" to="/customers/new">
                Add Customer
              </Link>
            )}
          </div>
        ) : (
          <>
            <div className="table-responsive">
              <table className="table customer-table align-middle mb-0">
                <thead>
                  <tr>
                    <th scope="col">Customer Name</th>
                    <th scope="col">Mobile Number</th>
                    <th scope="col">Email</th>
                    <th scope="col">Address</th>
                    <th className="text-end" scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {customers.map((customer) => (
                    <tr key={customer.customer_id}>
                      <td>
                        <div className="customer-directory-identity">
                          <span className="customer-directory-avatar" aria-hidden="true">
                            {customer.name.trim().charAt(0).toUpperCase()}
                          </span>
                          <span className="customer-row-name">{customer.name}</span>
                        </div>
                      </td>
                      <td className="text-nowrap">{customer.mobile}</td>
                      <td>{customer.email || <span className="text-muted">—</span>}</td>
                      <td className="customer-address-cell" title={customer.address}>
                        {customer.address || <span className="text-muted">—</span>}
                      </td>
                      <td>
                        <div className="customer-directory-row-actions">
                          <Link
                            aria-label={`View ${customer.name}`}
                            className="overview-row-action"
                            to={`/customers/${customer.customer_id}`}
                            title="View customer"
                          >
                            <i className="bi bi-eye-fill" aria-hidden="true" />
                            <span>View</span>
                          </Link>
                          <Link
                            aria-label={`Edit ${customer.name}`}
                            className="overview-row-action"
                            to={`/customers/${customer.customer_id}/edit`}
                            title="Edit customer"
                          >
                            <i className="bi bi-pencil-fill" aria-hidden="true" />
                            <span>Edit</span>
                          </Link>
                          <Link
                            aria-label={`Record payment for ${customer.name}`}
                            className="btn customer-payment-action"
                            to={`/ledger/customers/${customer.customer_id}/payment`}
                            title={`Record payment for ${customer.name}`}
                          >
                            <i className="bi bi-plus-circle" aria-hidden="true" />
                            <span>Payment</span>
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="customer-pagination d-flex flex-wrap align-items-center justify-content-between gap-3">
              <span className="customer-pagination-label">
                Showing {firstRecord} to {lastRecord} of {pagination.total.toLocaleString('en-IN')} customers
              </span>
              <div className="customer-pagination-controls">
                <button
                  aria-label="Previous page"
                  className="btn btn-outline-secondary btn-sm"
                  disabled={page <= 1 || isLoading}
                  onClick={() => changePage(page - 1)}
                  type="button"
                >
                  <i className="bi bi-chevron-left" aria-hidden="true" />
                </button>
                <span aria-current="page" className="customer-page-number">
                  {page}
                </span>
                <button
                  aria-label="Next page"
                  className="btn btn-outline-secondary btn-sm"
                  disabled={page >= pageCount || isLoading}
                  onClick={() => changePage(page + 1)}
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

export default CustomerListPage
