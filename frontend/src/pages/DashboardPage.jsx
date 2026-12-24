import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import BillActions from '../components/BillActions.jsx'
import { useAuth } from '../context/useAuth.js'
import { getDashboardRecords } from '../services/dashboardService.js'
import { formatDisplayDate } from '../services/dateFormat.js'
import './DashboardPage.css'

const currencyFormatter = new Intl.NumberFormat('en-IN', {
  style: 'currency',
  currency: 'INR',
  maximumFractionDigits: 0,
})

const RECENT_BILLS_PAGE_SIZE = 5

const summaryCards = [
  {
    key: 'customers',
    label: 'Total Customers',
    icon: 'bi-people-fill',
    color: 'balance',
  },
  { key: 'bills', label: 'Total Bills', icon: 'bi-file-earmark-text', color: 'balance' },
]

const quickActions = [
  {
    title: 'Add New Customer',
    description: 'Create a customer record.',
    path: '/customers/new',
    icon: 'bi-person-plus',
    color: 'income',
  },
  {
    title: 'Create New Bill',
    description: 'Create a bill for an existing customer.',
    path: '/bills/new',
    icon: 'bi-file-earmark-plus',
    color: 'expense',
  },
  {
    title: 'Record Payment',
    description: 'Record customer payments in ledger.',
    path: '/ledger/payment',
    icon: 'bi-wallet2',
    color: 'balance',
  },
  {
    title: 'Add Expense',
    description: 'Add a business expense.',
    path: '/accounting/expenses/new',
    icon: 'bi-wallet2',
    color: 'date',
    requiresSuperAdmin: true,
  },
]

function formatCurrency(value) {
  return currencyFormatter.format(value)
}

function getDashboardError(error) {
  if (error.response?.status === 401) {
    return 'Your session has expired. Sign in again to continue.'
  }
  if (!error.response) {
    return 'Could not connect to the billing service. Check that the backend is running and try again.'
  }
  return (
    error.response.data?.message ||
    error.message ||
    'Could not load dashboard information. Please try again.'
  )
}

function calculateTotals(customers, bills) {
  const totals = bills.reduce(
    (result, bill) => {
      result.billed += bill.amount
      return result
    },
    { billed: 0 },
  )

  if (!Number.isSafeInteger(totals.billed)) {
    throw new Error('The bill totals exceed the safe range for display.')
  }

  return {
    customers: customers.length,
    bills: bills.length,
    ...totals,
  }
}

function SummaryCard({ card, value, loading }) {
  let displayValue = '—'
  if (!loading) {
    displayValue =
      card.format === 'currency' ? formatCurrency(value) : value.toLocaleString('en-IN')
  }

  return (
    <article className="dashboard-stat-card">
      <div className={`dashboard-stat-icon ${card.color}`}>
        <i className={`bi ${card.icon}`} aria-hidden="true" />
      </div>
      <div className="dashboard-stat-copy">
        <div className="dashboard-stat-label">{card.label}</div>
        {loading ? (
          <div className="placeholder-glow mt-2" aria-label="Loading statistic">
            <span className="placeholder col-7 dashboard-stat-placeholder" />
          </div>
        ) : (
          <div className="dashboard-stat-value">{displayValue}</div>
        )}
      </div>
    </article>
  )
}

