import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { fetchCustomers, getCustomerErrorMessage } from '../services/customerService.js'
import './CustomerPages.css'

function CustomerListPage() {
  const location = useLocation()
  const [customers, setCustomers] = useState([])
  const [pagination, setPagination] = useState(null)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState('')
  const [notice, setNotice] = useState(location.state?.notice ?? '')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    const controller = new AbortController()

    fetchCustomers({ page, search, signal: controller.signal })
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

  function retryLoading() {
    setIsLoading(true)
    setErrorMessage('')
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
    <section className="customer-page">
      <div className="customer-page-heading d-flex flex-wrap align-items-end justify-content-between gap-3 mb-4">
        <div>
          <div className="page-eyebrow mb-2">Customer directory</div>
          <h1 className="page-title mb-2">Customer Management</h1>
          <p className="customer-page-subtitle mb-0">
            Manage your Gavande Bros customers.
          </p>
        </div>
        <Link className="btn customer-primary-button" to="/customers/new">
          <i className="bi bi-person-plus me-2" aria-hidden="true" />
          Add New Customer
        </Link>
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

      <div className="customer-summary-card mb-4">
        <span className="customer-summary-icon">
          <i className="bi bi-people" aria-hidden="true" />
        </span>
        <div>
          <div className="customer-summary-label">
            {search ? 'Matching customers' : 'Total customers'}
          </div>
          {isLoading && !pagination ? (
            <div className="placeholder-glow">
              <span className="placeholder col-5 customer-summary-placeholder" />
            </div>
          ) : (
            <div className="customer-summary-value">
              {pagination ? pagination.total.toLocaleString('en-IN') : '—'}
            </div>
          )}
        </div>
        <span className="customer-summary-caption ms-auto">All matching records</span>
      </div>

      <div className="customer-list-card">
        <div className="customer-list-toolbar d-flex flex-wrap align-items-center justify-content-between gap-3">
          <div>
            <h2 className="customer-section-title mb-1">Customers</h2>
            <p className="customer-section-caption mb-0">
              Search by customer name or mobile number
            </p>
          </div>
          <form className="customer-search-form" onSubmit={submitSearch} role="search">
            <div className="input-group">
              <span className="input-group-text">
                <i className="bi bi-search" aria-hidden="true" />
              </span>
              <input
                aria-label="Search customers by name or mobile number"
                className="form-control"
                maxLength={250}
                onChange={(event) => setSearchInput(event.target.value)}
                placeholder="Search customers"
                type="search"
                value={searchInput}
              />
              {search && (
                <button
                  aria-label="Clear search"
                  className="btn btn-outline-secondary"
                  onClick={clearSearch}
                  type="button"
                >
                  <i className="bi bi-x-lg" aria-hidden="true" />
                </button>
              )}
              <button className="btn customer-search-button" disabled={isLoading} type="submit">
                Search
              </button>
            </div>
          </form>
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
              <Link className="btn btn-outline-primary btn-sm" to="/customers/new">
                Add New Customer
              </Link>
            )}
          </div>
        ) : (
          <>
            <div className="table-responsive">
              <table className="table customer-table align-middle mb-0">
                <thead>
                  <tr>
                    <th scope="col">Customer</th>
                    <th scope="col">Mobile number</th>
                    <th scope="col">Email</th>
                    <th scope="col">Address</th>
                    <th className="text-end" scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {customers.map((customer) => (
                    <tr key={customer.customer_id}>
                      <td>
                        <div className="customer-identity">
                          <span className="customer-row-avatar" aria-hidden="true">
                            {customer.name.trim().charAt(0).toUpperCase()}
                          </span>
                          <span>
                            <span className="customer-row-name">{customer.name}</span>
                            <span className="customer-row-id">ID {customer.customer_id}</span>
                          </span>
                        </div>
                      </td>
                      <td className="text-nowrap">{customer.mobile}</td>
                      <td>{customer.email || <span className="text-muted">—</span>}</td>
                      <td className="customer-address-cell" title={customer.address}>
                        {customer.address || <span className="text-muted">—</span>}
                      </td>
                      <td>
                        <div className="d-flex justify-content-end gap-2">
                          <Link
                            aria-label={`View ${customer.name}`}
                            className="customer-row-action"
                            to={`/customers/${customer.customer_id}`}
                            title="View customer"
                          >
                            <i className="bi bi-eye" aria-hidden="true" />
                          </Link>
                          <Link
                            aria-label={`Edit ${customer.name}`}
                            className="customer-row-action"
                            to={`/customers/${customer.customer_id}/edit`}
                            title="Edit customer"
                          >
                            <i className="bi bi-pencil" aria-hidden="true" />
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
                Showing {firstRecord}–{lastRecord} of {pagination.total.toLocaleString('en-IN')} customers
              </span>
              <div className="d-flex align-items-center gap-2">
                <button
                  aria-label="Previous page"
                  className="btn btn-outline-secondary btn-sm"
                  disabled={page <= 1 || isLoading}
                  onClick={() => changePage(page - 1)}
                  type="button"
                >
                  <i className="bi bi-chevron-left me-1" aria-hidden="true" />
                  Previous
                </button>
                <span className="customer-page-number">
                  Page {page} of {pageCount}
                </span>
                <button
                  aria-label="Next page"
                  className="btn btn-outline-secondary btn-sm"
                  disabled={page >= pageCount || isLoading}
                  onClick={() => changePage(page + 1)}
                  type="button"
                >
                  Next
                  <i className="bi bi-chevron-right ms-1" aria-hidden="true" />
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
