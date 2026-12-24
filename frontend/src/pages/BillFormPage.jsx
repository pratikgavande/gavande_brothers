import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import CustomerForm from '../components/CustomerForm.jsx'
import {
  calculateBillItemsTotal,
  billPatchFromForm,
  billToForm,
  createBillPayload,
  emptyBillForm,
  getBillPatchErrors,
  getCreateBillErrors,
} from '../components/billFormUtils.js'
import BillItemsEditor from '../components/BillItemsEditor.jsx'
import {
  billItemToForm,
  buildCreateBillItem,
  emptyBillItem,
  getBillItemErrors,
} from '../components/billItemFormUtils.js'
import { emptyCustomerForm } from '../components/customerFormUtils.js'
import {
  createBill,
  fetchAllCustomers,
  fetchBill,
  getBillErrorMessage,
  updateBill,
} from '../services/billService.js'
import { createBillItems, fetchBillItems, getBillItemErrorMessage } from '../services/billItemService.js'
import {
  createCustomer,
  getCustomerErrorMessage,
} from '../services/customerService.js'
import { formatDisplayDate } from '../services/dateFormat.js'
import { idempotencyKeyFor } from '../services/idempotency.js'
import './Bills.css'
import './BillItems.css'

const INT32_MAX = 2_147_483_647

function isValidBillID(value) {
  const id = Number(value)
  return Number.isSafeInteger(id) && id > 0 && id <= INT32_MAX
}

