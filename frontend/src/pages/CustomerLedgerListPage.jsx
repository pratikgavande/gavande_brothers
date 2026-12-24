import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import FilterToggle from '../components/FilterToggle.jsx'
import SearchControl from '../components/SearchControl.jsx'
import CustomerLedgerPdfAction from '../components/CustomerLedgerPdfAction.jsx'
import {
  fetchCustomerLedger,
  formatCustomerMoney,
} from '../services/customerLedgerService.js'
import { fetchCustomers, getCustomerErrorMessage } from '../services/customerService.js'
import './CustomerPages.css'

const PAGE_LIMIT = 10
const CURRENT_DATE = new Date()
const FINANCIAL_YEAR_START =
  CURRENT_DATE.getMonth() < 3 ? CURRENT_DATE.getFullYear() - 1 : CURRENT_DATE.getFullYear()

function financialYearRange(year = FINANCIAL_YEAR_START) {
  return {
    startDate: `${year}-04-01`,
    endDate: `${year + 1}-03-31`,
  }
}

function moneyFromCents(cents) {
  const negative = cents < 0n
  const absolute = negative ? -cents : cents
  return `${negative ? '-' : ''}${absolute / 100n}.${String(absolute % 100n).padStart(2, '0')}`
}

function sumMoney(values) {
  return moneyFromCents(values.reduce(
    (total, value) => total + BigInt(value.replace('.', '')),
    0n,
  ))
}

async function fetchLedgerSummary(customerID, dateRange, signal) {
  const firstPage = await fetchCustomerLedger(customerID, 1, dateRange, { signal })
  let tdsCents = 0n
  const addTds = (entries) => {
    for (const entry of entries) {
      if (entry.voucher_type === 'Journal') {
        tdsCents += BigInt(entry.credit.replace('.', ''))
      }
    }
  }
  addTds(firstPage.entries)

  const pageCount = Math.max(1, Math.ceil(firstPage.total / firstPage.limit))
  for (let page = 2; page <= pageCount; page += 1) {
    const result = await fetchCustomerLedger(customerID, page, dateRange, { signal })
    addTds(result.entries)
  }

  const totalBilled = firstPage.current_total_debit
  const totalCredit = BigInt(firstPage.current_total_credit.replace('.', ''))
  const totalTds = moneyFromCents(tdsCents)
  const totalReceived = moneyFromCents(totalCredit - tdsCents)
  const balance =
    BigInt(totalBilled.replace('.', '')) - totalCredit

  return {
    total_billed: totalBilled,
    total_received: totalReceived,
    total_tds: totalTds,
    balance: moneyFromCents(balance),
  }
}

function balancePresentation(value) {
  const cents = BigInt(value.replace('.', ''))
  if (cents > 0n) {
    return { label: 'Pending', value: formatCustomerMoney(value), tone: 'pending' }
  }
  if (cents < 0n) {
    return {
      label: 'Advance',
      value: formatCustomerMoney(value).replace('-₹', '₹'),
      tone: 'advance',
    }
  }
  return { label: 'Settled', value: formatCustomerMoney(value), tone: 'settled' }
}

