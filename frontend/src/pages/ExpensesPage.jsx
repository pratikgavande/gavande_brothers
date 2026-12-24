import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import AccountingDashboardHeader from '../components/AccountingDashboardHeader.jsx'
import SearchControl from '../components/SearchControl.jsx'
import useAccountingDateRange from '../context/useAccountingDateRange.js'
import {
  deleteExpense,
  fetchAccountingSummary,
  fetchExpenses,
  getAccountingErrorMessage,
} from '../services/accountingService.js'
import {
  expenseCategoryLabel,
  formatAccountingCurrency,
  formatAccountingDate,
} from '../services/accountingFormat.js'
import './Accounting.css'

const categories = [
  'Site Expenses',
  'Office Expenses',
  'Employee Salary',
  'Maintenance & Repairs',
  'Travel & Conveyance',
  'Other',
]

function ExpensesPage() {
  const location = useLocation()
  const { dateRange } = useAccountingDateRange()
  const emptyFilters = { search: '', category: '' }
  const [draft, setDraft] = useState(emptyFilters)
  const [filters, setFilters] = useState(emptyFilters)
  const [page, setPage] = useState(1)
  const [result, setResult] = useState({ records: [], total: 0, limit: 25 })
  const [summary, setSummary] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState(location.state?.notice ?? '')
  const [reloadKey, setReloadKey] = useState(0)
  const [deletingId, setDeletingId] = useState(null)

  useEffect(() => {
    const controller = new AbortController()
    Promise.all([
      fetchExpenses(page, { ...filters, ...dateRange }, { signal: controller.signal }),
      fetchAccountingSummary(dateRange, { signal: controller.signal }),
    ])
      .then(([response, accountingSummary]) => {
        if (!controller.signal.aborted) {
          setResult(response)
          setSummary(accountingSummary)
          setError('')
        }
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) {
          setResult({ records: [], total: 0, limit: 25 })
          setSummary(null)
          setError(getAccountingErrorMessage(requestError))
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false)
      })
    return () => controller.abort()
  }, [dateRange, filters, page, reloadKey])

  function applyFilters(event) {
    event.preventDefault()
    setError('')
    setIsLoading(true)
    setPage(1)
    setFilters({ ...draft })
  }

  function clearFilters() {
    setDraft(emptyFilters)
    setFilters(emptyFilters)
    setIsLoading(true)
    setPage(1)
  }

  function handleDateRangeChange() {
    setError('')
    setIsLoading(true)
    setPage(1)
  }

  function changePage(nextPage) {
    setIsLoading(true)
    setPage(nextPage)
  }

  async function handleDelete(record) {
    if (!window.confirm(`Delete expense "${record.description}"? This cannot be undone.`)) return
    setDeletingId(record.transaction_id)
    setError('')
    try {
      await deleteExpense(record.transaction_id)
      setNotice('Expense deleted successfully.')
      if (result.records.length === 1 && page > 1) {
        setPage((current) => current - 1)
      } else {
        setIsLoading(true)
        setReloadKey((key) => key + 1)
      }
    } catch (requestError) {
      setError(getAccountingErrorMessage(requestError))
    } finally {
      setDeletingId(null)
    }
  }

  const pageCount = Math.max(1, Math.ceil(result.total / result.limit))

  return (
    <section className="accounting-page">
      <AccountingDashboardHeader
        isLoading={isLoading}
        onDateRangeChange={handleDateRangeChange}
        summary={summary}
      />

      {notice && (
        <div className="alert alert-success alert-dismissible" role="status">
          {notice}
          <button className="btn-close" onClick={() => setNotice('')} type="button" aria-label="Dismiss" />
        </div>
      )}

      <div className="accounting-card accounting-card-body mb-4">
        <div className="accounting-list-filter-form accounting-expense-search-row">
          <SearchControl
            ariaLabel="Search description or payment method"
            className="accounting-search-control"
            disabled={isLoading}
            id="expense-search"
            label="Search description or payment method"
            maxLength={100}
            onChange={(event) => setDraft((current) => ({ ...current, search: event.target.value }))}
            onSubmit={applyFilters}
            placeholder="Description or payment method"
            value={draft.search}
          />
          <div className="accounting-search-category">
            <label className="accounting-list-filter-label" htmlFor="expense-category">Category</label>
            <select
              className="form-select"
              id="expense-category"
              onChange={(event) => setDraft((current) => ({ ...current, category: event.target.value }))}
              value={draft.category}
            >
              <option value="">All categories</option>
              {categories.map((category) => <option key={category} value={category}>{category}</option>)}
            </select>
          </div>
          <button className="btn btn-outline-secondary" disabled={isLoading} onClick={clearFilters} type="button">Clear</button>
        </div>
      </div>

      {error && (
        <div className="alert alert-danger" role="alert">
          {error}
          <button className="btn btn-sm btn-outline-danger ms-3" onClick={() => { setError(''); setIsLoading(true); setFilters({ ...filters }) }} type="button">Retry</button>
        </div>
      )}

      <div className="accounting-card">
        <div className="accounting-card-heading">
          <h2 className="bill-section-title mb-1">Expense history</h2>
          <p className="accounting-muted mb-0">
            {result.total.toLocaleString('en-IN')} entries
            {summary && ` · Period total ${formatAccountingCurrency(summary.total_expenses)}`}
          </p>
        </div>
        {isLoading ? (
          <div className="customer-state-panel" role="status">
            <span className="spinner-border text-secondary mb-3" aria-hidden="true" />
            <h3>Loading expenses</h3>
          </div>
        ) : result.records.length === 0 ? (
          <div className="customer-state-panel">
            <span className="customer-state-icon"><i className="bi bi-wallet2" aria-hidden="true" /></span>
            <h3>No expenses recorded</h3>
            <p>Expenses submitted through this module will appear here.</p>
          </div>
        ) : (
          <div className="table-responsive">
            <table className="table accounting-table align-middle mb-0">
              <thead>
                <tr>
                  <th scope="col">Transaction ID</th>
                  <th scope="col">Date</th>
                  <th scope="col">Category</th>
                  <th scope="col">Actual Expense / Description</th>
                  <th scope="col">Payment Method</th>
                  <th scope="col">Amount</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {result.records.map((record) => (
                  <tr key={record.transaction_id}>
                    <td>{record.transaction_id}</td>
                    <td>{formatAccountingDate(record.date)}</td>
                    <td>{expenseCategoryLabel(record.category)}</td>
                    <td>
                      <Link className="accounting-description" to={`/accounting/expenses/${record.transaction_id}`}>
                        {record.description}
                      </Link>
                    </td>
                    <td>{record.payment_method}</td>
                    <td className="fw-semibold">{formatAccountingCurrency(record.amount)}</td>
                    <td>
                      <div className="d-flex gap-2">
                        <Link
                          className="btn btn-sm btn-outline-secondary"
                          to={`/accounting/expenses/${record.transaction_id}/edit`}
                        >
                          Edit
                        </Link>
                        <button
                          className="btn btn-sm btn-outline-danger"
                          disabled={deletingId === record.transaction_id}
                          onClick={() => handleDelete(record)}
                          type="button"
                        >
                          {deletingId === record.transaction_id ? 'Deleting…' : 'Delete'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {result.total > result.limit && (
          <div className="accounting-card-body border-top d-flex align-items-center justify-content-between">
            <span className="accounting-muted">Page {page} of {pageCount}</span>
            <div className="btn-group">
              <button className="btn btn-outline-secondary btn-sm" disabled={page <= 1 || isLoading} onClick={() => changePage(page - 1)} type="button">Previous</button>
              <button className="btn btn-outline-secondary btn-sm" disabled={page >= pageCount || isLoading} onClick={() => changePage(page + 1)} type="button">Next</button>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}

export default ExpensesPage
