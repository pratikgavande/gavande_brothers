import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import { fetchBill, formatBillNumber, getBillErrorMessage } from '../services/billService.js'
import { fetchBillItems, getBillItemErrorMessage } from '../services/billItemService.js'
import { formatDisplayDate } from '../services/dateFormat.js'
import './Bills.css'
import './BillItems.css'

const PAGE_SIZE = 10

function BillItemsPage() {
  const { billId } = useParams()
  const location = useLocation()
  const [bill, setBill] = useState(null)
  const [items, setItems] = useState([])
  const [page, setPage] = useState(1)
  const [errorMessage, setErrorMessage] = useState('')
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    const controller = new AbortController()

    Promise.all([fetchBill(billId, { signal: controller.signal }), fetchBillItems(billId, { signal: controller.signal })])
      .then(([billRecord, billItems]) => {
        if (controller.signal.aborted) return
        setBill(billRecord)
        setItems(billItems)
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setErrorMessage(
            error.response
              ? getBillItemErrorMessage(error)
              : getBillErrorMessage(error),
          )
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false)
      })

    return () => controller.abort()
  }, [billId])

  const pageCount = Math.max(1, Math.ceil(items.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const firstItem = items.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1
  const lastItem = Math.min(currentPage * PAGE_SIZE, items.length)
  const pageItems = items.slice(firstItem - 1, lastItem)

  return (
    <section className="bill-page">
      <div className="bill-items-single-toolbar">
        <div>
          <strong>Items for bill #{bill ? formatBillNumber(bill.bill_no) : '—'}</strong>
          <span>{items.length.toLocaleString('en-IN')} item{items.length === 1 ? '' : 's'}</span>
        </div>
        <div className="d-flex flex-wrap gap-2">
          <Link className="btn customer-primary-button" to={`/bills/${billId}/edit?addItem=1`}>
            <i className="bi bi-plus-lg me-2" aria-hidden="true" />
            Add Item
          </Link>
        </div>
      </div>

      {location.state?.notice && (
        <div className="alert alert-success" role="status">{location.state.notice}</div>
      )}
      {errorMessage ? (
        <div className="customer-state-panel customer-page-card" role="alert">
          <span className="customer-state-icon error">
            <i className="bi bi-exclamation-circle" aria-hidden="true" />
          </span>
          <h3>Bill items could not be loaded</h3>
          <p>{errorMessage}</p>
        </div>
      ) : isLoading ? (
        <div className="customer-state-panel customer-page-card" role="status">
          <span className="spinner-border text-secondary mb-3" aria-hidden="true" />
          <h3>Loading bill items</h3>
          <p>Retrieving the bill and its associated item records.</p>
        </div>
      ) : (
        <section className="bill-list-card">
          {items.length === 0 ? (
            <div className="customer-state-panel">
              <span className="customer-state-icon">
                <i className="bi bi-list-check" aria-hidden="true" />
              </span>
              <h3>No bill items</h3>
              <p>This bill does not currently have any item records.</p>
              <Link className="btn customer-primary-button" to={`/bills/${billId}/edit?addItem=1`}>
                Add bill items
              </Link>
            </div>
          ) : (
            <div className="table-responsive">
              <table className="table bill-table bill-items-table align-middle mb-0">
                <thead>
                  <tr>
                    <th scope="col">Bill Number</th>
                    <th scope="col">Item</th>
                    <th scope="col">Rate</th>
                    <th scope="col">Unit</th>
                    <th scope="col">Amount</th>
                    <th scope="col">Date</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((item) => (
                    <tr key={item.item_id}>
                      <td><Link className="bill-number-link" to={`/bills/${billId}`}>#{formatBillNumber(bill.bill_no)}</Link></td>
                      <td>{item.name || '—'}</td>
                      <td>{item.rate == null ? '—' : item.rate.toLocaleString('en-IN')}</td>
                      <td>{item.unit == null ? '—' : Number(item.unit).toFixed(3)}</td>
                      <td>{item.amount.toLocaleString('en-IN')}</td>
                      <td>{formatDisplayDate(item.date)}</td>
                      <td>
                        <div className="bill-items-row-actions">
                          <Link className="btn overview-row-action" to={`/bill-items/${item.item_id}`}>
                            <i className="bi bi-eye-fill" aria-hidden="true" />
                            View
                          </Link>
                          <Link className="btn overview-row-action" to={`/bill-items/${item.item_id}/edit`}>
                            <i className="bi bi-pencil-fill" aria-hidden="true" />
                            Edit
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {items.length > 0 && (
            <div className="bill-pagination d-flex flex-wrap align-items-center justify-content-between gap-2">
              <span>
                Showing {firstItem} to {lastItem} of {items.length.toLocaleString('en-IN')} items
              </span>
              <div className="d-flex align-items-center gap-2">
                <button
                  aria-label="Previous bill items page"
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
                  aria-label="Next bill items page"
                  className="btn btn-sm bill-page-pagination-button"
                  disabled={currentPage === pageCount}
                  onClick={() => setPage(currentPage + 1)}
                  type="button"
                >
                  <i className="bi bi-chevron-right" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </section>
      )}
    </section>
  )
}

export default BillItemsPage
