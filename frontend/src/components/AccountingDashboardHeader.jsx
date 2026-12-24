import { useState } from 'react'
import { Link } from 'react-router-dom'
import useAccountingDateRange from '../context/useAccountingDateRange.js'
import { formatCustomerMoney } from '../services/customerLedgerService.js'
import AccountingNav from './AccountingNav.jsx'

const cards = [
  { key: 'total_income', label: 'Total Income', icon: 'bi-arrow-down-left', tone: 'income' },
  { key: 'total_expenses', label: 'Total Expenses', icon: 'bi-arrow-up-right', tone: 'expense' },
  { key: 'net_balance', label: 'Remaining Balance', icon: 'bi-scale', tone: 'balance' },
]

function AccountingDashboardHeader({ summary, isLoading, onDateRangeChange }) {
  const {
    dateRange,
    draftDateRange,
    setDraftDateRange,
    applyDateRange,
    clearDateRange,
  } = useAccountingDateRange()
  const [dateError, setDateError] = useState('')

  function submitDateRange(event) {
    event.preventDefault()
    if (
      draftDateRange.startDate &&
      draftDateRange.endDate &&
      draftDateRange.startDate > draftDateRange.endDate
    ) {
      setDateError('The start date must not be after the end date.')
      return
    }
    setDateError('')
    applyDateRange()
    onDateRangeChange?.()
  }

  function updateDate(field, value) {
    setDraftDateRange((current) => ({ ...current, [field]: value }))
    setDateError('')
  }

  function clearDates() {
    setDateError('')
    clearDateRange()
    onDateRangeChange?.()
  }

  return (
    <>
      <div className="accounting-dashboard-toolbar">
        <AccountingNav />
        <Link className="btn accounting-add-expense-button" to="/accounting/expenses/new">
          <i className="bi bi-plus-lg me-2" aria-hidden="true" />
          Add Expense
        </Link>
      </div>

      <div className="accounting-dashboard-summary mb-4">
        {cards.map((card) => (
          <article className={`accounting-stat-card accounting-stat-card-${card.tone}`} key={card.key}>
            <span className={`accounting-summary-icon accounting-summary-icon-${card.tone}`}>
              <i className={`bi ${card.icon}`} aria-hidden="true" />
            </span>
            <div className="accounting-summary-copy">
              <span className="accounting-stat-label">{card.label}</span>
              <strong className="accounting-stat-value" aria-live="polite">
                {isLoading ? 'Loading…' : summary ? formatCustomerMoney(summary[card.key]) : '—'}
              </strong>
            </div>
          </article>
        ))}
        <form className="accounting-date-filter" onSubmit={submitDateRange}>
          <span className="accounting-summary-icon accounting-summary-icon-date">
            <i className="bi bi-calendar3" aria-hidden="true" />
          </span>
          <div className="accounting-date-filter-content">
            <strong className="accounting-stat-label">Date Filter</strong>
            <div className="accounting-date-inputs">
              <label>
                <span>From</span>
                <input
                  aria-label="From date"
                  onChange={(event) => updateDate('startDate', event.target.value)}
                  type="date"
                  value={draftDateRange.startDate}
                />
              </label>
              <label>
                <span>To</span>
                <input
                  aria-label="To date"
                  onChange={(event) => updateDate('endDate', event.target.value)}
                  type="date"
                  value={draftDateRange.endDate}
                />
              </label>
            </div>
            <div className="accounting-date-actions">
              <button className="btn accounting-date-apply" disabled={isLoading} type="submit">
                Apply dates
              </button>
              <button
                className="btn accounting-date-clear"
                disabled={isLoading || (!dateRange.startDate && !dateRange.endDate)}
                onClick={clearDates}
                type="button"
              >
                All dates
              </button>
            </div>
            {dateError && <span className="accounting-date-error" role="alert">{dateError}</span>}
          </div>
        </form>
      </div>
    </>
  )
}

export default AccountingDashboardHeader