function BillFormPage({ mode }) {
  const isCreate = mode === 'create'
  const { id } = useParams()
  const [searchParams] = useSearchParams()
  const isAddingItems = !isCreate && searchParams.get('addItem') === '1'
  const navigate = useNavigate()
  const idempotencyRef = useRef(null)
  const nextItemKey = useRef(2)
  const [values, setValues] = useState(emptyBillForm)
  const [bill, setBill] = useState(null)
  const [items, setItems] = useState(() =>
    isCreate || isAddingItems ? [{ ...emptyBillItem(), rowKey: 1 }] : [],
  )
  const [existingItems, setExistingItems] = useState([])
  const [initialEditItems, setInitialEditItems] = useState([])
  const [initialValues, setInitialValues] = useState(null)
  const [customers, setCustomers] = useState([])
  const [customerSearch, setCustomerSearch] = useState('')
  const [customerDropdownOpen, setCustomerDropdownOpen] = useState(false)
  const [activeCustomerIndex, setActiveCustomerIndex] = useState(0)
  const customerPickerRef = useRef(null)
  const customerSearchInputRef = useRef(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [formError, setFormError] = useState('')
  const [loadError, setLoadError] = useState('')
  const [fieldErrors, setFieldErrors] = useState({})
  const [reloadKey, setReloadKey] = useState(0)
  const [isCustomerModalOpen, setIsCustomerModalOpen] = useState(false)
  const [isCreatingCustomer, setIsCreatingCustomer] = useState(false)
  const [customerCreateError, setCustomerCreateError] = useState('')
  const [customerNotice, setCustomerNotice] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    if (!isCreate && !isValidBillID(id)) {
      return () => controller.abort()
    }

    const loadForm = isCreate
      ? fetchAllCustomers(controller.signal).then((result) => {
          if (!controller.signal.aborted) setCustomers(result)
        })
      : Promise.all([
          fetchBill(id, { signal: controller.signal }),
          fetchBillItems(id, { signal: controller.signal }),
        ]).then(([bill, billItems]) => {
          if (!controller.signal.aborted) {
            setBill(bill)
            const formValues = billToForm(bill)
            setValues(formValues)
            setInitialValues(formValues)
            if (isAddingItems) {
              setExistingItems(billItems)
              setItems([{ ...emptyBillItem(), rowKey: 1 }])
              nextItemKey.current = 2
            } else {
              const editItems = billItems.map((item, index) => ({
                ...billItemToForm(item),
                item_id: item.item_id,
                rowKey: index + 1,
              }))
              setItems(editItems)
              setInitialEditItems(editItems)
              nextItemKey.current = editItems.length + 1
            }
          }
        })

    loadForm
      .catch((error) => {
        if (!controller.signal.aborted) setLoadError(getBillErrorMessage(error))
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false)
      })
    return () => controller.abort()
  }, [id, isAddingItems, isCreate, reloadKey])

  useEffect(() => {
    if (!isCustomerModalOpen) return undefined

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    function handleKeyDown(event) {
      if (event.key === 'Escape' && !isCreatingCustomer) {
        setIsCustomerModalOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', handleKeyDown)
    }
  }, [isCustomerModalOpen, isCreatingCustomer])

  useEffect(() => {
    if (!customerDropdownOpen) return undefined

    function handlePointerDown(event) {
      if (!customerPickerRef.current?.contains(event.target)) {
        setCustomerDropdownOpen(false)
      }
    }

    document.addEventListener('pointerdown', handlePointerDown)
    return () => document.removeEventListener('pointerdown', handlePointerDown)
  }, [customerDropdownOpen])

  const visibleCustomers = useMemo(() => {
    const term = customerSearch.trim().toLocaleLowerCase('en-IN')
    if (!term) return customers
    return customers.filter((customer) =>
      [customer.name, customer.mobile].some((value) =>
        String(value).toLocaleLowerCase('en-IN').includes(term),
      ),
    )
  }, [customerSearch, customers])

  function changeField(field, value) {
    setValues((current) => ({ ...current, [field]: value }))
    if (field === 'customer_id') setCustomerNotice('')
    setFieldErrors((current) => {
      if (!current[field]) return current
      const next = { ...current }
      delete next[field]
      return next
    })
    setFormError('')
  }

  function openCustomerDropdown() {
    if (values.customer_id) setCustomerSearch('')
    setCustomerDropdownOpen(true)
    setActiveCustomerIndex(0)
  }

  function handleCustomerSearchChange(value) {
    setCustomerSearch(value)
    setCustomerDropdownOpen(true)
    setActiveCustomerIndex(0)
    if (values.customer_id) changeField('customer_id', '')
  }

  function selectCustomer(customer) {
    changeField('customer_id', String(customer.customer_id))
    setCustomerSearch(customer.name)
    setCustomerDropdownOpen(false)
  }

  function clearSelectedCustomer() {
    changeField('customer_id', '')
    setCustomerSearch('')
    setCustomerDropdownOpen(true)
    setActiveCustomerIndex(0)
    customerSearchInputRef.current?.focus()
  }

  function handleCustomerSearchKeyDown(event) {
    if (event.key === 'Escape') {
      setCustomerDropdownOpen(false)
      return
    }

    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault()
      if (!customerDropdownOpen) {
        setCustomerDropdownOpen(true)
        if (values.customer_id) setCustomerSearch('')
      }
      if (visibleCustomers.length === 0) return
      setActiveCustomerIndex((current) => {
        if (event.key === 'ArrowDown') {
          return Math.min(current + 1, visibleCustomers.length - 1)
        }
        return Math.max(current - 1, 0)
      })
      return
    }

    if (event.key === 'Enter' && customerDropdownOpen && visibleCustomers[activeCustomerIndex]) {
      event.preventDefault()
      selectCustomer(visibleCustomers[activeCustomerIndex])
    }
  }

  function clearItemErrors() {
    setFieldErrors((current) =>
      Object.fromEntries(
        Object.entries(current).filter(
          ([field]) =>
            field !== 'items' &&
            !field.startsWith('items.'),
        ),
      ),
    )
  }

  function changeItem(rowKey, field, value) {
    setItems((current) =>
      current.map((item) =>
        item.rowKey === rowKey ? { ...item, [field]: value } : item,
      ),
    )
    clearItemErrors()
    setFormError('')
  }

  function addItem() {
    const rowKey = nextItemKey.current++
    setItems((current) => [...current, { ...emptyBillItem(), rowKey }])
    clearItemErrors()
    setFormError('')
  }

  function removeItem(rowKey) {
    setItems((current) => current.filter((item) => item.rowKey !== rowKey))
    clearItemErrors()
    setFormError('')
  }

  function retryLoading() {
    setIsLoading(true)
    setLoadError('')
    setReloadKey((key) => key + 1)
  }

  function openCustomerModal() {
    setCustomerCreateError('')
    setIsCustomerModalOpen(true)
  }

  function closeCustomerModal() {
    if (isCreatingCustomer) return
    setCustomerCreateError('')
    setIsCustomerModalOpen(false)
  }

  async function handleCreateCustomer(customerValues) {
    setCustomerCreateError('')
    setIsCreatingCustomer(true)
    try {
      const created = await createCustomer({
        name: customerValues.name.trim(),
        mobile: customerValues.mobile.trim(),
        gst_no: customerValues.gst_no.trim(),
        email: customerValues.email.trim(),
        address: customerValues.address.trim(),
      })
      setCustomers((current) => [
        ...current.filter((customer) => customer.customer_id !== created.customer_id),
        created,
      ])
      changeField('customer_id', String(created.customer_id))
      setCustomerSearch('')
      setCustomerNotice(`Customer "${created.name}" created and selected.`)
      setIsCustomerModalOpen(false)
    } catch (error) {
      setCustomerCreateError(
        getCustomerErrorMessage(error, { operation: 'create' }),
      )
    } finally {
      setIsCreatingCustomer(false)
    }
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setFormError('')
    if (isAddingItems) {
      const errors = {}
      items.forEach((item, index) => {
        for (const [field, message] of Object.entries(getBillItemErrors(item))) {
          errors[`items.${index}.${field}`] = message
        }
      })
      setFieldErrors(errors)
      if (items.length === 0) {
        setFormError('Add at least one item before saving.')
        return
      }
      if (Object.keys(errors).length > 0) return

      try {
        const payload = items.map(buildCreateBillItem)
        setIsSubmitting(true)
        await createBillItems(id, payload)
        navigate(`/bills/${id}/items`, {
          replace: true,
          state: { notice: `Items were added to bill #${values.bill_no}.` },
        })
      } catch (error) {
        setFormError(getBillItemErrorMessage(error))
      } finally {
        setIsSubmitting(false)
      }
      return
    }

    const errors = isCreate
      ? getCreateBillErrors(values, customers, items)
      : isAddingItems
        ? {}
        : getBillPatchErrors(values, initialValues)
    setFieldErrors(errors)
    if (Object.keys(errors).length) return

    if (!isCreate && !isAddingItems) {
      if (items.length === 0) {
        setFormError('A bill must contain at least one item.')
        return
      }
      const itemErrors = {}
      items.forEach((item, index) => {
        for (const [field, message] of Object.entries(getBillItemErrors(item))) {
          itemErrors[`items.${index}.${field}`] = message
        }
      })
      setFieldErrors(itemErrors)
      if (Object.keys(itemErrors).length) return

      const itemChangesExist = items.length !== initialEditItems.length ||
        items.some((item, index) => {
          const initialItem = initialEditItems[index]
          return !initialItem ||
            item.item_id !== initialItem.item_id ||
            ['name', 'rate', 'unit', 'date'].some((field) => item[field] !== initialItem[field])
        })
      const billFieldsChanged = Object.keys(billPatchFromForm(values, initialValues, true)).length > 0
      if (!itemChangesExist && !billFieldsChanged) {
        setFormError('No changes to save.')
        return
      }
    }

    setIsSubmitting(true)
    try {
      if (isCreate) {
        const payload = createBillPayload(values, customers, items)
        const idempotencyKey = idempotencyKeyFor(idempotencyRef, payload)
        const created = await createBill(payload, idempotencyKey)
        navigate(`/bills/${created.bill_id}`, {
          replace: true,
          state: { notice: `Bill #${created.bill_no} created successfully.` },
        })
        return
      }

      if (!isAddingItems) {
        const patch = billPatchFromForm(values, initialValues, true)
        const payload = {
          ...patch,
          items: items.map((item) => ({
            ...(item.item_id ? { item_id: item.item_id } : {}),
            ...buildCreateBillItem(item),
          })),
        }
        const updated = await updateBill(id, payload)
        navigate(`/bills/${updated.bill_id}`, {
          replace: true,
          state: { notice: `Bill #${updated.bill_no} updated successfully.` },
        })
        return
      }

      const patch = billPatchFromForm(values, initialValues)
      const updated = await updateBill(id, patch)
      const nextValues = billToForm(updated)
      setInitialValues(nextValues)
      setValues(nextValues)
      navigate(`/bills/${updated.bill_id}`, {
        replace: true,
        state: { notice: `Bill #${updated.bill_no} updated successfully.` },
      })
    } catch (error) {
      setFormError(getBillErrorMessage(error))
    } finally {
      setIsSubmitting(false)
    }
  }

  function renderInput(field, label, options = {}) {
    const {
      type = 'text',
      min,
      max,
      hint,
      icon,
      inputMode,
      required = false,
      colClass = 'col-md-6',
    } = options
    const error = fieldErrors[field]
    const control = (
      <input
        aria-describedby={error ? `bill-${field}-error` : hint ? `bill-${field}-hint` : undefined}
        aria-invalid={Boolean(error)}
        className={`form-control customer-form-control${error ? ' is-invalid' : ''}`}
        id={`bill-${field}`}
        inputMode={inputMode}
        max={max}
        min={min}
        onChange={(event) => changeField(field, event.target.value)}
        required={required}
        step={type === 'number' ? '1' : undefined}
        type={type}
        value={values[field]}
      />
    )
    return (
      <div className={colClass} key={field}>
        <label className="form-label" htmlFor={`bill-${field}`}>
          {label}
          {required && <span className="text-danger ms-1" aria-hidden="true">*</span>}
        </label>
        {icon ? (
          <div className="bill-edit-input-wrap">
            <span aria-hidden="true" className="bill-edit-input-icon">
              <i className={`bi bi-${icon}`} />
            </span>
            {control}
          </div>
        ) : control}
        {error ? (
          <div className="invalid-feedback d-block" id={`bill-${field}-error`}>
            {error}
          </div>
        ) : (
          hint && (
            <div className="form-text" id={`bill-${field}-hint`}>
              {hint}
            </div>
          )
        )}
      </div>
    )
  }

  const title = isCreate ? 'Create New Bill' : isAddingItems ? 'Add Items' : 'Edit Bill'
  const selectedCustomer = customers.find(
    (customer) => String(customer.customer_id) === values.customer_id,
  )
  const isEditingBill = !isCreate && !isAddingItems
  const appliesGST = isCreate ? values.include_cgst_sgst : (bill?.gst_amount ?? 0) > 0
  const itemSubtotal = isCreate || isEditingBill ? calculateBillItemsTotal(items) : 0
  const gstPerSide = appliesGST
    ? Math.floor((itemSubtotal * 9 + 50) / 100)
    : 0
  const billTotal = isCreate || isEditingBill
    ? calculateBillItemsTotal(items, appliesGST)
    : 0
  const formatCurrency = (amount) =>
    `₹${new Intl.NumberFormat('en-IN').format(amount)}`

  if (!isCreate && !isValidBillID(id)) {
    return (
      <section className="bill-page">
        <div className="customer-state-panel customer-page-card" role="alert">
          <span className="customer-state-icon error">
            <i className="bi bi-exclamation-circle" aria-hidden="true" />
          </span>
          <h3>Invalid bill reference</h3>
          <p>The bill reference is not valid.</p>
        </div>
      </section>
    )
  }

  return (
    <section className={`bill-page${isCreate || isEditingBill ? ' bill-form-page' : ''}${isEditingBill ? ' bill-edit-page' : ''}`}>
      <div className={`bill-page-heading d-flex flex-wrap align-items-center justify-content-between gap-3 mb-4${isCreate || isAddingItems || isEditingBill ? ' bill-create-heading' : ''}`}>
        <div>
          {isCreate || isAddingItems || isEditingBill ? (
            <>
              <div className="bill-create-title-row">
                <span className="bill-create-title-icon">
                  <i className={`bi ${isEditingBill ? 'bi-file-earmark-richtext' : 'bi-file-earmark-text'}`} aria-hidden="true" />
                </span>
                <div>
                  <h1 className="page-title mb-1">
                    {isAddingItems ? `Add Items to Bill #${values.bill_no || ''}` : title}
                  </h1>
                  <p className="bill-page-subtitle mb-0">
                    {isAddingItems
                      ? 'Add new items without changing the existing bill details.'
                      : isEditingBill
                        ? 'Update the details and items for this bill.'
                        : 'Enter the details to create a new bill for your customer.'}
                  </p>
                </div>
            </div>
            </>
          ) : (
            <>
              <div className="page-eyebrow mb-2">Billing workspace</div>
              <h1 className="page-title mb-2">{title}</h1>
              <p className="bill-page-subtitle mb-0">
                Only fields allowed by the existing bill update API can be changed.
              </p>
            </>
          )}
        </div>
        {isCreate || isEditingBill ? (
          <div aria-hidden="true" className="bill-create-hero-art">
            <i className={`bi ${isEditingBill ? 'bi-file-earmark-richtext' : 'bi-file-earmark-text'} bill-create-hero-document`} />
            <span className="bill-create-hero-currency">₹</span>
          </div>
        ) : null}
      </div>

      {formError && !isLoading && !loadError && (
        <div className="alert alert-danger" role="alert">
          <i className="bi bi-exclamation-circle me-2" aria-hidden="true" />
          {formError}
        </div>
      )}

      {isLoading ? (
        <div className="customer-form-card bill-form-card">
          <div className="customer-state-panel" role="status">
            <span className="spinner-border text-secondary mb-3" aria-hidden="true" />
            <h3>{isCreate ? 'Loading customers' : 'Loading bill'}</h3>
            <p>Please wait while the required records are retrieved.</p>
          </div>
        </div>
      ) : loadError ? (
        <div className="customer-form-card bill-form-card">
          <div className="customer-state-panel" role="alert">
            <span className="customer-state-icon error">
              <i className="bi bi-exclamation-circle" aria-hidden="true" />
            </span>
            <h3>{isCreate ? 'Customers could not be loaded' : 'Bill could not be loaded'}</h3>
            <p>{loadError}</p>
            <div className="d-flex gap-2">
              <button className="btn btn-outline-secondary btn-sm" onClick={retryLoading} type="button">
                Retry
              </button>
            </div>
          </div>
        </div>
      ) : isAddingItems ? (
        <form className="bill-create-form bill-list-card bill-add-items-form" noValidate onSubmit={handleSubmit}>
          <section className="bill-create-card">
            <div className="bill-create-card-heading">
              <span className="bill-section-number">1</span>
              <div>
                <h2>Existing Bill Items</h2>
                <p className="bill-create-section-caption mb-0">
                  These items will remain unchanged.
                </p>
              </div>
            </div>
            <div className="bill-create-card-body">
              {existingItems.length ? (
                <div className="table-responsive">
                  <table className="table bill-table bill-items-table align-middle mb-0">
                    <thead>
                      <tr><th scope="col">Item</th><th scope="col">Rate</th><th scope="col">Unit</th><th scope="col">Amount</th><th scope="col">Date</th></tr>
                    </thead>
                    <tbody>
                      {existingItems.map((item) => (
                        <tr key={item.item_id}>
                          <td>{item.name}</td>
                          <td>{item.rate?.toLocaleString('en-IN') ?? '—'}</td>
                          <td>{item.unit == null ? '—' : Number(item.unit).toLocaleString('en-IN', { maximumFractionDigits: 3 })}</td>
                          <td>{item.amount.toLocaleString('en-IN')}</td>
                          <td>{formatDisplayDate(item.date)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="bill-item-form-note mb-0">No existing items on this bill.</p>
              )}
            </div>
          </section>
          <section className="bill-create-card">
            <div className="bill-create-card-heading">
              <span className="bill-section-number">2</span>
              <div>
                <h2>New Bill Items</h2>
                <p className="bill-create-section-caption mb-0">Only the new rows below will be added to this bill.</p>
              </div>
            </div>
            <div className="bill-create-card-body">
              <BillItemsEditor
                disabled={isSubmitting}
                fieldErrors={fieldErrors}
                items={items}
                onAdd={addItem}
                onChange={changeItem}
                onRemove={removeItem}
              />
            </div>
          </section>
          <div className="bill-create-actions">
            <Link className="btn btn-outline-secondary customer-secondary-button" to={`/bills/${id}/items`}>
              Cancel
            </Link>
            <button className="btn customer-primary-button" disabled={isSubmitting || !bill} type="submit">
              {isSubmitting ? 'Saving items…' : 'Save Items'}
            </button>
          </div>
        </form>
      ) : isCreate ? (
        <>
          <form className="bill-create-form" noValidate onSubmit={handleSubmit}>
            <section className="bill-create-card bill-customer-information-card" aria-labelledby="bill-customer-section">
              <div className="bill-create-card-heading">
                <span className="bill-section-number">1</span>
                <h2 id="bill-customer-section">Customer Information</h2>
              </div>
              <div className="bill-create-card-body">
                {customerNotice && (
                  <div className="alert alert-success py-2 mb-3" role="status">
                    <i className="bi bi-check-circle me-2" aria-hidden="true" />
                    {customerNotice}
                  </div>
                )}
                <div className="row g-3 align-items-end">
                  <div className="col-md-9">
                    <label className="form-label" htmlFor="bill-customer_id">
                      Customer <span className="text-danger" aria-hidden="true">*</span>
                    </label>
                    <div className="bill-customer-picker" ref={customerPickerRef}>
                      <div className="bill-customer-picker-control">
                        <i className="bi bi-search bill-customer-picker-icon" aria-hidden="true" />
                        <input
                          ref={customerSearchInputRef}
                          aria-activedescendant={
                            customerDropdownOpen && visibleCustomers[activeCustomerIndex]
                              ? `bill-customer-option-${visibleCustomers[activeCustomerIndex].customer_id}`
                              : undefined
                          }
                          aria-autocomplete="list"
                          aria-controls="bill-customer-options"
                          aria-describedby={fieldErrors.customer_id ? 'bill-customer-error' : undefined}
                          aria-expanded={customerDropdownOpen}
                          aria-invalid={Boolean(fieldErrors.customer_id)}
                          aria-required="true"
                          autoComplete="off"
                          className={`form-control customer-form-control bill-customer-picker-input${fieldErrors.customer_id ? ' is-invalid' : ''}`}
                          id="bill-customer_id"
                          onChange={(event) => handleCustomerSearchChange(event.target.value)}
                          onClick={openCustomerDropdown}
                          onFocus={() => {
                            if (values.customer_id) setCustomerSearch('')
                            openCustomerDropdown()
                          }}
                          onKeyDown={handleCustomerSearchKeyDown}
                          placeholder="Search by customer name or mobile"
                          role="combobox"
                          type="text"
                          value={customerDropdownOpen
                            ? customerSearch
                            : selectedCustomer?.name ?? customerSearch}
                        />
                        {selectedCustomer && (
                          <button
                            aria-label="Clear selected customer"
                            className="bill-customer-picker-clear"
                            onClick={clearSelectedCustomer}
                            type="button"
                          >
                            <i className="bi bi-x-circle-fill" aria-hidden="true" />
                          </button>
                        )}
                      </div>
                      {customerDropdownOpen && (
                        <div
                          className="bill-customer-picker-options"
                          id="bill-customer-options"
                          role="listbox"
                        >
                          {visibleCustomers.length > 0 ? visibleCustomers.map((customer, index) => (
                            <button
                              aria-selected={String(customer.customer_id) === values.customer_id}
                              className={`bill-customer-picker-option${index === activeCustomerIndex ? ' is-active' : ''}`}
                              id={`bill-customer-option-${customer.customer_id}`}
                              key={customer.customer_id}
                              onClick={() => selectCustomer(customer)}
                              onMouseEnter={() => setActiveCustomerIndex(index)}
                              role="option"
                              type="button"
                            >
                              <span className="bill-customer-picker-option-name">{customer.name}</span>
                              <span className="bill-customer-picker-option-mobile">{customer.mobile}</span>
                            </button>
                          )) : (
                            <div className="bill-customer-picker-empty" role="status">
                              No customers found
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                    {fieldErrors.customer_id && (
                      <div className="invalid-feedback d-block" id="bill-customer-error">
                        {fieldErrors.customer_id}
                      </div>
                    )}
                  </div>
                  <div className="col-md-3">
                    <button
                      className="btn customer-primary-button bill-add-customer-button"
                      onClick={openCustomerModal}
                      type="button"
                    >
                      <i className="bi bi-plus-lg me-2" aria-hidden="true" />
                      Add Customer
                    </button>
                  </div>
                </div>
              </div>
            </section>

            <section className="bill-create-card" aria-labelledby="bill-information-section">
              <div className="bill-create-card-heading">
                <span className="bill-section-number">2</span>
                <h2 id="bill-information-section">Bill Information</h2>
              </div>
              <div className="bill-create-card-body">
                <div className="row g-3 align-items-end">
                  {renderInput('date', 'Bill Date', {
                    type: 'date',
                    required: true,
                    colClass: 'col-md-4',
                  })}
                  <div className="col-md-4">
                    <div className="form-check bill-gst-checkbox">
                      <input
                        checked={values.include_cgst_sgst}
                        className="form-check-input"
                        id="bill-include-cgst-sgst"
                        onChange={(event) =>
                          changeField('include_cgst_sgst', event.target.checked)
                        }
                        type="checkbox"
                      />
                      <label className="form-check-label" htmlFor="bill-include-cgst-sgst">
                        Apply GST (CGST 9% + SGST 9%)
                      </label>
                    </div>
                  </div>
                  {renderInput('engineers_name', 'Engineer Name', {
                    colClass: 'col-md-4',
                  })}
                  {renderInput('site_name', 'Site Name', {
                    colClass: 'col-md-6',
                  })}
                  {renderInput('location', 'Location', {
                    colClass: 'col-md-6',
                  })}
                </div>
              </div>
            </section>

            <section className="bill-create-card" aria-labelledby="bill-items-section">
              <div className="bill-create-card-heading">
                <span className="bill-section-number">3</span>
                <div>
                  <h2 id="bill-items-section">Bill Items</h2>
                  <p className="bill-create-section-caption mb-0">
                    Enter each work item separately.
                  </p>
                </div>
              </div>
              <div className="bill-create-card-body">
                <BillItemsEditor
                  disabled={isSubmitting}
                  fieldErrors={fieldErrors}
                  items={items}
                  onAdd={addItem}
                  onChange={changeItem}
                  onRemove={removeItem}
                />
                {fieldErrors.items && (
                  <div className="text-danger small mt-2" role="alert">
                    {fieldErrors.items}
                  </div>
                )}
              </div>
            </section>

            <section className="bill-create-card bill-summary-card-detail" aria-labelledby="bill-summary-section">
              <div className="bill-create-card-heading">
                <span className="bill-section-number">4</span>
                <h2 id="bill-summary-section">Bill Summary</h2>
              </div>
              <div className="bill-create-card-body">
                <div className="bill-create-summary-row">
                  <span>Item Subtotal</span>
                  <span>{formatCurrency(itemSubtotal)}</span>
                </div>
                {values.include_cgst_sgst && (
                  <>
                    <div className="bill-create-summary-row">
                      <span>CGST (9%)</span>
                      <span>{formatCurrency(gstPerSide)}</span>
                    </div>
                    <div className="bill-create-summary-row">
                      <span>SGST (9%)</span>
                      <span>{formatCurrency(gstPerSide)}</span>
                    </div>
                  </>
                )}
                <div className="bill-create-summary-row bill-create-total-row">
                  <strong>Total Amount</strong>
                  <strong>{formatCurrency(billTotal)}</strong>
                </div>
              </div>
            </section>

            <div className="bill-create-actions">
              <Link className="btn btn-outline-secondary customer-secondary-button" to="/bills">
                Cancel
              </Link>
              <button className="btn customer-primary-button" disabled={isSubmitting} type="submit">
                {isSubmitting ? (
                  <>
                    <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />
                    Saving…
                  </>
                ) : (
                  <>
                    <i className="bi bi-check2 me-2" aria-hidden="true" />
                    Create Bill
                  </>
                )}
              </button>
            </div>
          </form>
          {isCustomerModalOpen && (
            <div
              className="bill-customer-modal-backdrop"
              onMouseDown={(event) => {
                if (event.target === event.currentTarget) closeCustomerModal()
              }}
            >
              <section
                aria-labelledby="bill-add-customer-title"
                aria-modal="true"
                className="bill-customer-modal"
                role="dialog"
              >
                <header className="bill-customer-modal-header">
                  <div>
                    <h2 id="bill-add-customer-title">Add New Customer</h2>
                    <p className="mb-0">Enter customer details.</p>
                  </div>
                  <button
                    aria-label="Close"
                    className="btn bill-customer-modal-close"
                    disabled={isCreatingCustomer}
                    onClick={closeCustomerModal}
                    type="button"
                  >
                    <i className="bi bi-x-lg" aria-hidden="true" />
                  </button>
                </header>
                <CustomerForm
                  errorMessage={customerCreateError}
                  initialValues={emptyCustomerForm()}
                  isSubmitting={isCreatingCustomer}
                  mode="create"
                  onCancel={closeCustomerModal}
                  onSubmit={handleCreateCustomer}
                />
              </section>
            </div>
          )}
        </>
      ) : (
        <form className="bill-edit-form" noValidate onSubmit={handleSubmit}>
          <section className="bill-create-card bill-edit-information-card">
            <div className="bill-create-card-heading">
              <span className="bill-section-number">
                <i className="bi bi-file-earmark-text" aria-hidden="true" />
              </span>
              <h2>Bill Information</h2>
            </div>
            <div className="bill-create-card-body">
              {initialValues && (
                <div className="bill-protected-panel bill-edit-readonly-panel mb-3">
                  <div className="bill-protected-heading">
                    <i className="bi bi-file-earmark-lock me-2" aria-hidden="true" />
                    Read-only bill values
                  </div>
                  <div className="row g-3">
                    {[
                      ['Bill number', initialValues.bill_no],
                      ['Bill amount (₹)', formatCurrency(billTotal)],
                      ['Item count', items.length.toLocaleString('en-IN')],
                    ].map(([label, value]) => (
                      <div className="col-12 col-sm-4" key={label}>
                        <span className="bill-protected-label">{label}</span>
                        <span className="bill-protected-value">{value}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              <div className="row g-3">
                {renderInput('date', 'Bill Date and Time', {
                  type: 'datetime-local',
                  icon: 'calendar3',
                })}
                {renderInput('engineers_name', 'Engineer Name', { icon: 'person' })}
                {renderInput('site_name', 'Site Name', { icon: 'building' })}
                {renderInput('location', 'Location', { icon: 'geo-alt' })}
              </div>
            </div>
          </section>

          <section className="bill-create-card bill-edit-items-card">
            <div className="bill-create-card-heading">
              <span className="bill-section-number">
                <i className="bi bi-list-check" aria-hidden="true" />
              </span>
              <h2>Bill Items</h2>
            </div>
            <div className="bill-create-card-body">
              <BillItemsEditor
                disabled={isSubmitting}
                fieldErrors={fieldErrors}
                items={items}
                onAdd={addItem}
                onChange={changeItem}
                onRemove={removeItem}
              />
              {fieldErrors.items && (
                <div className="text-danger small mt-2" role="alert">
                  {fieldErrors.items}
                </div>
              )}
              <p className="bill-item-form-note mb-0 mt-2">
                Saved items can be edited. Removal of saved items is not supported; newly added rows can be removed before saving.
              </p>
            </div>
          </section>

          <section className="bill-create-card bill-summary-card-detail bill-edit-summary-card">
            <div className="bill-create-card-heading">
              <span className="bill-section-number">
                <i className="bi bi-bar-chart-fill" aria-hidden="true" />
              </span>
              <h2>Bill Summary</h2>
            </div>
            <div className="bill-create-card-body">
              <div className="bill-create-summary-row">
                <span>Item Subtotal</span>
                <span>{formatCurrency(itemSubtotal)}</span>
              </div>
              {appliesGST && (
                <>
                  <div className="bill-create-summary-row">
                    <span>CGST (9%)</span>
                    <span>{formatCurrency(gstPerSide)}</span>
                  </div>
                  <div className="bill-create-summary-row">
                    <span>SGST (9%)</span>
                    <span>{formatCurrency(gstPerSide)}</span>
                  </div>
                </>
              )}
              <div className="bill-create-summary-row bill-create-total-row">
                <strong>Total Amount</strong>
                <strong>{formatCurrency(billTotal)}</strong>
              </div>
            </div>
          </section>

          <div className="bill-create-actions">
            <Link className="btn btn-outline-secondary customer-secondary-button" to={`/bills/${id}`}>
              Cancel
            </Link>
            <button className="btn customer-primary-button" disabled={isSubmitting} type="submit">
              {isSubmitting ? (
                <>
                  <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />
                  Saving…
                </>
              ) : (
                <>
                  <i className="bi bi-check2 me-2" aria-hidden="true" />
                  Save Changes
                </>
              )}
            </button>
          </div>
        </form>
      )}
    </section>
  )
}

export default BillFormPage