function CustomerLedgerListPage() {
  const [customers, setCustomers] = useState([])
  const [pagination, setPagination] = useState({ page: 1, limit: PAGE_LIMIT, total: 0 })
  const [page, setPage] = useState(1)
  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState('')
  const [refresh, setRefresh] = useState(0)
  const [financialYearStart, setFinancialYearStart] = useState(FINANCIAL_YEAR_START)
  const [filterPanelOpen, setFilterPanelOpen] = useState(false)
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [appliedDateRange, setAppliedDateRange] = useState(null)
  const [statusFilter, setStatusFilter] = useState('all')
  const [tdsFilter, setTdsFilter] = useState('all')
  const [draftStatusFilter, setDraftStatusFilter] = useState('all')
  const [draftTdsFilter, setDraftTdsFilter] = useState('all')

  const dateRange = useMemo(
    () => appliedDateRange ?? financialYearRange(financialYearStart),
    [appliedDateRange, financialYearStart],
  )

  useEffect(() => {
    const controller = new AbortController()
    fetchCustomers({ page, search, signal: controller.signal })
      .then(async (result) => {
        const rows = await Promise.all(
          result.customers.map(async (customer) => {
            const summary = await fetchLedgerSummary(
              customer.customer_id,
              dateRange,
              controller.signal,
            )
            return { customer, summary }
          }),
        )
        if (!controller.signal.aborted) {
          setCustomers(rows)
          setPagination(result.pagination)
          setError('')
        }
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) {
          setCustomers([])
          setPagination({ page, limit: PAGE_LIMIT, total: 0 })
          setError(
            requestError.response
              ? getCustomerErrorMessage(requestError)
              : requestError.message || 'The customer ledger summary could not be loaded.',
          )
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false)
      })
    return () => controller.abort()
  }, [page, search, refresh, dateRange])

  const pageCount = Math.max(1, Math.ceil(pagination.total / PAGE_LIMIT))
  const financialYearOptions = Array.from({ length: 11 }, (_, index) =>
    FINANCIAL_YEAR_START - index,
  )
  const visibleCustomers = customers.filter(({ summary }) => {
    const balance = BigInt(summary.balance.replace('.', ''))
    const statusMatches =
      statusFilter === 'all' ||
      (statusFilter === 'pending' && balance > 0n) ||
      (statusFilter === 'advance' && balance < 0n) ||
      (statusFilter === 'settled' && balance === 0n)
    const tdsCents = BigInt(summary.total_tds.replace('.', ''))
    const tdsMatches =
      tdsFilter === 'all' ||
      (tdsFilter === 'with' && tdsCents > 0n) ||
      (tdsFilter === 'without' && tdsCents === 0n)
    return statusMatches && tdsMatches
  })
  const totals = {
    billed: sumMoney(visibleCustomers.map(({ summary }) => summary.total_billed)),
    received: sumMoney(visibleCustomers.map(({ summary }) => summary.total_received)),
    tds: sumMoney(visibleCustomers.map(({ summary }) => summary.total_tds)),
    outstanding: sumMoney(visibleCustomers.map(({ summary }) => summary.balance)),
  }
  const summaryCards = [
    { label: 'Total Bill Amount', icon: 'bi-file-earmark-text', value: totals.billed },
    { label: 'Total Received', icon: 'bi-wallet2', value: totals.received },
    { label: 'Total TDS', icon: 'bi-percent', value: totals.tds },
    { label: 'Total Outstanding', icon: 'bi-exclamation-triangle', value: totals.outstanding },
  ]

  function applySearch(event) {
    event.preventDefault()
    const nextSearch = searchInput.trim()
    setIsLoading(true)
    setPage(1)
    if (nextSearch === search) {
      setRefresh((value) => value + 1)
    } else {
      setSearch(nextSearch)
    }
  }

  function clearSearch() {
    setIsLoading(true)
    setSearchInput('')
    setSearch('')
    setPage(1)
  }

  function applyFilters(event) {
    event.preventDefault()
    if (Boolean(dateFrom) !== Boolean(dateTo) || (dateFrom && dateFrom > dateTo)) {
      setError('Choose a valid date range with both a start and end date.')
      return
    }
    const nextDateRange =
      dateFrom && dateTo
        ? { startDate: dateFrom, endDate: dateTo }
        : financialYearRange(financialYearStart)
    if (
      nextDateRange.startDate !== dateRange.startDate ||
      nextDateRange.endDate !== dateRange.endDate ||
      page !== 1
    ) {
      setIsLoading(true)
    }
    setPage(1)
    setError('')
    setStatusFilter(draftStatusFilter)
    setTdsFilter(draftTdsFilter)
    setAppliedDateRange(dateFrom && dateTo ? nextDateRange : null)
    setFilterPanelOpen(false)
  }

  function clearFilters() {
    if (
      appliedDateRange ||
      financialYearStart !== FINANCIAL_YEAR_START ||
      page !== 1
    ) {
      setIsLoading(true)
    }
    setDateFrom('')
    setDateTo('')
    setAppliedDateRange(null)
    setStatusFilter('all')
    setTdsFilter('all')
    setDraftStatusFilter('all')
    setDraftTdsFilter('all')
    setFinancialYearStart(FINANCIAL_YEAR_START)
    setPage(1)
    setError('')
  }

  function selectFinancialYear(event) {
    const value = event.target.value
    if (value === 'custom') return
    setIsLoading(true)
    setFinancialYearStart(Number(value))
    setAppliedDateRange(null)
    setDateFrom('')
    setDateTo('')
    setPage(1)
  }

  return (
    <section className="customer-page ledger-directory-page">
      {error && (
        <div className="customer-state-panel customer-page-card mb-4" role="alert">
          <span className="customer-state-icon error">
            <i className="bi bi-exclamation-circle" aria-hidden="true" />
          </span>
          <h3>Customer ledger summary could not be loaded</h3>
          <p>{error}</p>
          <button
            className="btn btn-outline-secondary btn-sm"
            onClick={() => {
              setIsLoading(true)
              setRefresh((value) => value + 1)
            }}
            type="button"
          >
            Retry
          </button>
        </div>
      )}

      <div className="row g-3 ledger-summary-grid">
        {summaryCards.map((card) => (
          <div className="col-12 col-sm-6 col-lg-3" key={card.label}>
            <article className="ledger-summary-card">
              <span className="ledger-summary-icon">
                <i className={`bi ${card.icon}`} aria-hidden="true" />
              </span>
              <div className="ledger-summary-copy">
                <span className="ledger-summary-label">{card.label}</span>
                <strong className="ledger-summary-value">
                  {isLoading || error ? '—' : formatCustomerMoney(card.value)}
                </strong>
              </div>
            </article>
          </div>
        ))}
      </div>

      <section className="customer-list-card ledger-directory-card">
        <div className="customer-list-toolbar">
          <div className="ledger-toolbar-controls">
            <SearchControl
              ariaLabel="Search customers"
              className="ledger-search-form"
              disabled={isLoading}
              id="ledger-customer-search"
              label="Search customers by name or mobile number"
              onChange={(event) => setSearchInput(event.target.value)}
              onClear={clearSearch}
              onSubmit={applySearch}
              placeholder="Search by customer name or mobile number..."
              showClear={Boolean(search)}
              value={searchInput}
            />
            <label className="visually-hidden" htmlFor="ledger-financial-year">
              Financial year
            </label>
            <select
              className="form-select ledger-financial-year"
              id="ledger-financial-year"
              onChange={selectFinancialYear}
              value={appliedDateRange ? 'custom' : financialYearStart}
            >
              {appliedDateRange && <option value="custom">Custom range</option>}
              {financialYearOptions.map((year) => (
                <option key={year} value={year}>
                  {year}-{String(year + 1).slice(-2)}
                </option>
              ))}
            </select>
            <FilterToggle
              active={Boolean(
                appliedDateRange ||
                financialYearStart !== FINANCIAL_YEAR_START ||
                statusFilter !== 'all' ||
                tdsFilter !== 'all',
              )}
              className="ledger-toolbar-button"
              expanded={filterPanelOpen}
              onClick={() => setFilterPanelOpen((open) => !open)}
            />
          </div>
        </div>

        {filterPanelOpen && (
          <form className="ledger-filter-panel" onSubmit={applyFilters}>
            <div>
              <label className="form-label" htmlFor="ledger-from-date">From</label>
              <input
                className="form-control"
                id="ledger-from-date"
                onChange={(event) => setDateFrom(event.target.value)}
                type="date"
                value={dateFrom}
              />
            </div>
            <div>
              <label className="form-label" htmlFor="ledger-to-date">To</label>
              <input
                className="form-control"
                id="ledger-to-date"
                onChange={(event) => setDateTo(event.target.value)}
                type="date"
                value={dateTo}
              />
            </div>
            <div>
              <label className="form-label" htmlFor="ledger-status-filter">Customer balance</label>
              <select
                className="form-select"
                id="ledger-status-filter"
                onChange={(event) => setDraftStatusFilter(event.target.value)}
                value={draftStatusFilter}
              >
                <option value="all">All</option>
                <option value="pending">Pending</option>
                <option value="advance">Advance</option>
                <option value="settled">Settled</option>
              </select>
            </div>
            <div>
              <label className="form-label" htmlFor="ledger-tds-filter">TDS</label>
              <select
                className="form-select"
                id="ledger-tds-filter"
                onChange={(event) => setDraftTdsFilter(event.target.value)}
                value={draftTdsFilter}
              >
                <option value="all">All</option>
                <option value="with">With TDS</option>
                <option value="without">Without TDS</option>
              </select>
            </div>
            <div className="ledger-filter-actions">
              <button className="btn overview-row-action" onClick={clearFilters} type="button">
                Clear
              </button>
              <button className="btn overview-row-action ledger-filter-apply" type="submit">
                Apply
              </button>
            </div>
          </form>
        )}

        {isLoading ? (
          <div className="customer-state-panel" role="status">
            <span className="spinner-border text-primary mb-3" aria-hidden="true" />
            <h3>Loading customer balances</h3>
          </div>
        ) : error ? (
          <div className="customer-associated-empty">Customer totals are unavailable.</div>
        ) : visibleCustomers.length === 0 ? (
          <div className="customer-associated-empty">
            {customers.length === 0
              ? search ? 'No customers match your search.' : 'No customers are available.'
              : 'No customers on this page match the selected filters.'}
          </div>
        ) : (
          <div className="table-responsive">
            <table className="table customer-table ledger-directory-table align-middle mb-0">
              <thead>
                <tr>
                  <th scope="col">Customer Name</th>
                  <th className="text-end" scope="col">Total Bill Amount</th>
                  <th className="text-end" scope="col">Total Received</th>
                  <th className="text-end" scope="col">Total TDS</th>
                  <th scope="col">Pending / Advance</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {visibleCustomers.map(({ customer, summary }) => {
                  const balance = balancePresentation(summary.balance)
                  return (
                    <tr key={customer.customer_id}>
                      <td>
                        <div className="ledger-customer-name">
                          <span className="ledger-customer-avatar" aria-hidden="true">
                            {customer.name.trim().charAt(0).toUpperCase()}
                          </span>
                          <div>
                            <strong>{customer.name}</strong>
                          </div>
                        </div>
                      </td>
                      <td className="text-end text-nowrap">{formatCustomerMoney(summary.total_billed)}</td>
                      <td className="text-end text-nowrap">{formatCustomerMoney(summary.total_received)}</td>
                      <td className="text-end text-nowrap">{formatCustomerMoney(summary.total_tds)}</td>
                      <td>
                        <span className={`ledger-balance-pill ${balance.tone}`}>
                          <span>{balance.label}</span>
                          <strong>{balance.value}</strong>
                        </span>
                      </td>
                      <td>
                        <div className="ledger-row-actions">
                          <Link
                            aria-label={`View ledger for ${customer.name}`}
                            className="btn overview-row-action ledger-action-view"
                            to={`/ledger/customers/${customer.customer_id}`}
                          >
                            <i className="bi bi-eye-fill" aria-hidden="true" />
                            <span>View</span>
                          </Link>
                          <Link
                            aria-label={`Edit payments for ${customer.name}`}
                            className="btn overview-row-action ledger-action-edit"
                            title="Edit customer payments"
                            to={`/ledger/customers/${customer.customer_id}/payments`}
                          >
                            <i className="bi bi-pencil-fill" aria-hidden="true" />
                            <span>Edit</span>
                          </Link>
                          <CustomerLedgerPdfAction
                            customerId={customer.customer_id}
                            customerName={customer.name}
                            dateRange={dateRange}
                          />
                          <Link
                            aria-label={`Record payment for ${customer.name}`}
                            className="btn overview-row-action ledger-action-payment customer-payment-action"
                            to={`/ledger/customers/${customer.customer_id}/payment`}
                          >
                            <i className="bi bi-plus-circle" aria-hidden="true" />
                            <span>Payment</span>
                          </Link>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {!isLoading && pagination.total > 0 && (
          <div className="customer-pagination d-flex align-items-center justify-content-between gap-3">
            <span className="customer-pagination-label">
              Showing {(page - 1) * PAGE_LIMIT + 1} to {Math.min(page * PAGE_LIMIT, pagination.total)} of {pagination.total} customers
            </span>
            <div className="customer-pagination-controls">
              <button
                aria-label="Previous page"
                className="btn btn-outline-secondary btn-sm"
                disabled={page <= 1}
                onClick={() => {
                  setIsLoading(true)
                  setPage((value) => value - 1)
                }}
                type="button"
              >
                <i className="bi bi-chevron-left" aria-hidden="true" />
              </button>
              <span className="customer-page-number">{page}</span>
              <button
                aria-label="Next page"
                className="btn btn-outline-secondary btn-sm"
                disabled={page >= pageCount}
                onClick={() => {
                  setIsLoading(true)
                  setPage((value) => value + 1)
                }}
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

export default CustomerLedgerListPage
