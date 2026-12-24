import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import AccountingNav from '../components/AccountingNav.jsx'
import {
  fetchAccountingAccounts,
  fetchAccountingReport,
  getAccountingErrorMessage,
} from '../services/accountingService.js'
import { formatAccountingDate } from '../services/accountingFormat.js'
import { formatCustomerMoney } from '../services/customerLedgerService.js'
import './Accounting.css'

const reports = [
  ['trial-balance', 'Trial balance'],
  ['profit-loss', 'Profit & loss'],
  ['balance-sheet', 'Balance sheet'],
  ['day-book', 'Day book'],
  ['general-ledger', 'General ledger'],
  ['cash-book', 'Cash book'],
  ['bank-book', 'Bank book'],
  ['expense-report', 'Expense report'],
  ['income-report', 'Income report'],
]

function addMoney(left, right) {
  const cents = BigInt(left.replace('.', '')) + BigInt(right.replace('.', ''))
  const negative = cents < 0n
  const absolute = negative ? -cents : cents
  const value = `${absolute / 100n}.${String(absolute % 100n).padStart(2, '0')}`
  return negative ? `-${value}` : value
}

function AccountingReportPage() {
  const { reportType = 'trial-balance' } = useParams()
  const [filters, setFilters] = useState({ startDate: '', endDate: '', accountId: '' })
  const [accounts, setAccounts] = useState([])
  const [report, setReport] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const accountRequired = reportType === 'general-ledger'
  const accountTransactions = reportType === 'account-transactions'
  const waitingForAccount = accountRequired && !filters.accountId
  const dateRangeRequired = !['trial-balance', 'balance-sheet'].includes(reportType)

  useEffect(() => {
    const controller = new AbortController()
    fetchAccountingAccounts({ signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setAccounts(result)
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) setError(getAccountingErrorMessage(requestError))
      })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    if (waitingForAccount) return () => controller.abort()
    fetchAccountingReport(reportType, filters, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) {
          setReport(result)
          setError('')
        }
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) {
          setReport(null)
          setError(getAccountingErrorMessage(requestError))
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false)
      })
    return () => controller.abort()
  }, [reportType, filters, reloadKey, waitingForAccount])

  const title = reports.find(([value]) => value === reportType)?.[1] || 'Accounting report'
  function applyFilters(event) {
    event.preventDefault()
    setError('')
    setIsLoading(true)
    setReloadKey((key) => key + 1)
  }

  return (
    <section className="accounting-page">
      <div className="page-eyebrow mb-2">Financial workspace</div>
      <div className="mb-4">
        <h1 className="page-title mb-2">{title}</h1>
        <p className="accounting-subtitle mb-0">Reports include posted vouchers and their reversals only.</p>
      </div>
      <AccountingNav />

      <nav className="accounting-report-nav mb-3" aria-label="Accounting reports">
        {reports.map(([value, label]) => (
          <Link
            aria-current={value === reportType ? 'page' : undefined}
            className={`btn btn-sm ${value === reportType ? 'customer-primary-button' : 'btn-outline-secondary'}`}
            key={value}
            to={`/accounting/reports/${value}`}
          >
            {label}
          </Link>
        ))}
      </nav>

      <form className="accounting-card accounting-card-body mb-4" onSubmit={applyFilters}>
        <div className="accounting-filter-grid">
          {dateRangeRequired && (
            <div>
              <label className="form-label" htmlFor="report-start-date">From</label>
              <input
                className="form-control"
                id="report-start-date"
                onChange={(event) => setFilters((current) => ({ ...current, startDate: event.target.value }))}
                type="date"
                value={filters.startDate}
              />
            </div>
          )}
          <div>
            <label className="form-label" htmlFor="report-end-date">{dateRangeRequired ? 'To' : 'As of'}</label>
            <input
              className="form-control"
              id="report-end-date"
              onChange={(event) => setFilters((current) => ({ ...current, endDate: event.target.value }))}
              type="date"
              value={filters.endDate}
            />
          </div>
          {(accountRequired || accountTransactions) && (
            <div>
              <label className="form-label" htmlFor="report-account">Account</label>
              <select
                className="form-select"
                id="report-account"
                onChange={(event) => {
                  setIsLoading(true)
                  setFilters((current) => ({ ...current, accountId: event.target.value }))
                }}
                value={filters.accountId}
              >
                <option value="">Select account</option>
                {accounts.map((account) => (
                  <option key={account.account_code} value={account.account_id}>
                    {account.account_code} — {account.account_name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
        <button className="btn customer-primary-button mt-3" type="submit">Run report</button>
      </form>

      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      <div className="accounting-card">
        <div className="accounting-card-heading d-flex flex-wrap justify-content-between gap-3">
          <div>
            <h2 className="bill-section-title mb-1">{title}</h2>
            <p className="accounting-muted mb-0">
              {dateRangeRequired
                ? `${filters.startDate || 'All dates'} ${filters.startDate && filters.endDate ? `to ${filters.endDate}` : ''}`
                : `As of ${filters.endDate}`}
            </p>
          </div>
          <Link className="btn btn-outline-secondary btn-sm" to="/accounting/vouchers">View vouchers</Link>
        </div>
        {waitingForAccount ? (
          <div className="customer-state-panel"><h3>Select an account to run this report</h3></div>
        ) : isLoading ? (
          <div className="customer-state-panel" role="status"><h3>Preparing report</h3></div>
        ) : !report ? (
          <div className="customer-state-panel"><h3>{accountRequired ? 'Select an account to run this report' : 'No report data available'}</h3></div>
        ) : ['trial-balance', 'profit-loss', 'balance-sheet'].includes(report.report_type) ? (
          <>
            <div className="table-responsive">
              <table className="table accounting-table align-middle mb-0">
                <thead>
                  <tr>
                    <th scope="col">Account code</th>
                    <th scope="col">Account</th>
                    <th scope="col">Type</th>
                    <th scope="col" className="text-end">Debit</th>
                    <th scope="col" className="text-end">Credit</th>
                  </tr>
                </thead>
                <tbody>
                  {report.accounts.map((account, index) => (
                    <tr key={`${account.account_code || 'current'}-${index}`}>
                      <td className="fw-semibold">{account.account_code || '—'}</td>
                      <td>{account.account_name}</td>
                      <td className="text-capitalize">{account.account_type}</td>
                      <td className="text-end">{formatCustomerMoney(account.debit_balance)}</td>
                      <td className="text-end">{formatCustomerMoney(account.credit_balance)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="fw-bold">
                    <td colSpan="3">Totals</td>
                    <td className="text-end">{formatCustomerMoney(
                      report.report_type === 'trial-balance' ? report.total_debit
                        : report.report_type === 'balance-sheet' ? report.total_assets
                          : report.total_expenses,
                    )}</td>
                    <td className="text-end">{formatCustomerMoney(
                      report.report_type === 'trial-balance' ? report.total_credit
                        : report.report_type === 'balance-sheet'
                          ? addMoney(report.total_liabilities, report.total_equity)
                          : report.total_income,
                    )}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
            {report.report_type === 'profit-loss' && (
              <div className="accounting-card-body border-top d-flex flex-wrap gap-4">
                <strong>Income: {formatCustomerMoney(report.total_income)}</strong>
                <strong>Expenses: {formatCustomerMoney(report.total_expenses)}</strong>
                <strong>Net profit: {formatCustomerMoney(report.net_profit)}</strong>
              </div>
            )}
            {report.report_type === 'balance-sheet' && (
              <div className="accounting-card-body border-top d-flex flex-wrap gap-4">
                <strong>Assets: {formatCustomerMoney(report.total_assets)}</strong>
                <strong>Liabilities: {formatCustomerMoney(report.total_liabilities)}</strong>
                <strong>Equity: {formatCustomerMoney(report.total_equity)}</strong>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="table-responsive">
              <table className="table accounting-table align-middle mb-0">
                <thead>
                  <tr>
                    <th scope="col">Date</th>
                    <th scope="col">Voucher number</th>
                    <th scope="col">Type</th>
                    <th scope="col">Account</th>
                    <th scope="col">Description</th>
                    <th scope="col" className="text-end">Debit</th>
                    <th scope="col" className="text-end">Credit</th>
                  </tr>
                </thead>
                <tbody>
                  {report.transactions.map((transaction, index) => (
                    <tr key={`${transaction.voucher_number}-${transaction.account_code}-${index}`}>
                      <td>{formatAccountingDate(transaction.voucher_date)}</td>
                      <td className="fw-semibold">{transaction.voucher_number}</td>
                      <td className="text-capitalize">{transaction.voucher_type}</td>
                      <td>{transaction.account_code} — {transaction.account_name}</td>
                      <td>{transaction.description}</td>
                      <td className="text-end">{formatCustomerMoney(transaction.debit)}</td>
                      <td className="text-end">{formatCustomerMoney(transaction.credit)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="accounting-card-body border-top d-flex justify-content-between">
              <span className="accounting-muted">{report.transactions.length.toLocaleString('en-IN')} rows</span>
              <span className="d-flex gap-3">
                <strong>Debits: {formatCustomerMoney(report.total_debit)}</strong>
                <strong>Credits: {formatCustomerMoney(report.total_credit)}</strong>
              </span>
            </div>
          </>
        )}
      </div>
    </section>
  )
}

export default AccountingReportPage
