import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { fetchCustomer, fetchCustomerBills, getCustomerErrorMessage } from '../services/customerService.js'
import './CustomerPages.css'

const currencyFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
})

const dateFormatter = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
})

function isValidCustomerID(value) {
  const id = Number(value)
  return Number.isSafeInteger(id) && id > 0 && id <= 2_147_483_647
}

function formatBillDate(value) {
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : dateFormatter.format(date)
}

function CustomerDetailsPage() {
  const { id } = useParams()
  const location = useLocation()
  const [customer, setCustomer] = useState(null)
  const [bills, setBills] = useState([])
  const [billTotal, setBillTotal] = useState(0)
  const [isLoading, setIsLoading] = useState(true)
  const [billError, setBillError] = useState('')
  const [errorMessage, setErrorMessage] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller

    if (!isValidCustomerID(id)) {
      return () => controller.abort()
    }

    Promise.allSettled([
      fetchCustomer(id, { signal }),
      fetchCustomerBills(id, { signal }),
    ])
      .then(([customerResult, billResult]) => {
        if (customerResult.status === 'rejected') {
          throw customerResult.reason
        }
        if (!signal.aborted) {
          setCustomer(customerResult.value)
          if (billResult.status === 'fulfilled') {
            setBills(billResult.value.bills)
            setBillTotal(billResult.value.total)
          } else {
            setBillError('Associated bills could not be loaded right now.')
          }
        }
      })
      .catch((error) => {
        if (!signal.aborted) setErrorMessage(getCustomerErrorMessage(error))
      })
      .finally(() => {
        if (!signal.aborted) setIsLoading(false)
      })

    return () => controller.abort()
  }, [id])

  const details = customer
    ? [
        ['Customer ID', customer.customer_id],
        ['Mobile number', customer.mobile],
        ['Email address', customer.email || '—'],
        ['GST number', customer.gst_no || '—'],
        ['Address', customer.address || '—'],
        ['Status (stored value)', customer.status],
      ]
    : []

  if (!isValidCustomerID(id)) {
    return (
      <section className="customer-page">
        <div className="customer-state-panel customer-page-card" role="alert">
          <span className="customer-state-icon error">
            <i className="bi bi-exclamation-circle" aria-hidden="true" />
          </span>
          <h3>Invalid customer ID</h3>
          <p>Customer ID must be a positive 32-bit integer.</p>
          <Link className="btn btn-outline-secondary btn-sm" to="/customers">
            Return to customers
          </Link>
        </div>
      </section>
    )
  }

  return (
    <section className="customer-page">
      <div className="customer-page-heading d-flex flex-wrap align-items-end justify-content-between gap-3 mb-4">
        <div>
          <div className="page-eyebrow mb-2">Customer directory</div>
          <h1 className="page-title mb-2">Customer Details</h1>
          <p className="customer-page-subtitle mb-0">
            View the customer information available in your billing system.
          </p>
        </div>
        <Link className="btn btn-outline-secondary customer-secondary-button" to="/customers">
          <i className="bi bi-arrow-left me-2" aria-hidden="true" />
          Back to Customers
        </Link>
      </div>

      {location.state?.notice && (
        <div className="alert alert-success" role="status">
          <i className="bi bi-check-circle me-2" aria-hidden="true" />
          {location.state.notice}
        </div>
      )}

      {errorMessage ? (
        <div className="customer-state-panel customer-page-card" role="alert">
          <span className="customer-state-icon error">
            <i className="bi bi-exclamation-circle" aria-hidden="true" />
          </span>
          <h3>Customer could not be loaded</h3>
          <p>{errorMessage}</p>
          <Link className="btn btn-outline-secondary btn-sm" to="/customers">
            Return to customers
          </Link>
        </div>
      ) : isLoading ? (
        <div className="customer-state-panel customer-page-card" role="status">
          <span className="spinner-border text-secondary mb-3" aria-hidden="true" />
          <h3>Loading customer</h3>
          <p>Please wait while the customer record is retrieved.</p>
        </div>
      ) : customer ? (
        <>
          <div className="customer-details-card mb-4">
            <div className="customer-details-heading">
              <span className="customer-details-avatar">
                {customer.name.trim().charAt(0).toUpperCase()}
              </span>
              <div className="min-w-0">
                <div className="page-eyebrow mb-1">Customer #{customer.customer_id}</div>
                <h2 className="customer-details-name mb-0">{customer.name}</h2>
              </div>
              <Link
                className="btn customer-primary-button ms-auto"
                to={`/customers/${customer.customer_id}/edit`}
              >
                <i className="bi bi-pencil me-2" aria-hidden="true" />
                Edit Customer
              </Link>
            </div>
            <div className="row g-0 customer-details-grid">
              {details.map(([label, value]) => (
                <div className="col-12 col-md-6" key={label}>
                  <div className="customer-detail-item">
                    <div className="customer-detail-label">{label}</div>
                    <div className="customer-detail-value">{value}</div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="customer-list-card">
            <div className="customer-list-toolbar">
              <div>
                <h2 className="customer-section-title mb-1">Associated bills</h2>
                <p className="customer-section-caption mb-0">
                  Bills filtered by this customer ID
                </p>
              </div>
            </div>
            {billError ? (
              <div className="customer-inline-error">{billError}</div>
            ) : billTotal === 0 ? (
              <div className="customer-associated-empty">
                No bills are associated with this customer.
              </div>
            ) : (
              <>
                <div className="table-responsive">
                  <table className="table customer-table align-middle mb-0">
                    <thead>
                      <tr>
                        <th scope="col">Bill number</th>
                        <th scope="col">Bill date</th>
                        <th className="text-end" scope="col">Amount</th>
                        <th className="text-end" scope="col">Pending</th>
                        <th scope="col">Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bills.map((bill) => (
                        <tr key={bill.bill_id}>
                          <td className="fw-semibold">#{bill.bill_no}</td>
                          <td>{formatBillDate(bill.date)}</td>
                          <td className="text-end text-nowrap">
                            {currencyFormatter.format(bill.amount)}
                          </td>
                          <td className="text-end text-nowrap">
                            {currencyFormatter.format(bill.amount_pending)}
                          </td>
                          <td>
                            <span className="customer-status-value">Status {bill.status}</span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {billTotal > bills.length && (
                  <div className="customer-associated-footer">
                    Showing {bills.length} of {billTotal.toLocaleString('en-IN')} associated bills.
                    Bill management is not implemented yet.
                  </div>
                )}
              </>
            )}
          </div>
        </>
      ) : null}
    </section>
  )
}

export default CustomerDetailsPage
