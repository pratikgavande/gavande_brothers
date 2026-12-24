import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import CustomerPaymentForm from '../components/CustomerPaymentForm.jsx'
import { fetchAllCustomers } from '../services/billService.js'
import { getCustomerErrorMessage } from '../services/customerService.js'
import './CustomerPages.css'

function CustomerLedgerPaymentPage({ id }) {
  const navigate = useNavigate()
  const invalidCustomerReference =
    Boolean(id) &&
    (!/^\d+$/.test(id) || Number(id) < 1 || Number(id) > 2_147_483_647)
  const [customers, setCustomers] = useState([])
  const [selectedCustomer, setSelectedCustomer] = useState(null)
  const [isLoading, setIsLoading] = useState(!invalidCustomerReference)
  const [error, setError] = useState(
    invalidCustomerReference ? 'Customer reference is not valid.' : '',
  )
  const [canRetry, setCanRetry] = useState(!invalidCustomerReference)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    if (invalidCustomerReference) return undefined
    const controller = new AbortController()

    fetchAllCustomers(controller.signal)
      .then((records) => {
        if (controller.signal.aborted) return
        const sortedCustomers = records.slice().sort((left, right) =>
          left.name.localeCompare(right.name, undefined, { sensitivity: 'base' }),
        )
        setCustomers(sortedCustomers)
        if (id) {
          const initialCustomer = sortedCustomers.find(
            (customer) => String(customer.customer_id) === id,
          )
          if (!initialCustomer) {
            setError('The selected customer could not be found.')
            setCanRetry(false)
            return
          }
          setSelectedCustomer(initialCustomer)
        }
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) {
          setError(getCustomerErrorMessage(requestError))
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false)
      })

    return () => controller.abort()
  }, [id, invalidCustomerReference, reloadKey])

  function retryLoading() {
    setIsLoading(true)
    setError('')
    setCanRetry(true)
    setReloadKey((key) => key + 1)
  }

  return (
    <section className="customer-page customer-form-page customer-ledger-payment-page">
      <div className="customer-form-page-heading customer-ledger-payment-heading">
        <div className="customer-form-heading-copy customer-payment-heading-copy">
          <span aria-hidden="true" className="customer-payment-heading-icon">
            <i className="bi bi-credit-card-2-front-fill" />
          </span>
          <div>
            <h1 className="page-title mb-2">Record Payment</h1>
            <p className="customer-page-subtitle mb-0">
              Record a payment receipt or TDS deduction for a customer.
            </p>
          </div>
        </div>
        <div aria-hidden="true" className="customer-payment-illustration">
          <i className="bi bi-credit-card-2-back-fill customer-payment-illustration-card" />
          <span className="customer-payment-illustration-currency">₹</span>
        </div>
      </div>
      {error ? (
        <div className="customer-state-panel customer-page-card" role="alert">
          <span className="customer-state-icon error">
            <i className="bi bi-exclamation-circle" aria-hidden="true" />
          </span>
          <h3>{customers.length ? 'Customer could not be loaded' : 'Customers could not be loaded'}</h3>
          <p>{error}</p>
          {canRetry && (
            <button className="btn customer-primary-button" onClick={retryLoading} type="button">
              Try again
            </button>
          )}
        </div>
      ) : isLoading ? (
        <div className="customer-state-panel customer-page-card" role="status">
          <span className="spinner-border text-secondary mb-3" aria-hidden="true" />
          <h3>Loading customers</h3>
        </div>
      ) : customers.length === 0 ? (
        <div className="customer-state-panel customer-page-card" role="status">
          <span className="customer-state-icon">
            <i className="bi bi-people" aria-hidden="true" />
          </span>
          <h3>No customers available</h3>
          <p>Add a customer before recording a payment.</p>
          <Link className="btn customer-primary-button" to="/customers/new">
            Add Customer
          </Link>
        </div>
      ) : (
        <CustomerPaymentForm
          customer={selectedCustomer}
          customers={customers}
          onCancel={() => navigate('/ledger')}
          onCustomerChange={setSelectedCustomer}
          onSaved={(receipt, savedCustomer) => navigate(
            `/ledger/customers/${savedCustomer.customer_id}`,
            {
              replace: true,
              state: { notice: `Payment recorded successfully (${receipt.receipt_number}).` },
            },
          )}
          presentation="page"
        />
      )}
    </section>
  )
}

export default CustomerLedgerPaymentPage
