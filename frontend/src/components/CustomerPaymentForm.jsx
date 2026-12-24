import { useEffect, useMemo, useRef, useState } from 'react'
import {
  CUSTOMER_PAYMENT_METHODS,
  recordCustomerPayment,
  updateCustomerPayment,
} from '../services/customerLedgerService.js'
import { getCustomerErrorMessage } from '../services/customerService.js'
import { idempotencyKeyFor } from '../services/idempotency.js'
import { todayDateInputValue } from '../services/accountingFormat.js'

const MAX_PAYMENT_CENTS = 999_999_999_999n

function parseAmount(value) {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return null
  const [whole, fraction = ''] = value.split('.')
  if (whole.length > 10) return null
  const cents = BigInt(whole) * 100n + BigInt((fraction + '00').slice(0, 2))
  return cents <= MAX_PAYMENT_CENTS ? cents : null
}

function formatAmount(cents) {
  return `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`
}

function CustomerPaymentForm({
  customer,
  customers = [],
  onCancel,
  onCustomerChange,
  onSaved,
  payment,
  presentation = 'modal',
}) {
  const isPagePresentation = presentation === 'page'
  const [amountReceived, setAmountReceived] = useState(payment?.amount_received ?? '')
  const [tdsAmount, setTdsAmount] = useState(payment?.tds_amount ?? '0')
  const [paymentDate, setPaymentDate] = useState(
    payment?.payment_date?.slice(0, 10) ?? todayDateInputValue(),
  )
  const [paymentMethod, setPaymentMethod] = useState(payment?.payment_method ?? '')
  const [remarks, setRemarks] = useState(payment?.remarks ?? '')
  const [error, setError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [customerSearch, setCustomerSearch] = useState('')
  const [customerDropdownOpen, setCustomerDropdownOpen] = useState(false)
  const [activeCustomerIndex, setActiveCustomerIndex] = useState(0)
  const idempotencyRef = useRef(null)
  const customerPickerRef = useRef(null)
  const customerSearchInputRef = useRef(null)
  const parsedReceived = parseAmount(amountReceived || '0')
  const requiresMethod = parsedReceived !== null && parsedReceived > 0n

  const visibleCustomers = useMemo(() => {
    const term = customerSearch.trim().toLocaleLowerCase('en-IN')
    if (!term) return customers
    return customers.filter((record) =>
      [record.name, record.mobile].some((value) =>
        String(value).toLocaleLowerCase('en-IN').includes(term),
      ),
    )
  }, [customerSearch, customers])

  useEffect(() => {
    if (!customerDropdownOpen) return undefined

    function handlePointerDown(event) {
      if (!customerPickerRef.current?.contains(event.target)) {
        setCustomerDropdownOpen(false)
        setCustomerSearch('')
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [customerDropdownOpen])

  function openCustomerDropdown() {
    if (customer) setCustomerSearch('')
    setCustomerDropdownOpen(true)
    setActiveCustomerIndex(0)
  }

  function handleCustomerSearchChange(value) {
    setCustomerSearch(value)
    setCustomerDropdownOpen(true)
    setActiveCustomerIndex(0)
    if (customer) onCustomerChange?.(null)
    setError('')
  }

  function selectCustomer(record) {
    onCustomerChange?.(record)
    setCustomerSearch(record.name)
    setCustomerDropdownOpen(false)
    setError('')
  }

  function clearSelectedCustomer() {
    onCustomerChange?.(null)
    setCustomerSearch('')
    setCustomerDropdownOpen(true)
    setActiveCustomerIndex(0)
    setError('')
    customerSearchInputRef.current?.focus()
  }

  function handleCustomerSearchKeyDown(event) {
    if (event.key === 'Escape') {
      setCustomerDropdownOpen(false)
      setCustomerSearch('')
      return
    }

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!customerDropdownOpen) {
        setCustomerDropdownOpen(true)
        if (customer) setCustomerSearch('')
      }
      if (visibleCustomers.length === 0) return
      setActiveCustomerIndex((current) => (
        event.key === 'ArrowDown'
          ? Math.min(current + 1, visibleCustomers.length - 1)
          : Math.max(current - 1, 0)
      ))
      return
    }

    if (event.key === 'Enter' && customerDropdownOpen && visibleCustomers[activeCustomerIndex]) {
      event.preventDefault()
      selectCustomer(visibleCustomers[activeCustomerIndex])
    }
  }

  function withFieldIcon(icon, control) {
    if (!isPagePresentation) return control
    return (
      <div className="customer-payment-input-wrap">
        <span aria-hidden="true" className="customer-payment-input-icon">
          {icon === 'currency' ? '₹' : <i className={`bi bi-${icon}`} />}
        </span>
        {control}
      </div>
    )
  }

  const remarksControl = (
    <textarea
      className="form-control customer-form-control"
      id="payment-remarks"
      maxLength={65535}
      onChange={(event) => setRemarks(event.target.value)}
      placeholder="Add payment remarks (optional)"
      rows={2}
      value={remarks}
    />
  )

  async function handleSubmit(event) {
    event.preventDefault()
    setError('')
    if (!customer) {
      setError('Select a customer from the search results.')
      customerSearchInputRef.current?.focus()
      return
    }
    const received = parseAmount(amountReceived || '0')
    const tds = parseAmount(tdsAmount || '0')
    const today = todayDateInputValue()
    if (received === null || tds === null) {
      setError('Enter nonnegative amounts with no more than two decimal places.')
      return
    }
    if (!(received > 0n || tds > 0n)) {
      setError('Enter an amount received or TDS greater than zero. TDS can be 0 when an amount is received.')
      return
    }
    if (!paymentDate || paymentDate > today) {
      setError('Enter a payment date that is not in the future.')
      return
    }
    if (received > 0n && !CUSTOMER_PAYMENT_METHODS.includes(paymentMethod)) {
      setError('Select a payment method for the amount received.')
      return
    }
    if (new TextEncoder().encode(remarks.trim()).length > 65535) {
      setError('Remarks must be no longer than 65,535 UTF-8 bytes.')
      return
    }

    const payload = {
      amount_received: formatAmount(received),
      tds_amount: formatAmount(tds),
      payment_date: paymentDate,
      payment_method: paymentMethod,
      remarks: remarks.trim(),
    }
    setIsSubmitting(true)
    try {
      const receipt = payment
        ? await updateCustomerPayment(customer.customer_id, payment.receipt_number, payload)
        : await recordCustomerPayment(
          customer.customer_id,
          payload,
          idempotencyKeyFor(idempotencyRef, { customer_id: customer.customer_id, ...payload }),
        )
      onSaved(receipt, customer)
    } catch (requestError) {
      setError(
        requestError.response
          ? getCustomerErrorMessage(requestError)
          : requestError.message || getCustomerErrorMessage(requestError),
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <div className={isPagePresentation ? 'customer-ledger-payment-frame' : 'customer-payment-backdrop'}>
      <section
        aria-labelledby="customer-payment-title"
        aria-modal={isPagePresentation ? undefined : 'true'}
        className={isPagePresentation ? 'customer-ledger-payment-card' : 'customer-payment-modal'}
        role={isPagePresentation ? undefined : 'dialog'}
      >
        <div className="customer-payment-modal-header">
          <div>
            <h2 className="customer-section-title mb-1" id="customer-payment-title">
              {isPagePresentation && <i className="bi bi-credit-card-2-front" aria-hidden="true" />}
              {payment ? 'Edit Customer Payment' : 'Record Customer Payment'}
            </h2>
            <p className="customer-section-caption mb-0">
              {payment
                ? 'Update the existing payment receipt or TDS deduction.'
                : 'Record a payment receipt or TDS deduction.'}
            </p>
          </div>
          {!isPagePresentation && (
            <button
              aria-label="Close payment form"
              className="btn-close"
              disabled={isSubmitting}
              onClick={onCancel}
              type="button"
            />
          )}
        </div>
        <form className="customer-payment-form" onSubmit={handleSubmit}>
          {error && <div className="alert alert-danger" role="alert">{error}</div>}
          <div className="row g-3">
            <div className="col-12">
              <label className="form-label" htmlFor="payment-customer-name">
                {isPagePresentation && <i className="bi bi-person-vcard me-1" aria-hidden="true" />}
                Customer
              </label>
              {isPagePresentation ? (
                <div className="customer-payment-customer-picker" ref={customerPickerRef}>
                  <div className="customer-payment-customer-picker-control">
                    <i className="bi bi-search customer-payment-customer-picker-icon" aria-hidden="true" />
                    <input
                      ref={customerSearchInputRef}
                      aria-activedescendant={
                        customerDropdownOpen && visibleCustomers[activeCustomerIndex]
                          ? `payment-customer-option-${visibleCustomers[activeCustomerIndex].customer_id}`
                          : undefined
                      }
                      aria-autocomplete="list"
                      aria-controls="payment-customer-options"
                      aria-expanded={customerDropdownOpen}
                      aria-required="true"
                      autoComplete="off"
                      className="form-control customer-form-control customer-payment-customer-picker-input"
                      id="payment-customer-name"
                      onChange={(event) => handleCustomerSearchChange(event.target.value)}
                      onClick={openCustomerDropdown}
                      onFocus={openCustomerDropdown}
                      onKeyDown={handleCustomerSearchKeyDown}
                      placeholder="Search by customer name or mobile"
                      role="combobox"
                      type="text"
                      value={customerDropdownOpen
                        ? customerSearch
                        : customer?.name ?? customerSearch}
                    />
                    {customer && (
                      <button
                        aria-label="Clear selected customer"
                        className="customer-payment-customer-picker-clear"
                        onClick={clearSelectedCustomer}
                        type="button"
                      >
                        <i className="bi bi-x-circle-fill" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  {customerDropdownOpen && (
                    <div
                      className="customer-payment-customer-picker-options"
                      id="payment-customer-options"
                      role="listbox"
                    >
                      {visibleCustomers.length > 0 ? visibleCustomers.map((record, index) => (
                        <button
                          aria-selected={record.customer_id === customer?.customer_id}
                          className={`customer-payment-customer-picker-option${index === activeCustomerIndex ? ' is-active' : ''}`}
                          id={`payment-customer-option-${record.customer_id}`}
                          key={record.customer_id}
                          onClick={() => selectCustomer(record)}
                          onMouseEnter={() => setActiveCustomerIndex(index)}
                          role="option"
                          type="button"
                        >
                          <span className="customer-payment-customer-picker-option-name">{record.name}</span>
                          <span className="customer-payment-customer-picker-option-mobile">{record.mobile}</span>
                        </button>
                      )) : (
                        <div className="customer-payment-customer-picker-empty" role="status">
                          No customers found
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : withFieldIcon('person', (
                <input
                  className="form-control customer-form-control"
                  id="payment-customer-name"
                  readOnly
                  value={customer?.name ?? ''}
                />
              ))}
            </div>
            <div className="col-md-6">
              <label className="form-label" htmlFor="payment-amount-received">Amount Received</label>
              {withFieldIcon('currency', (
                <input
                  className="form-control customer-form-control"
                  id="payment-amount-received"
                  inputMode="decimal"
                  onChange={(event) => setAmountReceived(event.target.value)}
                  placeholder="0.00"
                  value={amountReceived}
                />
              ))}
            </div>
            <div className="col-md-6">
              <label className="form-label" htmlFor="payment-tds-amount">TDS Amount</label>
              {withFieldIcon('currency', (
                <input
                  className="form-control customer-form-control"
                  id="payment-tds-amount"
                  inputMode="decimal"
                  onChange={(event) => setTdsAmount(event.target.value)}
                  value={tdsAmount}
                />
              ))}
            </div>
            <div className="col-md-6">
              <label className="form-label" htmlFor="payment-date">Payment Date</label>
              {withFieldIcon('calendar3', (
                <input
                  className="form-control customer-form-control"
                  id="payment-date"
                  max={todayDateInputValue()}
                  onChange={(event) => setPaymentDate(event.target.value)}
                  required
                  type="date"
                  value={paymentDate}
                />
              ))}
            </div>
            <div className="col-md-6">
              <label className="form-label" htmlFor="payment-method">
                Payment Method{requiresMethod && <span className="text-danger ms-1">*</span>}
              </label>
              {withFieldIcon('credit-card', (
                <select
                  className="form-select customer-form-control"
                  id="payment-method"
                  onChange={(event) => setPaymentMethod(event.target.value)}
                  required={requiresMethod}
                  value={paymentMethod}
                >
                  <option value="">Select a method</option>
                  {CUSTOMER_PAYMENT_METHODS.map((method) => (
                    <option key={method} value={method}>{method}</option>
                  ))}
                </select>
              ))}
            </div>
            <div className="col-12">
              <label className="form-label" htmlFor="payment-remarks">
                {isPagePresentation && <i className="bi bi-chat-left-text me-1" aria-hidden="true" />}
                Remarks
              </label>
              {isPagePresentation ? remarksControl : withFieldIcon('chat-left-text', remarksControl)}
            </div>
          </div>
          <div className="customer-payment-modal-footer">
            <button className="btn customer-secondary-button" disabled={isSubmitting} onClick={onCancel} type="button">
              Cancel
            </button>
            <button
              className={`btn ${isPagePresentation ? 'customer-payment-save-button' : 'customer-primary-button'}`}
              disabled={isSubmitting}
              type="submit"
            >
              {isPagePresentation && !isSubmitting && !payment && (
                <i className="bi bi-credit-card-2-front me-2" aria-hidden="true" />
              )}
              {isSubmitting ? 'Saving…' : payment ? 'Save Changes' : 'Save Payment'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}

export default CustomerPaymentForm
