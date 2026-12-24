
import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import {
  getBillItemErrorMessage,
  fetchBillItem,
} from '../services/billItemService.js'
import { formatDisplayDate } from '../services/dateFormat.js'
import './Bills.css'
import './BillItems.css'

const currencyFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
})

function BillItemDetailsPage() {
  const { id } = useParams()
  const location = useLocation()

  const [item, setItem] = useState(null)
  const [errorMessage, setErrorMessage] = useState('')
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    const controller = new AbortController()

    fetchBillItem(id, { signal: controller.signal })
      .then((record) => {
        if (!controller.signal.aborted) setItem(record)
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setErrorMessage(getBillItemErrorMessage(error))
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false)
      })

    return () => controller.abort()
  }, [id])

  const details = item
    ? [
        {
          label: 'Item name',
          value: item.name || '—',
          icon: 'card-list',
          className: 'item-name',
        },
        {
          label: 'Rate',
          value: item.rate == null ? '—' : currencyFormatter.format(item.rate),
          icon: 'currency-rupee',
        },
        {
          label: 'Unit',
          value: item.unit == null ? '—' : Number(item.unit).toFixed(3),
          icon: 'box',
        },
        {
          label: 'Amount',
          value: item.amount == null ? '—' : currencyFormatter.format(item.amount),
          icon: 'database',
          className: 'amount',
        },
        {
          label: 'Date',
          value: formatDisplayDate(item.date),
          icon: 'calendar3',
        },
      ]
    : []

  return (
    <section className="bill-page bill-item-details-page">

      {/* Page heading */}
      <div className="bill-item-details-heading">

        <div className="bill-item-details-heading-copy">
          <span className="bill-item-details-title-icon">
            <i className="bi bi-list-ul" aria-hidden="true" />
          </span>

          <div className="bill-item-details-title-divider" />

          <div>
            <div className="page-eyebrow">BILLING WORKSPACE</div>
            <h1 className="page-title">Bill Item Details</h1>
            <p className="bill-page-subtitle">
              View the item record returned by the bill items API.
            </p>
          </div>
        </div>

        {item && (
          <div className="bill-item-details-heading-actions">
            <div className="bill-item-details-hero-art" aria-hidden="true">
              <div className="bill-item-details-hero-sheet">
                <span />
                <span />
                <span />
              </div>
              <span className="bill-item-details-hero-currency">₹</span>
            </div>

            <Link
              className="btn customer-primary-button bill-item-details-edit"
              to={`/bill-items/${item.item_id}/edit`}
            >
              <i className="bi bi-pencil me-2" aria-hidden="true" />
              Edit Item
            </Link>
          </div>
        )}
      </div>

      {location.state?.notice && (
        <div className="alert alert-success" role="status">
          {location.state.notice}
        </div>
      )}

      {errorMessage ? (
        <div className="customer-state-panel customer-page-card" role="alert">
          <span className="customer-state-icon error">
            <i className="bi bi-exclamation-circle" aria-hidden="true" />
          </span>
          <h3>Bill item could not be loaded</h3>
          <p>{errorMessage}</p>
        </div>
      ) : isLoading ? (
        <div className="customer-state-panel customer-page-card" role="status">
          <span className="spinner-border text-secondary mb-3" aria-hidden="true" />
          <h3>Loading bill item</h3>
          <p>Retrieving the selected item record.</p>
        </div>
      ) : (
        <article className="bill-item-details-card">

          {/* Card heading */}
          <div className="bill-item-details-card-heading">
            <div className="bill-item-details-card-heading-label">
              <i className="bi bi-card-list" aria-hidden="true" />
              <h2>Bill Item Information</h2>
            </div>
            <div className="bill-item-details-heading-line" />
          </div>

          {/* Details */}
          <div className="bill-item-details-grid">
            {details.map((detail) => (
              <div
                className={`bill-item-detail ${detail.className || ''}`}
                key={detail.label}
              >
                <span className="bill-item-detail-icon">
                  <i className={`bi bi-${detail.icon}`} aria-hidden="true" />
                </span>

                <div className="bill-item-detail-copy">
                  <span className="bill-item-detail-label">
                    {detail.label}
                  </span>
                  <strong className="bill-item-detail-value">
                    {detail.value}
                  </strong>
                </div>
              </div>
            ))}
          </div>

        </article>
      )}
    </section>
  )
}

export default BillItemDetailsPage
