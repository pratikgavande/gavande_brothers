import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import FilterToggle from '../components/FilterToggle.jsx'
import SearchControl from '../components/SearchControl.jsx'
import {
  fetchAllBills,
  fetchAllCustomers,
  formatBillNumber,
  getBillErrorMessage,
} from '../services/billService.js'
import { fetchBillItems, getBillItemErrorMessage } from '../services/billItemService.js'
import { formatDisplayDate } from '../services/dateFormat.js'
import './Bills.css'
import './BillItems.css'

const PAGE_SIZE = 10
const EMPTY_FILTERS = {
  customerID: '',
  billNo: '',
  itemName: '',
  unit: '',
  sortBy: 'newest',
}
const quantityFormatter = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 })
function dateValue(value) {
  if (!value) return ''
  const text = String(value).trim()
  const exactDate = text.match(/^\d{4}-\d{2}-\d{2}/)
  if (exactDate) return exactDate[0]
  const parsed = new Date(text)
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString().slice(0, 10)
}

function BillItemBillsPage() {
  const navigate = useNavigate()
  const [records, setRecords] = useState([])
  const [bills, setBills] = useState([])
  const [customers, setCustomers] = useState([])
  const [page, setPage] = useState(1)
  const [search, setSearch] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [filters, setFilters] = useState(EMPTY_FILTERS)
  const [draftFilters, setDraftFilters] = useState(EMPTY_FILTERS)
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [errorMessage, setErrorMessage] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [customerSearch, setCustomerSearch] = useState('')
  const [selectedCustomerID, setSelectedCustomerID] = useState('')
  const [selectedBillID, setSelectedBillID] = useState('')
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    async function loadBillItems() {
      try {
        const [billRecords, customerRecords] = await Promise.all([
          fetchAllBills(controller.signal).catch((error) => {
            throw new Error(getBillErrorMessage(error))
          }),
          fetchAllCustomers(controller.signal),
        ])
        if (controller.signal.aborted) return
        setBills(billRecords)
        setCustomers(customerRecords)

        const entries = []
        for (let offset = 0; offset < billRecords.length; offset += 8) {
          const batch = billRecords.slice(offset, offset + 8)
          const batchEntries = await Promise.all(
            batch.map(async (bill) => {
              const items = await fetchBillItems(bill.bill_id, { signal: controller.signal })
              const customer = customerRecords.find(
                (record) => record.customer_id === bill.customer_id,
              )
              return items.map((item) => ({
                ...item,
                bill_no: bill.bill_no,
                bill_date: bill.date,
                customer_id: bill.customer_id,
                customer_name: customer?.name ?? '',
              }))
            }),
          )
          entries.push(...batchEntries.flat())
        }
        if (!controller.signal.aborted) setRecords(entries)
      } catch (error) {
        if (!controller.signal.aborted) {
          setRecords([])
          setErrorMessage(
            error.response ? getBillItemErrorMessage(error) : error.message,
          )
        }
      } finally {
        if (!controller.signal.aborted) setIsLoading(false)
      }
    }

    loadBillItems()
    return () => controller.abort()
  }, [reloadKey])

  useEffect(() => {
    if (!modalOpen) return undefined
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    function closeOnEscape(event) {
      if (event.key === 'Escape') setModalOpen(false)
    }
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [modalOpen])

  const filteredItems = useMemo(() => {
    const normalizedSearch = search.trim().toLocaleLowerCase('en-IN')
    const filtered = records.filter((item) => {
      const itemDate = dateValue(item.date) || dateValue(item.bill_date)
      const billNumber = formatBillNumber(item.bill_no)
      const matchesSearch =
        !normalizedSearch ||
        item.name.toLocaleLowerCase('en-IN').includes(normalizedSearch) ||
        billNumber.toLocaleLowerCase('en-IN').includes(normalizedSearch)
      const matchesDate =
        (!startDate || (itemDate && itemDate >= startDate)) &&
        (!endDate || (itemDate && itemDate <= endDate))
      const matchesCustomer =
        !filters.customerID || String(item.customer_id) === filters.customerID
      const matchesBill =
        !filters.billNo ||
        billNumber.toLocaleLowerCase('en-IN').includes(filters.billNo.trim().toLocaleLowerCase('en-IN'))
      const matchesName =
        !filters.itemName ||
        item.name.toLocaleLowerCase('en-IN').includes(filters.itemName.trim().toLocaleLowerCase('en-IN'))
      const unitFilter = Number(filters.unit)
      const matchesUnit =
        !filters.unit ||
        (Number.isFinite(unitFilter) && Number(item.unit) === unitFilter)
      return matchesSearch && matchesDate && matchesCustomer && matchesBill && matchesName && matchesUnit
    })

    return filtered.sort((left, right) => {
      if (filters.sortBy === 'oldest') {
        return (dateValue(left.date) || dateValue(left.bill_date))
          .localeCompare(dateValue(right.date) || dateValue(right.bill_date))
      }
      if (filters.sortBy === 'item-az') return left.name.localeCompare(right.name, 'en-IN')
      if (filters.sortBy === 'item-za') return right.name.localeCompare(left.name, 'en-IN')
      return (dateValue(right.date) || dateValue(right.bill_date))
        .localeCompare(dateValue(left.date) || dateValue(left.bill_date))
    })
  }, [endDate, filters, records, search, startDate])

  const pageCount = Math.max(1, Math.ceil(filteredItems.length / PAGE_SIZE))
  const currentPage = Math.min(page, pageCount)
  const firstItem = filteredItems.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1
  const lastItem = Math.min(currentPage * PAGE_SIZE, filteredItems.length)
  const pageItems = filteredItems.slice(firstItem - 1, lastItem)
  const customerBills = selectedCustomerID
    ? bills.filter((bill) => String(bill.customer_id) === selectedCustomerID)
    : []
  const visibleCustomers = useMemo(() => {
    const term = customerSearch.trim().toLocaleLowerCase('en-IN')
    if (!term) return customers
    return customers.filter((customer) =>
      [customer.name, customer.mobile].some((value) =>
        String(value).toLocaleLowerCase('en-IN').includes(term),
      ),
    )
  }, [customerSearch, customers])
  const hasActiveFilters = Boolean(
    filters.customerID || filters.billNo || filters.itemName || filters.unit,
  )

  function openAddItemModal() {
    setCustomerSearch('')
    setSelectedCustomerID('')
    setSelectedBillID('')
    setModalOpen(true)
  }

  function selectCustomer(customerID) {
    setSelectedCustomerID(String(customerID))
    setSelectedBillID('')
  }

  function applyAdvancedFilters(event) {
    event.preventDefault()
    setFilters({ ...draftFilters })
    setPage(1)
    setFiltersOpen(false)
  }

  function resetAdvancedFilters() {
    setFilters({ ...EMPTY_FILTERS })
    setDraftFilters({ ...EMPTY_FILTERS })
    setPage(1)
  }

  function continueToBill() {
    if (!selectedBillID || !customerBills.some((bill) => String(bill.bill_id) === selectedBillID)) return
    navigate(`/bills/${selectedBillID}/edit?addItem=1`)
  }

  function applySearch(event) {
    event.preventDefault()
    setSearch(searchInput.trim())
    setPage(1)
  }

  return (
    <section className="bill-page bill-items-index-page">
      <div className="row g-3 bill-items-summary-row">
        {[
          {
            label: 'Total Customers',
            icon: 'bi-people-fill',
            value: customers.length,
          },
          {
            label: 'Total Bills',
            icon: 'bi-file-earmark-text',
            value: bills.length,
          },
          {
            label: 'Total Bill Items',
            icon: 'bi-list-check',
            value: records.length,
          },
        ].map((card) => (
          <div className="col-12 col-sm-6 col-lg-4" key={card.label}>
            <article className="bill-items-summary-card">
              <span className="bill-items-summary-icon" aria-hidden="true">
                <i className={`bi ${card.icon}`} />
              </span>
              <div>
                <span className="bill-items-summary-label">{card.label}</span>
                <strong className="bill-items-summary-value">
                  {isLoading || errorMessage ? '—' : card.value.toLocaleString('en-IN')}
                </strong>
              </div>
            </article>
          </div>
        ))}
      </div>

      {errorMessage ? (
        <div className="customer-state-panel customer-page-card" role="alert">
          <span className="customer-state-icon error">
            <i className="bi bi-exclamation-circle" aria-hidden="true" />
          </span>
          <h3>Bill items could not be loaded</h3>
          <p>{errorMessage}</p>
          <button
            className="btn btn-outline-secondary btn-sm"
            onClick={() => {
              setIsLoading(true)
              setErrorMessage('')
              setReloadKey((key) => key + 1)
            }}
            type="button"
          >
            Retry
          </button>
        </div>
      ) : (
        <section className="bill-list-card bill-index-list-card">
          <div className="bill-items-toolbar">
            <div className="bill-items-toolbar-controls">
              <SearchControl
                ariaLabel="Search item name or bill number"
                className="bill-items-search"
                disabled={isLoading}
                id="bill-items-search"
                label="Search item name or bill number"
                onChange={(event) => setSearchInput(event.target.value)}
                onSubmit={applySearch}
                placeholder="Search item or bill number..."
                value={searchInput}
              />
              <div className="bill-items-date-range">
                <label>
                  <span className="visually-hidden">From date</span>
                  <input
                    aria-label="From date"
                    className="form-control"
                    onChange={(event) => {
                      setStartDate(event.target.value)
                      setPage(1)
                    }}
                    type="date"
                    value={startDate}
                  />
                </label>
                <label>
                  <span className="visually-hidden">To date</span>
                  <input
                    aria-label="To date"
                    className="form-control"
                    onChange={(event) => {
                      setEndDate(event.target.value)
                      setPage(1)
                    }}
                    type="date"
                    value={endDate}
                  />
                </label>
              </div>
              <FilterToggle
                active={hasActiveFilters}
                className="bill-items-filter-button"
                expanded={filtersOpen}
                onClick={() => setFiltersOpen((open) => !open)}
              />
              <button className="btn bill-items-add-button" onClick={openAddItemModal} type="button">
                <i className="bi bi-plus-lg" aria-hidden="true" />
                Add Item
              </button>
            </div>
            {filtersOpen && (
              <form className="bill-items-advanced-filters" onSubmit={applyAdvancedFilters}>
                <label>
                  <span>Customer</span>
                  <select
                    className="form-select"
                    onChange={(event) => setDraftFilters((current) => ({ ...current, customerID: event.target.value }))}
                    value={draftFilters.customerID}
                  >
                    <option value="">All customers</option>
                    {customers.map((customer) => (
                      <option key={customer.customer_id} value={customer.customer_id}>{customer.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span>Bill Number</span>
                  <input
                    className="form-control"
                    onChange={(event) => setDraftFilters((current) => ({ ...current, billNo: event.target.value }))}
                    placeholder="Bill number"
                    value={draftFilters.billNo}
                  />
                </label>
                <label>
                  <span>Item Name</span>
                  <input
                    className="form-control"
                    onChange={(event) => setDraftFilters((current) => ({ ...current, itemName: event.target.value }))}
                    placeholder="Item name"
                    value={draftFilters.itemName}
                  />
                </label>
                <label>
                  <span>Unit</span>
                  <input
                    className="form-control"
                    onChange={(event) => setDraftFilters((current) => ({ ...current, unit: event.target.value }))}
                    placeholder="Unit amount"
                    value={draftFilters.unit}
                  />
                </label>
                <label>
                  <span>Sort By</span>
                  <select
                    className="form-select"
                    onChange={(event) => setDraftFilters((current) => ({ ...current, sortBy: event.target.value }))}
                    value={draftFilters.sortBy}
                  >
                    <option value="newest">Newest First</option>
                    <option value="oldest">Oldest First</option>
                    <option value="item-az">Item A–Z</option>
                    <option value="item-za">Item Z–A</option>
                  </select>
                </label>
                <div className="bill-items-filter-actions">
                  <button className="btn bill-items-reset-button" onClick={resetAdvancedFilters} type="button">
                    Reset
                  </button>
                  <button className="btn customer-primary-button" type="submit">Apply Filters</button>
                </div>
              </form>
            )}
          </div>

          {isLoading ? (
            <div className="customer-state-panel" role="status">
              <span className="spinner-border text-secondary mb-3" aria-hidden="true" />
              <h3>Loading bill items</h3>
              <p>Retrieving bill items and their associated bill numbers.</p>
            </div>
          ) : pageItems.length === 0 ? (
            <div className="customer-state-panel">
              <span className="customer-state-icon">
                <i className="bi bi-list-check" aria-hidden="true" />
              </span>
              <h3>{records.length ? 'No matching items' : 'No bill items found'}</h3>
              <p>{records.length ? 'Adjust your search or filters.' : 'Bill items will appear here after they are added to bills.'}</p>
            </div>
          ) : (
            <div className="table-responsive">
              <table className="table bill-table bill-items-table bill-items-index-table align-middle mb-0">
                <thead>
                  <tr>
                    <th scope="col">Bill Number</th>
                    <th scope="col">Item</th>
                    <th scope="col">Rate</th>
                    <th scope="col">Unit</th>
                    <th scope="col">Amount</th>
                    <th scope="col">Date</th>
                    <th scope="col">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {pageItems.map((item) => (
                    <tr key={item.item_id}>
                      <td>
                        <Link className="bill-number-link" to={`/bills/${item.bill_id}`}>
                          #{formatBillNumber(item.bill_no)}
                        </Link>
                      </td>
                      <td>{item.name || '—'}</td>
                      <td>{item.rate == null ? '—' : item.rate.toLocaleString('en-IN')}</td>
                      <td>{item.unit == null ? '—' : quantityFormatter.format(item.unit)}</td>
                      <td>{item.amount.toLocaleString('en-IN')}</td>
                      <td>{formatDisplayDate(item.date || item.bill_date)}</td>
                      <td>
                        <div className="bill-items-row-actions">
                          <Link className="btn overview-row-action" to={`/bill-items/${item.item_id}`}>
                            <i className="bi bi-eye-fill" aria-hidden="true" />
                            View
                          </Link>
                          <Link className="btn overview-row-action" to={`/bill-items/${item.item_id}/edit`}>
                            <i className="bi bi-pencil-fill" aria-hidden="true" />
                            Edit
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {!isLoading && filteredItems.length > 0 && (
            <div className="bill-pagination d-flex flex-wrap align-items-center justify-content-between gap-2">
              <span>
                Showing {firstItem} to {lastItem} of {filteredItems.length.toLocaleString('en-IN')} items
              </span>
              <div className="d-flex align-items-center gap-2">
                <button
                  aria-label="Previous bill items page"
                  className="btn btn-sm bill-page-pagination-button"
                  disabled={currentPage === 1}
                  onClick={() => setPage(currentPage - 1)}
                  type="button"
                >
                  <i className="bi bi-chevron-left" aria-hidden="true" />
                </button>
                <span aria-current="page" className="bill-page-pagination-number">{currentPage}</span>
                <button
                  aria-label="Next bill items page"
                  className="btn btn-sm bill-page-pagination-button"
                  disabled={currentPage === pageCount}
                  onClick={() => setPage(currentPage + 1)}
                  type="button"
                >
                  <i className="bi bi-chevron-right" aria-hidden="true" />
                </button>
              </div>
            </div>
          )}
        </section>
      )}

      {modalOpen && (
        <div className="bill-customer-modal-backdrop bill-items-select-backdrop" onMouseDown={(event) => {
          if (event.target === event.currentTarget) setModalOpen(false)
        }}>
          <section aria-labelledby="bill-items-select-title" aria-modal="true" className="bill-customer-modal bill-items-select-modal" role="dialog">
            <header className="bill-customer-modal-header">
              <div>
                <h2 id="bill-items-select-title">Select Customer &amp; Bill</h2>
                <p className="mb-0">Choose an existing customer and bill before adding items.</p>
              </div>
              <button aria-label="Close" className="btn bill-customer-modal-close" onClick={() => setModalOpen(false)} type="button">
                <i className="bi bi-x-lg" aria-hidden="true" />
              </button>
            </header>
            <div className="bill-items-select-body">
              <label className="form-label" htmlFor="bill-items-customer-search">1. Select Customer</label>
              <input
                className="form-control"
                id="bill-items-customer-search"
                onChange={(event) => setCustomerSearch(event.target.value)}
                placeholder="Search by name or mobile number"
                type="search"
                value={customerSearch}
              />
              <div aria-label="Matching customers" className="bill-items-customer-options" role="listbox">
                {visibleCustomers.length ? visibleCustomers.map((customer) => (
                  <button
                    aria-selected={selectedCustomerID === String(customer.customer_id)}
                    className={`bill-items-customer-option${selectedCustomerID === String(customer.customer_id) ? ' selected' : ''}`}
                    key={customer.customer_id}
                    onClick={() => selectCustomer(customer.customer_id)}
                    role="option"
                    type="button"
                  >
                    <span><strong>{customer.name}</strong><small>{customer.mobile}</small></span>
                    <i className={`bi ${selectedCustomerID === String(customer.customer_id) ? 'bi-check-circle-fill' : 'bi-circle'}`} aria-hidden="true" />
                  </button>
                )) : <p className="bill-items-no-options">No matching customers.</p>}
              </div>

              <label className="form-label mt-3" htmlFor="bill-items-bill-select">2. Select Bill</label>
              <select
                className="form-select"
                disabled={!selectedCustomerID}
                id="bill-items-bill-select"
                onChange={(event) => setSelectedBillID(event.target.value)}
                value={selectedBillID}
              >
                <option value="">{selectedCustomerID ? 'Choose a bill' : 'Select a customer first'}</option>
                {customerBills.map((bill) => (
                  <option key={bill.bill_id} value={bill.bill_id}>
                    #{formatBillNumber(bill.bill_no)} · {formatDisplayDate(bill.date)}
                  </option>
                ))}
              </select>
              {selectedCustomerID && customerBills.length === 0 && (
                <p className="bill-items-no-options mt-2">This customer has no existing bills.</p>
              )}
              <div className="bill-items-select-footer">
                <button className="btn btn-outline-secondary" onClick={() => setModalOpen(false)} type="button">Cancel</button>
                <button className="btn customer-primary-button" disabled={!selectedBillID} onClick={continueToBill} type="button">
                  Continue
                  <i className="bi bi-arrow-right ms-2" aria-hidden="true" />
                </button>
              </div>
            </div>
          </section>
        </div>
      )}
    </section>
  )
}

export default BillItemBillsPage
