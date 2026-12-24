import { useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import {
  fetchCustomerFinancialSummary,
  fetchCustomerPayments,
  formatCustomerMoney,
} from '../services/customerLedgerService.js'
import { fetchCustomer, fetchCustomerBills, getCustomerErrorMessage } from '../services/customerService.js'
import { formatDisplayDate } from '../services/dateFormat.js'
import './CustomerPages.css'

const currencyFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
})

function isValidCustomerID(value) {
  const id = Number(value)
  return Number.isSafeInteger(id) && id > 0 && id <= 2_147_483_647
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
  const [financialSummary, setFinancialSummary] = useState(null)
  const [financialError, setFinancialError] = useState('')
  const [paymentRecords, setPaymentRecords] = useState([])
  const [paymentTotal, setPaymentTotal] = useState(0)
  const [paymentPage, setPaymentPage] = useState(1)
  const [paymentError, setPaymentError] = useState('')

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

  useEffect(() => {
    const controller = new AbortController()
    if (!isValidCustomerID(id)) return () => controller.abort()

    Promise.allSettled([
      fetchCustomerFinancialSummary(id, { signal: controller.signal }),
      fetchCustomerPayments(id, paymentPage, { signal: controller.signal }),
    ]).then(([summaryResult, paymentResult]) => {
      if (controller.signal.aborted) return
      if (summaryResult.status === 'fulfilled') {
        setFinancialSummary(summaryResult.value.summary)
        setFinancialError('')
      } else {
        setFinancialError('Customer financial totals could not be loaded right now.')
      }
      if (paymentResult.status === 'fulfilled') {
        setPaymentRecords(paymentResult.value.records)
        setPaymentTotal(paymentResult.value.total)
        setPaymentError('')
      } else {
        setPaymentError('Payment history could not be loaded right now.')
      }
    })

    return () => controller.abort()
  }, [id, paymentPage])

  const details = customer
    ? [
        ['Mobile number', customer.mobile],
        ['Email address', customer.email || '—'],
        ['GST number', customer.gst_no || '—'],
        ['Address', customer.address || '—'],
      ]
    : []
  const balanceCents = financialSummary
    ? BigInt(financialSummary.balance.replace('.', ''))
    : null

  if (!isValidCustomerID(id)) {
    return (
      <section className="customer-page">
        <div className="customer-state-panel customer-page-card" role="alert">
          <span className="customer-state-icon error">
            <i className="bi bi-exclamation-circle" aria-hidden="true" />
          </span>
          <h3>Invalid customer reference</h3>
          <p>The customer reference is not valid.</p>
        </div>
      </section>
    )
  }

  return (
    <section className="customer-page customer-details-page">
      <div className="customer-page-heading d-flex flex-wrap align-items-end justify-content-between gap-3 mb-4">
        <div className="customer-details-heading-copy">
          <h1 className="page-title mb-2">Customer Details</h1>
          <p className="customer-page-subtitle mb-0">
            View the customer information available in your billing system.
          </p>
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
          <h3>Customer could not be loaded</h3>
          <p>{errorMessage}</p>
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
                <div className="page-eyebrow mb-1">Customer record</div>
                <h2 className="customer-details-name mb-0">{customer.name}</h2>
              </div>
              <Link
                className="btn customer-primary-button ms-auto"
                to={`/customers/${customer.customer_id}/edit`}
              >
                <i className="bi bi-pencil me-2" aria-hidden="true" />
                Edit Customer
              </Link>
              <Link
                className="btn customer-payment-action"
                to={`/ledger/customers/${customer.customer_id}/payment`}
              >
                <i className="bi bi-plus-circle" aria-hidden="true" />
                <span>Payment</span>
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

          <section aria-labelledby="customer-financial-summary-title" className="mb-4">
            <div className="customer-finance-heading">
              <div>
                <h2 className="customer-section-title mb-1" id="customer-financial-summary-title">
                  Financial Summary
                </h2>
                <p className="customer-section-caption mb-0">
                  Billed amount, receipts, TDS, and current balance
                </p>
              </div>
            </div>
            {financialError ? (
              <div className="customer-inline-error customer-page-card">{financialError}</div>
            ) : (
              <div className="customer-financial-summary-grid">
                {[
                  ['Total Billed', financialSummary?.total_billed, 'file-earmark-text'],
                  ['Total Received', financialSummary?.total_received, 'wallet-fill'],
                  ['Total TDS', financialSummary?.total_tds, 'calculator-fill'],
                ].map(([label, amount, icon]) => (
                  <article className="customer-financial-summary-card" key={label}>
                    <span aria-hidden="true" className="customer-financial-summary-icon">
                      <i className={`bi bi-${icon}`} />
                    </span>
                    <div className="customer-financial-summary-copy">
                      <span>{label}</span>
                      <strong>{amount === undefined ? '—' : formatCustomerMoney(amount)}</strong>
                    </div>
                  </article>
                ))}
                <article className="customer-financial-summary-card balance">
                  <span aria-hidden="true" className="customer-financial-summary-icon">
                    <i className="bi bi-bank" />
                  </span>
                  <div className="customer-financial-summary-copy">
                    <span>
                      {financialSummary
                        ? balanceCents > 0n
                          ? 'Outstanding Balance'
                          : balanceCents < 0n
                            ? 'Advance Balance'
                            : 'Settled Balance'
                        : 'Outstanding / Advance'}
                    </span>
                    <strong>
                      {financialSummary ? formatCustomerMoney(financialSummary.balance) : '—'}
                    </strong>
                  </div>
                </article>
              </div>
            )}
          </section>

          <section aria-labelledby="customer-payment-history-title" className="customer-list-card mb-4">
            <div className="customer-list-toolbar">
              <div className="customer-details-section-title">
                <span aria-hidden="true" className="customer-details-section-icon">
                  <i className="bi bi-receipt" />
                </span>
                <div>
                  <h2 className="customer-section-title mb-1" id="customer-payment-history-title">
                    Payment History
                  </h2>
                  <p className="customer-section-caption mb-0">
                    Recorded customer receipts and TDS
                  </p>
                </div>
              </div>
            </div>
            {paymentError ? (
              <div className="customer-inline-error">{paymentError}</div>
            ) : paymentRecords.length === 0 ? (
              <div className="customer-associated-empty">No customer payments have been recorded.</div>
            ) : (
              <div className="table-responsive">
                <table className="table customer-table align-middle mb-0">
                  <thead>
                    <tr>
                      <th scope="col">Receipt No.</th>
                      <th scope="col">Payment Date</th>
                      <th scope="col">Method</th>
                      <th className="text-end" scope="col">Received</th>
                      <th className="text-end" scope="col">TDS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paymentRecords.map((payment) => (
                      <tr key={payment.receipt_number}>
                        <td className="fw-semibold">{payment.receipt_number}</td>
                        <td>{formatDisplayDate(payment.payment_date)}</td>
                        <td>{payment.payment_method || 'TDS only'}</td>
                        <td className="text-end text-nowrap">
                          {formatCustomerMoney(payment.amount_received)}
                        </td>
                        <td className="text-end text-nowrap">
                          {formatCustomerMoney(payment.tds_amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {paymentTotal > paymentRecords.length && (
              <div className="customer-pagination d-flex align-items-center justify-content-between gap-3">
                <span className="customer-pagination-label">
                  Showing {((paymentPage - 1) * 25) + 1}–{Math.min(paymentPage * 25, paymentTotal)} of {paymentTotal}
                </span>
                <div className="customer-pagination-controls">
                  <button
                    aria-label="Previous payment history page"
                    className="btn btn-outline-secondary btn-sm"
                    disabled={paymentPage === 1}
                    onClick={() => setPaymentPage((value) => value - 1)}
                    type="button"
                  >
                    <i className="bi bi-chevron-left" aria-hidden="true" />
                  </button>
                  <button
                    aria-label="Next payment history page"
                    className="btn btn-outline-secondary btn-sm"
                    disabled={paymentPage * 25 >= paymentTotal}
                    onClick={() => setPaymentPage((value) => value + 1)}
                    type="button"
                  >
                    <i className="bi bi-chevron-right" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </section>

          <div className="customer-list-card">
            <div className="customer-list-toolbar">
              <div className="customer-details-section-title">
                <span aria-hidden="true" className="customer-details-section-icon">
                  <i className="bi bi-file-earmark-text" />
                </span>
                <div>
                  <h2 className="customer-section-title mb-1">Associated bills</h2>
                  <p className="customer-section-caption mb-0">
                    Bills associated with this customer
                  </p>
                </div>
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
                      </tr>
                    </thead>
                    <tbody>
                      {bills.map((bill) => (
                        <tr key={bill.bill_id}>
                          <td className="fw-semibold">#{bill.bill_no}</td>
                          <td>{formatDisplayDate(bill.date)}</td>
                          <td className="text-end text-nowrap">
                            {currencyFormatter.format(bill.amount)}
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
