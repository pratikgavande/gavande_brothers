import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import BillActions from '../components/BillActions.jsx'
import {
  fetchBill,
  formatBillNumber,
  getBillErrorMessage,
} from '../services/billService.js'
import { fetchBillItems } from '../services/billItemService.js'
import { fetchCustomer } from '../services/customerService.js'
import { formatDisplayDate } from '../services/dateFormat.js'
import './Bills.css'

const currencyFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
})
function formatCurrency(value) {
  return currencyFormatter.format(value)
}

function BillDetailsPage() {
  const { id } = useParams()
  const location = useLocation()
  const [bill, setBill] = useState(null)
  const [customer, setCustomer] = useState(null)
  const [items, setItems] = useState([])
  const [errorMessage, setErrorMessage] = useState('')
  const [customerError, setCustomerError] = useState('')
  const [itemsError, setItemsError] = useState('')
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller

    fetchBill(id, { signal })
      .then(async (billRecord) => {
        if (signal.aborted) return
        setBill(billRecord)
        const [customerResult, itemsResult] = await Promise.allSettled([
          fetchCustomer(billRecord.customer_id, { signal }),
          fetchBillItems(billRecord.bill_id, { signal }),
        ])
        if (signal.aborted) return
        if (customerResult.status === 'fulfilled') {
          setCustomer(customerResult.value)
        } else {
          setCustomerError(getBillErrorMessage(customerResult.reason))
        }
        if (itemsResult.status === 'fulfilled') {
          setItems(itemsResult.value)
        } else {
          setItemsError(getBillErrorMessage(itemsResult.reason))
        }
      })
      .catch((error) => {
        if (!signal.aborted) {
          setBill(null)
          setErrorMessage(getBillErrorMessage(error))
        }
      })
      .finally(() => {
        if (!signal.aborted) setIsLoading(false)
      })

    return () => controller.abort()
  }, [id])

  const billDetails = bill
    ? [
        { label: 'Bill number', value: formatBillNumber(bill.bill_no), icon: 'calendar3' },
        { label: 'Bill date', value: formatDisplayDate(bill.date), icon: 'calendar-event' },
        { label: 'Engineer name', value: bill.engineers_name || '—', icon: 'person' },
        { label: 'Site name', value: bill.site_name || '—', icon: 'geo-alt-fill' },
        { label: 'Location', value: bill.location || '—', icon: 'geo-alt' },
        { label: 'GST amount', value: formatCurrency(bill.gst_amount), icon: 'currency-rupee' },
      ]
    : []

  return (
    <section className="bill-page bill-details-page">
      <div className="bill-details-page-heading">
        <div className="bill-details-heading-copy">
          <span aria-hidden="true" className="bill-details-page-heading-icon">
            <i className="bi bi-file-earmark-text-fill" />
          </span>
          <div>
            <h1 className="page-title mb-2">Bill Details</h1>
            <p className="bill-page-subtitle mb-0">
              View the stored bill, customer and item information.
            </p>
          </div>
        </div>
        <div aria-hidden="true" className="bill-details-hero-art">
          <i className="bi bi-file-earmark-text" />
        </div>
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
          <h3>Bill could not be loaded</h3>
          <p>{errorMessage}</p>
        </div>
      ) : isLoading ? (
        <div className="customer-state-panel customer-page-card" role="status">
          <span className="spinner-border text-secondary mb-3" aria-hidden="true" />
          <h3>Loading bill</h3>
          <p>Retrieving the bill and its related records.</p>
        </div>
      ) : bill ? (
        <>
          <article className="bill-details-card bill-details-overview-card mb-3">
            <div className="bill-details-header">
              <span className="bill-details-icon">
                <i className="bi bi-receipt-cutoff" aria-hidden="true" />
              </span>
              <div className="bill-details-customer min-w-0">
                <div className="bill-details-bill-number">
                  BILL #{formatBillNumber(bill.bill_no)}
                </div>
                <h2 className="bill-details-title mb-0">
                  {customer?.name || 'Customer details unavailable'}
                </h2>
              </div>
              <div className="bill-details-header-actions">
                <div className="bill-details-actions">
                  <BillActions bill={bill} compact showPDFLabel />
                </div>
                <Link
                  className="btn customer-primary-button"
                  to={`/bills/${bill.bill_id}/edit`}
                >
                  <i className="bi bi-pencil me-2" aria-hidden="true" />
                  Edit Bill
                </Link>
              </div>
            </div>

            <section className="bill-detail-section">
              <h3 className="bill-detail-section-title">
                <i className="bi bi-people-fill" aria-hidden="true" />
                Customer Information
              </h3>
              {customerError ? (
                <div className="bill-inline-error" role="alert">
                  Customer details unavailable: {customerError}
                </div>
              ) : customer ? (
                <div className="row g-2 bill-detail-info-grid">
                  {[
                    { label: 'Mobile number', value: customer.mobile || '—', icon: 'telephone-fill' },
                    { label: 'Email address', value: customer.email || '—', icon: 'envelope' },
                    { label: 'GST number', value: customer.gst_no || '—', icon: 'person-vcard' },
                    { label: 'Address', value: customer.address || '—', icon: 'geo-alt-fill', fullWidth: true },
                  ].map(({ label, value, icon, fullWidth }) => (
                    <div className={fullWidth ? 'col-12' : 'col-12 col-md-4'} key={label}>
                      <div className="bill-detail-info-tile">
                        <i className={`bi bi-${icon}`} aria-hidden="true" />
                        <div>
                          <span className="bill-detail-info-label">{label}</span>
                          <span className="bill-detail-info-value">{value}</span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="bill-page-subtitle">Customer information is unavailable.</p>
              )}
            </section>

            <section className="bill-detail-section">
              <h3 className="bill-detail-section-title">
                <i className="bi bi-file-earmark-text-fill" aria-hidden="true" />
                Bill Information
              </h3>
              <div className="row g-2 bill-detail-info-grid">
                {billDetails.map(({ label, value, icon }) => (
                  <div className="col-12 col-md-4" key={label}>
                    <div className="bill-detail-info-tile">
                      <i className={`bi bi-${icon}`} aria-hidden="true" />
                      <div>
                        <span className="bill-detail-info-label">{label}</span>
                        <span className="bill-detail-info-value">{value}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </article>

          <section className="bill-details-summary-card mb-3">
            <h2 className="bill-detail-section-title">
              <i className="bi bi-card-list" aria-hidden="true" />
              Bill Summary
            </h2>
            <div className="bill-summary-values">
              <div className="bill-summary-value-cell">
                <span>Item Count (Stored)</span>
                <strong>{bill.item_count}</strong>
              </div>
              <div className="bill-summary-value-cell amount">
                <span>Bill Amount</span>
                <strong>{formatCurrency(bill.amount)}</strong>
              </div>
            </div>
            <p className="bill-detail-note mb-0">
              <i className="bi bi-info-circle-fill" aria-hidden="true" />
              Amount and GST values are shown as stored; this page does not calculate or reconcile them.
            </p>
          </section>

          <section className="bill-list-card bill-details-items-card">
            <div className="bill-list-toolbar">
              <div className="bill-details-items-title">
                <i className="bi bi-box-seam-fill" aria-hidden="true" />
                <h2 className="bill-section-title mb-0">Bill Items</h2>
              </div>
              <div className="d-flex flex-wrap align-items-center gap-2">
                <span className="bill-item-count">
                  {items.length.toLocaleString('en-IN')} item{items.length === 1 ? '' : 's'}
                </span>
                <Link
                  className="btn btn-sm bill-details-manage-items"
                  to={`/bills/${bill.bill_id}/items`}
                >
                  Manage Items
                </Link>
              </div>
            </div>
            {itemsError ? (
              <div className="bill-inline-error m-3" role="alert">
                Bill items could not be loaded: {itemsError}
              </div>
            ) : items.length === 0 ? (
              <div className="customer-state-panel">
                <span className="customer-state-icon">
                  <i className="bi bi-list-check" aria-hidden="true" />
                </span>
                <h3>No item records</h3>
                <p>The bill-items API returned an empty list.</p>
              </div>
            ) : (
              <div className="table-responsive">
                <table className="table bill-table bill-items-table align-middle mb-0">
                  <thead>
                    <tr>
                      <th scope="col">Item</th>
                      <th className="text-end" scope="col">Rate</th>
                      <th className="text-end" scope="col">Unit</th>
                      <th className="text-end" scope="col">Amount</th>
                      <th scope="col">Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item) => (
                      <tr key={item.item_id}>
                        <td>{item.name || '—'}</td>
                        <td className="text-end">{item.rate == null ? '—' : item.rate.toLocaleString('en-IN')}</td>
                        <td className="text-end">{item.unit == null ? '—' : Number(item.unit).toFixed(3)}</td>
                        <td className="text-end">{formatCurrency(item.amount)}</td>
                        <td>{formatDisplayDate(item.date)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      ) : null}
    </section>
  )
}

export default BillDetailsPage
