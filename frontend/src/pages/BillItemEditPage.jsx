import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import BillItemFields from '../components/BillItemFields.jsx'
import {
  billItemToForm,
  buildBillItemPatch,
  getBillItemErrors,
} from '../components/billItemFormUtils.js'
import {
  fetchBillItem,
  getBillItemErrorMessage,
  updateBillItem,
} from '../services/billItemService.js'
import './Bills.css'
import './BillItems.css'

function BillItemEditPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [item, setItem] = useState(null)
  const [initialValues, setInitialValues] = useState(null)
  const [values, setValues] = useState(null)
  const [fieldErrors, setFieldErrors] = useState({})
  const [errorMessage, setErrorMessage] = useState('')
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    fetchBillItem(id, { signal: controller.signal })
      .then((record) => {
        if (controller.signal.aborted) return
        const formValues = billItemToForm(record)
        setItem(record)
        setInitialValues(formValues)
        setValues(formValues)
      })
      .catch((error) => {
        if (!controller.signal.aborted) setErrorMessage(getBillItemErrorMessage(error))
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false)
      })
    return () => controller.abort()
  }, [id])

  function handleChange(field, value) {
    setValues((current) => ({ ...current, [field]: value }))
    setFieldErrors((current) => ({ ...current, [field]: '' }))
  }

  async function handleSubmit(event) {
    event.preventDefault()
    setErrorMessage('')
    const errors = getBillItemErrors(values, { partial: true, initialValues })
    setFieldErrors(errors)
    if (Object.keys(errors).length) return

    let payload
    try {
      payload = buildBillItemPatch(values, initialValues)
    } catch (error) {
      setErrorMessage(error.message)
      return
    }

    setIsSaving(true)
    try {
      await updateBillItem(id, payload)
      navigate(`/bill-items/${id}`, {
        replace: true,
        state: { notice: 'Bill item was updated successfully.' },
      })
    } catch (error) {
      setErrorMessage(getBillItemErrorMessage(error))
      setIsSaving(false)
    }
  }

  return (
    <section className="bill-page bill-item-edit-page">
      <header className="bill-item-edit-heading">
        <div className="bill-item-edit-heading-copy">
          <span aria-hidden="true" className="bill-item-edit-heading-icon">
            <i className="bi bi-list-ul" />
          </span>
          <span aria-hidden="true" className="bill-item-edit-heading-divider" />
          <div>
            <div className="page-eyebrow mb-1">Billing workspace</div>
            <h1 className="page-title mb-1">Edit Bill Item</h1>
            <p className="bill-page-subtitle mb-0">
              {item ? 'Bill ownership cannot be changed.' : 'Update the permitted item fields.'}
            </p>
          </div>
        </div>
        <div aria-hidden="true" className="bill-item-edit-hero">
          <i className="bi bi-file-earmark-text" />
          <span>₹</span>
        </div>
      </header>

      {errorMessage && !item ? (
        <div className="customer-state-panel customer-page-card" role="alert">
          <span className="customer-state-icon error">
            <i className="bi bi-exclamation-circle" aria-hidden="true" />
          </span>
          <h3>Bill item could not be loaded</h3>
          <p>{errorMessage}</p>
        </div>
      ) : isLoading ? (
        <div className="customer-state-panel customer-page-card" role="status">
          <span className="spinner-border text-secondary mb-3" aria-hidden="true" />
          <h3>Loading bill item</h3>
          <p>Retrieving the current values for editing.</p>
        </div>
      ) : (
        <form className="bill-item-edit-form" onSubmit={handleSubmit} noValidate>
          {errorMessage && (
            <div className="alert alert-danger" role="alert">{errorMessage}</div>
          )}
          <BillItemFields
            idPrefix={`edit-item-${id}`}
            values={values}
            errors={fieldErrors}
            onChange={handleChange}
            variant="edit"
          />
          <p className="bill-item-form-note bill-item-edit-ownership-note">Bill ownership is read-only.</p>
          <div className="bill-item-edit-actions">
            <Link className="btn bill-item-edit-cancel" to={`/bill-items/${id}`}>
              Cancel
            </Link>
            <button className="btn customer-primary-button bill-item-edit-submit" type="submit" disabled={isSaving}>
              {isSaving ? (
                <>
                  <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />
                  Saving…
                </>
              ) : (
                <>
                  <i className="bi bi-check-lg me-2" aria-hidden="true" />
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

export default BillItemEditPage
