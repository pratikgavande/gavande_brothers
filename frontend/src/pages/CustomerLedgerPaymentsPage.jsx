import { useEffect, useState } from 'react'
import { useLocation, useNavigate, useParams } from 'react-router-dom'
import CustomerPaymentForm from '../components/CustomerPaymentForm.jsx'
import {
  fetchCustomerPayments,
  formatCustomerMoney,
} from '../services/customerLedgerService.js'
import { fetchCustomer, getCustomerErrorMessage } from '../services/customerService.js'
import { formatDisplayDate } from '../services/dateFormat.js'
import './CustomerPages.css'

function CustomerLedgerPaymentsPage() {
  const { id } = useParams()
  const location = useLocation()
  const navigate = useNavigate()
  const query = new URLSearchParams(location.search)
  const paymentId = query.get('payment_id') || undefined
  const shouldEditPayment = query.get('edit') === '1'
  const [customer, setCustomer] = useState(null)
  const [payments, setPayments] = useState([])
  const [paymentPage, setPaymentPage] = useState(1)
  const [paymentTotal, setPaymentTotal] = useState(0)
  const [loadVersion, setLoadVersion] = useState(0)
  const [editingPayment, setEditingPayment] = useState(null)
  const [loadedRequestKey, setLoadedRequestKey] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const requestKey = `${id}:${paymentPage}:${loadVersion}`
  const isLoading = loadedRequestKey !== requestKey

  useEffect(() => {
    const controller = new AbortController()
    Promise.all([
      fetchCustomer(id, { signal: controller.signal }),
      fetchCustomerPayments(id, paymentPage, { signal: controller.signal, paymentId }),
    ])
      .then(([customerResult, paymentResult]) => {
        if (controller.signal.aborted) return
        setCustomer(customerResult)
        setPayments(paymentResult.records)
        setPaymentTotal(paymentResult.total)
        if (shouldEditPayment && paymentResult.records.length === 1) {
          setEditingPayment(paymentResult.records[0])
        }
        setError('')
        setLoadedRequestKey(requestKey)
      })
      .catch((requestError) => {
        if (controller.signal.aborted) return
        setError(getCustomerErrorMessage(requestError))
        setLoadedRequestKey(requestKey)
      })
    return () => controller.abort()
  }, [id, paymentPage, loadVersion, requestKey, paymentId, shouldEditPayment])

  function handlePaymentSaved(receipt) {
    setEditingPayment(null)
    setNotice(`Payment updated successfully (${receipt.receipt_number}).`)
    if (paymentId) {
      navigate(`/ledger/customers/${id}/payments?payment_id=${encodeURIComponent(paymentId)}`, { replace: true })
    }
    setLoadVersion((value) => value + 1)
  }

  return (
    <section className="customer-page customer-ledger-page customer-ledger-payments-page">
      <div className="customer-form-page-heading customer-ledger-payment-heading">
        <div className="customer-form-heading-copy customer-payment-heading-copy">
          <span aria-hidden="true" className="customer-payment-heading-icon">
            <i className="bi bi-credit-card-2-front-fill" />
          </span>
          <div>
            <h1 className="page-title mb-2">{paymentId ? 'Customer Payment Details' : 'Edit Customer Payments'}</h1>
            <p className="customer-page-subtitle mb-0">
              {paymentId
                ? 'View the selected customer payment and use Edit to update it.'
                : customer
                ? `Update payment receipts and TDS entries for ${customer.name}.`
                : 'Update existing payment receipts and TDS entries.'}
            </p>
          </div>
        </div>
        <div aria-hidden="true" className="customer-payment-illustration">
          <i className="bi bi-credit-card-2-back-fill customer-payment-illustration-card" />
          <span className="customer-payment-illustration-currency">₹</span>
        </div>
      </div>

      {notice && <div className="alert alert-success" role="status">{notice}</div>}
      {isLoading ? (
        <div className="customer-state-panel customer-page-card" role="status">
          <span className="spinner-border text-secondary mb-3" aria-hidden="true" />
          <h3>Loading payment records</h3>
        </div>
      ) : error ? (
        <div className="customer-state-panel customer-page-card" role="alert">
          <span className="customer-state-icon error">
            <i className="bi bi-exclamation-circle" aria-hidden="true" />
          </span>
          <h3>Payment records could not be loaded</h3>
          <p>{error}</p>
        </div>
      ) : (
        <section className="customer-list-card customer-ledger-payments-card">
          <div className="customer-list-toolbar">
            <div>
              <h2 className="customer-section-title mb-1">{paymentId ? 'Selected payment record' : 'Payment and TDS records'}</h2>
              <p className="customer-section-caption mb-0">
                Changes update the customer ledger and outstanding balance.
              </p>
            </div>
          </div>
          {payments.length === 0 ? (
            <div className="customer-associated-empty">
              No payment or TDS records are available for this customer.
            </div>
          ) : (
            <div className="table-responsive">
              <table className="table customer-table customer-ledger-payments-table align-middle mb-0">
                <thead>
                  <tr>
                    <th scope="col">Receipt</th>
                    <th scope="col">Date</th>
                    <th scope="col">Method</th>
                    <th className="text-end" scope="col">Amount Received</th>
                    <th className="text-end" scope="col">TDS</th>
                    <th scope="col">Remarks</th>
                    <th scope="col">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((payment) => (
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
                      <td>{payment.remarks || '—'}</td>
                      <td>
                        <button
                          aria-label={`Edit payment ${payment.receipt_number}`}
                          className="btn customer-secondary-button customer-ledger-payment-edit-button btn-sm"
                          onClick={() => setEditingPayment(payment)}
                          type="button"
                        >
                          <i className="bi bi-pencil me-1" aria-hidden="true" />
                          Edit
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {paymentTotal > 25 && (
            <div className="customer-pagination d-flex align-items-center justify-content-between gap-3">
              <span className="customer-pagination-label">
                Showing {((paymentPage - 1) * 25) + 1}–{Math.min(paymentPage * 25, paymentTotal)} of {paymentTotal}
              </span>
              <div className="customer-pagination-controls">
                <button
                  aria-label="Previous payment records page"
                  className="btn btn-outline-secondary btn-sm"
                  disabled={paymentPage === 1}
                  onClick={() => setPaymentPage((value) => value - 1)}
                  type="button"
                >
                  <i className="bi bi-chevron-left" aria-hidden="true" />
                </button>
                <button
                  aria-label="Next payment records page"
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
      )}

      {editingPayment && customer && (
        <CustomerPaymentForm
          customer={customer}
          onCancel={() => setEditingPayment(null)}
          onSaved={handlePaymentSaved}
          payment={editingPayment}
        />
      )}
    </section>
  )
}

export default CustomerLedgerPaymentsPage