function DashboardPage() {
  const { user } = useAuth()
  const [dashboard, setDashboard] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState('')
  const [reloadKey, setReloadKey] = useState(0)
  const [recentBillsPage, setRecentBillsPage] = useState(1)

  const refreshDashboard = useCallback(() => {
    setIsLoading(true)
    setErrorMessage('')
    setReloadKey((key) => key + 1)
  }, [])

  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller

    getDashboardRecords(signal)
      .then((records) => {
        if (!signal.aborted) {
          const totals = calculateTotals(records.customers, records.bills)
          setDashboard({ ...records, totals })
        }
      })
      .catch((error) => {
        if (!signal.aborted) {
          setErrorMessage(getDashboardError(error))
          setDashboard(null)
        }
      })
      .finally(() => {
        if (!signal.aborted) {
          setIsLoading(false)
        }
      })

    return () => controller.abort()
  }, [reloadKey])

  const customerNames = useMemo(
    () => new Map(dashboard?.customers.map((customer) => [customer.customer_id, customer.name])),
    [dashboard?.customers],
  )

  const recentBills = useMemo(
    () =>
      dashboard?.bills
        .slice()
        .sort((left, right) => right.bill_id - left.bill_id)
        ?? [],
    [dashboard?.bills],
  )
  const recentBillsPageCount = Math.max(
    1,
    Math.ceil(recentBills.length / RECENT_BILLS_PAGE_SIZE),
  )
  const currentRecentBillsPage = Math.min(recentBillsPage, recentBillsPageCount)
  const firstRecentBill =
    recentBills.length === 0 ? 0 : (currentRecentBillsPage - 1) * RECENT_BILLS_PAGE_SIZE + 1
  const lastRecentBill = Math.min(
    currentRecentBillsPage * RECENT_BILLS_PAGE_SIZE,
    recentBills.length,
  )
  const pageRecentBills = recentBills.slice(firstRecentBill - 1, lastRecentBill)
  const visibleQuickActions =
    user?.role?.code === 'superadmin'
      ? quickActions
      : quickActions.filter((action) => !action.requiresSuperAdmin)
  const quickActionColumnClass =
    visibleQuickActions.length === 4 ? 'col-12 col-sm-6 col-xl-3' : 'col-12 col-sm-6 col-xl-4'

  return (
    <section className="dashboard-page">
      {errorMessage && (
        <div className="alert alert-danger d-flex flex-wrap align-items-center justify-content-between gap-3" role="alert">
          <span>
            <i className="bi bi-exclamation-circle me-2" aria-hidden="true" />
            {errorMessage}
          </span>
          <button
            className="btn btn-sm btn-outline-danger"
            onClick={refreshDashboard}
            type="button"
          >
            Try again
          </button>
        </div>
      )}

      {!errorMessage && (
        <>
          <div className="row g-3 dashboard-actions-grid mb-4">
            {visibleQuickActions.map((action) => (
              <div className={quickActionColumnClass} key={action.title}>
                <Link className={`dashboard-action-card ${action.color}`} to={action.path}>
                  <span className={`dashboard-action-icon ${action.color}`}>
                    <i className={`bi ${action.icon}`} aria-hidden="true" />
                  </span>
                  <span className="dashboard-action-copy">
                    <span className="dashboard-action-title">{action.title}</span>
                    <span className="dashboard-action-description">{action.description}</span>
                  </span>
                </Link>
              </div>
            ))}
          </div>

          <div className="row g-3 g-xl-3 dashboard-stats-grid mb-4">
            {summaryCards.map((card) => (
              <div className="col-12 col-sm-6" key={card.key}>
                <SummaryCard
                  card={card}
                  loading={isLoading}
                  value={dashboard?.totals[card.key] ?? 0}
                />
              </div>
            ))}
          </div>

          <div className="dashboard-section-card mb-4">
            <div className="dashboard-section-header d-flex flex-wrap align-items-center justify-content-between gap-3">
              <div>
                <h2 className="dashboard-section-title mb-1">
                  <span className="dashboard-section-icon" aria-hidden="true">
                    <i className="bi bi-file-earmark-text" />
                  </span>
                  Recent Bills
                </h2>
                <p className="dashboard-section-caption mb-0">
                  Latest bills from your billing records
                </p>
              </div>
              <Link className="dashboard-text-link" to="/bills">
                View all bills <i className="bi bi-arrow-right ms-1" aria-hidden="true" />
              </Link>
            </div>

            {isLoading ? (
              <div className="dashboard-loading-state" role="status">
                <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />
                Loading billing records...
              </div>
            ) : recentBills.length === 0 ? (
              <div className="dashboard-empty-state">
                <span className="dashboard-empty-icon">
                  <i className="bi bi-receipt" aria-hidden="true" />
                </span>
                <h3>No bills found</h3>
                <p>
                  {dashboard?.customers.length === 0
                    ? 'There are no customers or bills in the available records yet.'
                    : 'There are no bill records to show yet.'}
                </p>
                <Link className="btn accounting-row-action" to="/bills/new">
                  Create a bill
                </Link>
              </div>
            ) : (
              <div className="table-responsive">
                <table className="table dashboard-bills-table align-middle mb-0">
                  <thead>
                    <tr>
                      <th scope="col">Bill Number</th>
                      <th scope="col">Customer</th>
                      <th scope="col">Bill Date</th>
                      <th scope="col">Amount</th>
                      <th scope="col" className="text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pageRecentBills.map((bill) => (
                      <tr key={bill.bill_id}>
                        <td className="dashboard-bill-number">#{bill.bill_no}</td>
                        <td className="dashboard-customer-cell">
                          {customerNames.get(bill.customer_id) ?? 'Customer unavailable'}
                        </td>
                        <td className="text-nowrap">{formatDisplayDate(bill.date)}</td>
                        <td className="text-nowrap">{formatCurrency(bill.amount)}</td>
                        <td>
                          <div className="dashboard-bill-actions">
                            <Link
                              className="overview-row-action view"
                              to={`/bills/${bill.bill_id}`}
                            >
                              <i className="bi bi-eye-fill" aria-hidden="true" />
                              <span>View</span>
                            </Link>
                            <Link
                              className="overview-row-action edit"
                              to={`/bills/${bill.bill_id}/edit`}
                            >
                              <i className="bi bi-pencil-fill" aria-hidden="true" />
                              <span>Edit</span>
                            </Link>
                            <BillActions
                              bill={bill}
                              compact
                              showPDFLabel
                            />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {!isLoading && recentBills.length > 0 && (
              <div className="dashboard-recent-pagination">
                <span>
                  Showing {firstRecentBill} to {lastRecentBill} of {recentBills.length} bills
                </span>
                <div className="dashboard-recent-pagination-controls">
                  <button
                    aria-label="Previous recent bills page"
                    className="btn"
                    disabled={currentRecentBillsPage <= 1}
                    onClick={() => setRecentBillsPage(currentRecentBillsPage - 1)}
                    type="button"
                  >
                    <i className="bi bi-chevron-left" aria-hidden="true" />
                  </button>
                  <span>{currentRecentBillsPage}</span>
                  <button
                    aria-label="Next recent bills page"
                    className="btn"
                    disabled={currentRecentBillsPage >= recentBillsPageCount}
                    onClick={() => setRecentBillsPage(currentRecentBillsPage + 1)}
                    type="button"
                  >
                    <i className="bi bi-chevron-right" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </div>

        </>
      )}
    </section>
  )
}

export default DashboardPage
