import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  createExpense,
  fetchExpense,
  getAccountingErrorMessage,
  updateExpense,
} from '../services/accountingService.js'
import { todayDateInputValue } from '../services/accountingFormat.js'
import './Accounting.css'

const categories = [
  'Site Expenses',
  'Office Expenses',
  'Employee Salary',
  'Maintenance & Repairs',
  'Travel & Conveyance',
  'Other',
]
const paymentMethods = ['Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Other']
const MAX_AMOUNT_CENTS = 999_999_999_999n

function isRealDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

function normalizeExpenseAmount(value) {
  if (value.length > 32 || !/^\d+(?:\.\d{0,2})?$/.test(value)) return null
  const [whole, fraction = ''] = value.split('.')
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
  if (cents <= 0n || cents > MAX_AMOUNT_CENTS) return null
  return `${BigInt(whole)}.${fraction.padEnd(2, '0')}`
}

function ExpenseFormPage() {
  const { id } = useParams()
  const isEditing = Boolean(id)
  const navigate = useNavigate()
  const [values, setValues] = useState({
    amount: '',
    category: categories[0],
    date: todayDateInputValue(),
    description: '',
    payment_method: paymentMethods[0],
  })
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(isEditing)
  const [loadFailed, setLoadFailed] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)

  useEffect(() => {
    if (!id) return undefined
    const controller = new AbortController()
    fetchExpense(id, { signal: controller.signal })
      .then((record) => {
        if (!controller.signal.aborted) {
          setValues({
            amount: record.amount,
            category: record.category,
            date: record.date.slice(0, 10),
            description: record.description,
            payment_method: record.payment_method,
          })
          setError('')
        }
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) {
          setError(getAccountingErrorMessage(requestError))
          setLoadFailed(true)
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false)
      })
    return () => controller.abort()
  }, [id])

  function changeField(field, value) {
    setValues((current) => ({ ...current, [field]: value }))
    setError('')
  }

  async function handleSubmit(event) {
    event.preventDefault()
    const description = values.description.trim()
    const amount = normalizeExpenseAmount(values.amount.trim())
    if (!amount) {
      setError('Enter an amount greater than zero with no more than two decimal places.')
      return
    }
    if (!categories.includes(values.category)) {
      setError('Select a valid expense category.')
      return
    }
    if (!isRealDate(values.date)) {
      setError('Enter a valid expense date.')
      return
    }
    if (!description || description.length > 65535) {
      setError('Enter an expense description.')
      return
    }
    if (!paymentMethods.includes(values.payment_method)) {
      setError('Select a valid payment method.')
      return
    }
    const payload = {
      amount,
      category: values.category,
      date: values.date,
      description,
      payment_method: values.payment_method,
    }

    setIsSubmitting(true)
    try {
      if (isEditing) {
        await updateExpense(id, payload)
      } else {
        await createExpense(payload)
      }
      navigate('/accounting/expenses', {
        replace: true,
        state: { notice: isEditing ? 'Expense updated successfully.' : 'Expense added successfully.' },
      })
    } catch (requestError) {
      setError(getAccountingErrorMessage(requestError))
    } finally {
      setIsSubmitting(false)
    }
  }

  if (isLoading) {
    return (
      <div className="customer-state-panel accounting-card" role="status">
        <span className="spinner-border text-secondary mb-3" aria-hidden="true" />
        <h3>Loading expense</h3>
      </div>
    )
  }

  if (loadFailed) {
    return (
      <section className="accounting-page">
        <div className="alert alert-danger" role="alert">{error}</div>
      </section>
    )
  }

  return (
    <section className="accounting-page accounting-expense-form-page">
      <div className="accounting-expense-heading">
        <div className="accounting-expense-heading-copy">
          <span aria-hidden="true" className="accounting-expense-heading-icon">
            <i className="bi bi-wallet-fill" />
            <i className="bi bi-coin" />
          </span>
          <span aria-hidden="true" className="accounting-expense-heading-divider" />
          <div>
            <h1 className="page-title mb-2">{isEditing ? 'Edit Expense' : 'Add Expense'}</h1>
            <p className="accounting-subtitle mb-0">Record a business expense.</p>
          </div>
        </div>
        <div aria-hidden="true" className="accounting-expense-hero-art">
          <i className="bi bi-credit-card-2-back-fill" />
          <span>₹</span>
        </div>
      </div>

      {error && <div className="alert alert-danger" role="alert">{error}</div>}

      <form className="accounting-card accounting-expense-form" onSubmit={handleSubmit}>
        <div className="accounting-expense-section-heading">
          <span className="accounting-expense-section-label">
            <i className="bi bi-wallet2" aria-hidden="true" />
            Expense Information
          </span>
          <span aria-hidden="true" className="accounting-expense-section-rule" />
        </div>
        <div className="row g-3 accounting-expense-fields">
          <div className="col-md-6">
            <label className="form-label" htmlFor="expense-amount">Expense Amount (₹) <span className="text-danger">*</span></label>
            <div className="accounting-expense-input-wrap">
              <span aria-hidden="true" className="accounting-expense-input-icon">₹</span>
              <input
                className="form-control"
                id="expense-amount"
                inputMode="decimal"
                min="0.01"
                max="9999999999.99"
                onChange={(event) => changeField('amount', event.target.value)}
                placeholder="Enter amount"
                required
                step="0.01"
                type="number"
                value={values.amount}
              />
            </div>
          </div>
          <div className="col-md-6">
            <label className="form-label" htmlFor="expense-category">Expense Category <span className="text-danger">*</span></label>
            <div className="accounting-expense-input-wrap">
              <span aria-hidden="true" className="accounting-expense-input-icon">
                <i className="bi bi-tag" />
              </span>
              <select
                className="form-select"
                id="expense-category"
                onChange={(event) => changeField('category', event.target.value)}
                required
                value={values.category}
              >
                {categories.map((category) => <option key={category} value={category}>{category}</option>)}
              </select>
            </div>
          </div>
          <div className="col-md-6">
            <label className="form-label" htmlFor="expense-date">Expense Date <span className="text-danger">*</span></label>
            <div className="accounting-expense-input-wrap">
              <span aria-hidden="true" className="accounting-expense-input-icon">
                <i className="bi bi-calendar3" />
              </span>
              <input
                className="form-control"
                id="expense-date"
                onChange={(event) => changeField('date', event.target.value)}
                required
                type="date"
                value={values.date}
              />
            </div>
          </div>
          <div className="col-md-6">
            <label className="form-label" htmlFor="expense-payment-method">Payment Method <span className="text-danger">*</span></label>
            <div className="accounting-expense-input-wrap">
              <span aria-hidden="true" className="accounting-expense-input-icon">
                <i className="bi bi-credit-card" />
              </span>
              <select
                className="form-select"
                id="expense-payment-method"
                onChange={(event) => changeField('payment_method', event.target.value)}
                required
                value={values.payment_method}
              >
                {paymentMethods.map((method) => <option key={method} value={method}>{method}</option>)}
              </select>
            </div>
          </div>
          <div className="col-12">
            <label className="form-label" htmlFor="expense-description">Actual Expense / Description <span className="text-danger">*</span></label>
            <div className="accounting-expense-input-wrap accounting-expense-description-wrap">
              <span aria-hidden="true" className="accounting-expense-input-icon">
                <i className="bi bi-file-earmark-text" />
              </span>
              <textarea
                className="form-control"
                id="expense-description"
                maxLength={65535}
                onChange={(event) => changeField('description', event.target.value)}
                placeholder="Enter description..."
                required
                rows={2}
                value={values.description}
              />
            </div>
          </div>
        </div>
        <div className="accounting-expense-form-footer">
          <Link className="btn btn-outline-secondary" to="/accounting/expenses">Cancel</Link>
          <button className="btn customer-primary-button accounting-expense-submit" disabled={isSubmitting} type="submit">
            {!isSubmitting && (
              <i className={`bi ${isEditing ? 'bi-check-lg' : 'bi-plus-lg'} me-2`} aria-hidden="true" />
            )}
            {isSubmitting ? 'Saving…' : isEditing ? 'Save changes' : 'Add Expense'}
          </button>
        </div>
      </form>
    </section>
  )
}

export default ExpenseFormPage
