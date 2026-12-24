import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { fetchExpense, getAccountingErrorMessage } from '../services/accountingService.js'
import {
  expenseCategoryLabel,
  formatAccountingCurrency,
  formatAccountingDate,
} from '../services/accountingFormat.js'
import './Accounting.css'

function ExpenseDetailsPage() {
  const { id } = useParams()
  const [expense, setExpense] = useState(null)
  const [error, setError] = useState('')
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    const controller = new AbortController()
    fetchExpense(id, { signal: controller.signal })
      .then((record) => {
        if (!controller.signal.aborted) setExpense(record)
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) setError(getAccountingErrorMessage(requestError))
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false)
      })
    return () => controller.abort()
  }, [id])

  const details = expense
    ? [
        {
          label: 'Expense Amount (₹)',
          value: formatAccountingCurrency(expense.amount),
          icon: 'wallet2',
          className: 'amount',
        },
        {
          label: 'Expense Date',
          value: formatAccountingDate(expense.date),
          icon: 'calendar3',
        },
        {
          label: 'Expense Category',
          value: expenseCategoryLabel(expense.category),
          icon: 'grid',
        },
        {
          label: 'Payment Method',
          value: expense.payment_method,
          icon: 'credit-card',
        },
        {
          label: 'Actual Expense / Description',
          value: expense.description,
          icon: 'file-earmark-text',
        },
      ]
    : []

  return (
    <section className="accounting-page accounting-expense-details-page">
      <header className="accounting-expense-details-heading">
        <div className="accounting-expense-details-heading-copy">
          <span aria-hidden="true" className="accounting-expense-details-heading-icon">
            <i className="bi bi-calculator-fill" />
          </span>
          <span aria-hidden="true" className="accounting-expense-details-heading-divider" />
          <div>
            <div className="page-eyebrow mb-1">Financial workspace</div>
            <h1 className="page-title mb-1">Expense details</h1>
            <p className="accounting-subtitle mb-0">Review or update this expense record.</p>
          </div>
        </div>
        {expense && (
          <div className="accounting-expense-details-actions">
            <div aria-hidden="true" className="accounting-expense-details-hero">
              <i className="bi bi-wallet-fill" />
              <span>₹</span>
            </div>
            <Link className="btn accounting-expense-details-edit" to={`/accounting/expenses/${expense.transaction_id}/edit`}>
              <i className="bi bi-pencil me-2" aria-hidden="true" />
              Edit expense
            </Link>
          </div>
        )}
      </header>
      {isLoading ? (
        <div className="customer-state-panel accounting-card" role="status">
          <span className="spinner-border text-secondary mb-3" aria-hidden="true" />
          <h3>Loading expense</h3>
        </div>
      ) : error ? (
        <div className="customer-state-panel accounting-card" role="alert">
          <span className="customer-state-icon error"><i className="bi bi-exclamation-circle" aria-hidden="true" /></span>
          <h3>Expense could not be loaded</h3>
          <p>{error}</p>
        </div>
      ) : expense ? (
        <article className="accounting-card accounting-expense-details-card">
          <div className="accounting-expense-section-heading">
            <span className="accounting-expense-section-label">
              <i className="bi bi-credit-card-2-front" aria-hidden="true" />
              Expense Information
            </span>
            <span aria-hidden="true" className="accounting-expense-section-rule" />
          </div>
          <div className="accounting-expense-details-grid">
            {details.map((detail) => (
              <div className={`accounting-expense-detail ${detail.className || ''}`} key={detail.label}>
                <span aria-hidden="true" className="accounting-expense-detail-icon">
                  <i className={`bi bi-${detail.icon}`} />
                </span>
                <div className="accounting-expense-detail-copy">
                  <span className="accounting-expense-detail-label">{detail.label}</span>
                  <strong className="accounting-expense-detail-value">{detail.value}</strong>
                </div>
              </div>
            ))}
          </div>
        </article>
      ) : null}
    </section>
  )
}

export default ExpenseDetailsPage
