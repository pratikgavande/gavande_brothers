import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import AccountingDashboardHeader from '../components/AccountingDashboardHeader.jsx'
import useAccountingDateRange from '../context/useAccountingDateRange.js'
import {
  deleteExpense,
  fetchAccountingSummary,
  fetchAccountingTransactions,
  getAccountingErrorMessage,
} from '../services/accountingService.js'
import {
  expenseCategoryLabel,
  formatAccountingDate,
} from '../services/accountingFormat.js'
import { formatCustomerMoney } from '../services/customerLedgerService.js'
import './Accounting.css'

function transactionKey(transaction) {
  return transaction.type === 'income'
    ? `income-${transaction.payment_id}`
    : `expense-${transaction.transaction_id}`
}

function AccountingOverviewPage() {
  const { dateRange } = useAccountingDateRange()
  const [summary, setSummary] = useState(null)
  const [result, setResult] = useState({ records: [], total: 0, limit: 10 })
  const [page, setPage] = useState(1)
  const [sort, setSort] = useState('recent')
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [deletingId, setDeletingId] = useState(null)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    Promise.all([
      fetchAccountingSummary(dateRange, { signal: controller.signal }),
      fetchAccountingTransactions(page, dateRange, sort, { signal: controller.signal }),
    ])
      .then(([summaryResult, transactionResult]) => {
        if (controller.signal.aborted) return
        setSummary(summaryResult)
        setResult(transactionResult)
        setError('')
      })
      .catch((requestError) => {
        if (controller.signal.aborted) return
        setSummary(null)
        setResult({ records: [], total: 0, limit: 10 })
        setError(getAccountingErrorMessage(requestError))
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false)
      })
    return () => controller.abort()
  }, [dateRange, page, sort, reloadKey])

  async function handleDeleteExpense(transaction) {
    if (!window.confirm(`Delete expense "${transaction.description}"? This cannot be undone.`)) return
    setDeletingId(transaction.transaction_id)
    setError('')
    try {
      await deleteExpense(transaction.transaction_id)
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

  function changePage(nextPage) {
    setPage(nextPage)
    setIsLoading(true)
  }

  function handleDateRangeChange() {
    setError('')
    setIsLoading(true)
    setPage(1)
  }

  const pageCount = Math.max(1, Math.ceil(result.total / result.limit))
  const firstItem = result.total === 0 ? 0 : (page - 1) * result.limit + 1
  const lastItem = Math.min(page * result.limit, result.total)

  return (
    <section className="accounting-page accounting-dashboard">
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
      {error && (
        <div className="alert alert-danger d-flex justify-content-between align-items-center" role="alert">
          <span>{error}</span>
          <button
            className="btn btn-sm btn-outline-danger"
            onClick={() => {
              setError('')
              setIsLoading(true)
              setReloadKey((key) => key + 1)
            }}
            type="button"
          >
            Retry
          </button>
        </div>
      )}

      <section className="accounting-card accounting-history-card">
        <div className="accounting-card-heading accounting-history-heading">
          <div>
            <h1 className="accounting-history-title">
              <span className="accounting-history-title-icon"><i className="bi bi-clock-history" aria-hidden="true" /></span>
              Transaction History
            </h1>
            <p className="accounting-muted mb-0">All income and expenses in one place</p>
          </div>
          <label className="accounting-sort-control">
            <span className="visually-hidden">Sort transactions</span>
            <select
              className="form-select"
              onChange={(event) => {
                setSort(event.target.value)
                setPage(1)
                setIsLoading(true)
              }}
              value={sort}
            >
              <option value="recent">Recent first</option>
              <option value="oldest">Oldest first</option>
            </select>
          </label>
        </div>

        {isLoading ? (
          <div className="customer-state-panel" role="status">
            <span className="spinner-border text-secondary mb-3" aria-hidden="true" />
            <h3>Loading transactions</h3>
          </div>
        ) : result.records.length === 0 ? (
          <div className="customer-state-panel">
            <span className="customer-state-icon"><i className="bi bi-clock-history" aria-hidden="true" /></span>
            <h3>No transactions found</h3>
            <p>Customer payments and recorded expenses will appear here.</p>
          </div>
        ) : (
          <div className="table-responsive accounting-history-table-wrap">
            <table className="table accounting-table accounting-history-table align-middle mb-0">
              <thead>
                <tr>
                  <th scope="col">Date</th>
                  <th scope="col">Type</th>
                  <th scope="col">Particulars</th>
                  <th scope="col">Payment Method</th>
                  <th scope="col">Description</th>
                  <th className="text-end" scope="col">Amount</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {result.records.map((transaction) => {
                  const isIncome = transaction.type === 'income'
                  const paymentHistory = isIncome
                    ? `/ledger/customers/${transaction.customer_id}/payments?payment_id=${encodeURIComponent(transaction.payment_id)}`
                    : null
                  return (
                    <tr key={transactionKey(transaction)}>
                      <td className="text-nowrap">{formatAccountingDate(transaction.date)}</td>
                      <td>
                        <span className={`accounting-transaction-type accounting-transaction-type-${transaction.type}`}>
                          <i
                            className={`bi ${isIncome ? 'bi-arrow-down' : 'bi-arrow-up-right'}`}
                            aria-hidden="true"
                          />
                          <span className="visually-hidden">{isIncome ? 'Income' : 'Expense'}</span>
                        </span>
                      </td>
                      <td>
                        <strong className="accounting-transaction-particulars">
                          {isIncome ? 'Customer Payment' : expenseCategoryLabel(transaction.particulars)}
                        </strong>
                        <span className="accounting-transaction-customer">
                          {isIncome ? transaction.customer_name || 'Customer details unavailable' : transaction.description}
                        </span>
                      </td>
                      <td>{transaction.payment_method}</td>
                      <td>{transaction.description}</td>
                      <td className={`text-end text-nowrap accounting-transaction-amount accounting-transaction-amount-${transaction.type}`}>
                        {isIncome ? '+' : '−'} {formatCustomerMoney(transaction.amount)}
                      </td>
                      <td>
                        <div className="accounting-transaction-actions">
                          {isIncome ? (
                            <>
                              <Link className="overview-row-action" title="View payment in Customer Ledger" to={paymentHistory}>
                                <i className="bi bi-eye-fill" aria-hidden="true" /><span>View</span>
                              </Link>
                              <Link className="overview-row-action" title="Edit payment in Customer Ledger" to={`${paymentHistory}&edit=1`}>
                                <i className="bi bi-pencil-fill" aria-hidden="true" /><span>Edit</span>
                              </Link>
                              <button
                                aria-label="Payment deletion is unavailable in Customer Ledger"
                                className="btn btn-sm accounting-row-action accounting-row-action-disabled"
                                disabled
                                title="Payment deletion is not available in Customer Ledger"
                                type="button"
                              >
                                <i className="bi bi-trash3" aria-hidden="true" /><span>Delete</span>
                              </button>
                            </>
                          ) : (
                            <>
                              <Link className="overview-row-action" title="View expense" to={`/accounting/expenses/${transaction.transaction_id}`}>
                                <i className="bi bi-eye-fill" aria-hidden="true" /><span>View</span>
                              </Link>
                              <Link className="overview-row-action" title="Edit expense" to={`/accounting/expenses/${transaction.transaction_id}/edit`}>
                                <i className="bi bi-pencil-fill" aria-hidden="true" /><span>Edit</span>
                              </Link>
                              <button
                                className="btn btn-sm accounting-row-action accounting-row-action-delete"
                                disabled={deletingId === transaction.transaction_id}
                                onClick={() => handleDeleteExpense(transaction)}
                                title="Delete expense"
                                type="button"
                              >
                                <i className="bi bi-trash3" aria-hidden="true" />
                                <span>{deletingId === transaction.transaction_id ? 'Deleting…' : 'Delete'}</span>
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {!isLoading && result.total > 0 && (
          <div className="accounting-history-footer">
            <span>Showing {firstItem} to {lastItem} of {result.total} transactions</span>
            <div className="accounting-history-pagination">
              <button
                aria-label="Previous transaction page"
                className="btn"
                disabled={page <= 1}
                onClick={() => changePage(page - 1)}
                type="button"
              >
                <i className="bi bi-chevron-left" aria-hidden="true" />
              </button>
              <span>{page} <span className="visually-hidden">of</span></span>
              <button
                aria-label="Next transaction page"
                className="btn"
                disabled={page >= pageCount}
                onClick={() => changePage(page + 1)}
                type="button"
              >
                <i className="bi bi-chevron-right" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </section>
    </section>
  )
}

export default AccountingOverviewPage
