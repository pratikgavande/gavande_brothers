import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import CustomerForm from '../components/CustomerForm.jsx'
import {
  customerToForm,
  emptyCustomerForm,
  validateCustomerForm,
} from '../components/customerFormUtils.js'
import {
  createCustomer,
  fetchCustomer,
  getCustomerErrorMessage,
  updateCustomer,
} from '../services/customerService.js'
import './CustomerPages.css'

const EDITABLE_FIELDS = ['name', 'mobile', 'gst_no', 'email', 'address']

function isValidCustomerID(value) {
  const id = Number(value)
  return Number.isSafeInteger(id) && id > 0 && id <= 2_147_483_647
}

function CustomerFormPage({ mode }) {
  const isCreate = mode === 'create'
  const { id } = useParams()
  const navigate = useNavigate()
  const [initialValues, setInitialValues] = useState(null)
  const [isLoading, setIsLoading] = useState(!isCreate)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState('')

  useEffect(() => {
    if (isCreate) return undefined

    const controller = new AbortController()
    if (!isValidCustomerID(id)) {
      return () => controller.abort()
    }

    fetchCustomer(id, { signal: controller.signal })
      .then((customer) => {
        if (!controller.signal.aborted) setInitialValues(customerToForm(customer))
      })
      .catch((error) => {
        if (!controller.signal.aborted) setErrorMessage(getCustomerErrorMessage(error))
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false)
      })

    return () => controller.abort()
  }, [id, isCreate])

  async function handleSubmit(values) {
    setErrorMessage('')
    setIsSubmitting(true)
    try {
      if (isCreate) {
        const created = await createCustomer({
          name: values.name.trim(),
          mobile: values.mobile.trim(),
          gst_no: values.gst_no,
          email: values.email,
          address: values.address,
        })
        navigate('/customers', {
          replace: true,
          state: { notice: `Customer "${created.name}" created successfully.` },
        })
        return
      }

      const validationMessage = validateCustomerForm(values)
      if (validationMessage) {
        setErrorMessage(validationMessage)
        return
      }

      const updates = {}
      for (const field of EDITABLE_FIELDS) {
        if (values[field] !== initialValues[field]) {
          updates[field] = field === 'name' || field === 'mobile'
            ? values[field].trim()
            : values[field]
        }
      }
      if (Object.keys(updates).length === 0) {
        setErrorMessage('No changes to save.')
        return
      }

      const updated = await updateCustomer(id, updates)
      setInitialValues(customerToForm(updated))
      navigate(`/customers/${updated.customer_id}`, {
        replace: true,
        state: { notice: 'Customer updated successfully.' },
      })
    } catch (error) {
      setErrorMessage(
        getCustomerErrorMessage(error, {
          operation: isCreate ? 'create' : 'update',
          customerID: id,
        }),
      )
    } finally {
      setIsSubmitting(false)
    }
  }

  const title = isCreate ? 'Add New Customer' : 'Edit Customer'

  if (!isCreate && !isValidCustomerID(id)) {
    return (
      <section className="customer-page">
        <div className="customer-state-panel customer-page-card" role="alert">
          <span className="customer-state-icon error">
            <i className="bi bi-exclamation-circle" aria-hidden="true" />
          </span>
          <h3>Invalid customer reference</h3>
          <p>The customer reference is not valid.</p>
        </div>
      </section>
    )
  }

  return (
    <section className="customer-page customer-form-page">
      <div className="customer-form-page-heading">
        <div className="customer-form-heading-copy">
          <h1 className="page-title mb-2">{title}</h1>
          <p className="customer-page-subtitle mb-0">
            {isCreate
              ? 'Enter the customer details to add them to your system.'
              : 'Update the customer details in your system.'}
          </p>
        </div>
        <div aria-hidden="true" className="customer-form-illustration">
          <i className="bi bi-person-fill customer-form-person-dark" />
          <i className="bi bi-person-fill customer-form-person-gold" />
          <span className="customer-form-illustration-add">
            <i className="bi bi-plus-lg" />
          </span>
        </div>
      </div>

      <div className="customer-form-card">
        {isLoading ? (
          <div className="customer-state-panel" role="status">
            <span className="spinner-border text-secondary mb-3" aria-hidden="true" />
            <h3>Loading customer details</h3>
            <p>Please wait while the existing record is retrieved.</p>
          </div>
        ) : !isCreate && !initialValues ? (
          <div className="customer-state-panel" role="alert">
            <span className="customer-state-icon error">
              <i className="bi bi-exclamation-circle" aria-hidden="true" />
            </span>
            <h3>Customer could not be loaded</h3>
            <p>{errorMessage}</p>
          </div>
        ) : (
          <>
            <div className="customer-form-card-heading customer-form-section-heading">
              <span className="customer-form-section-icon" aria-hidden="true">
                <i className="bi bi-person-fill-add" />
                <span>Customer Information</span>
              </span>
              <span aria-hidden="true" className="customer-form-section-divider" />
            </div>
            <CustomerForm
              errorMessage={errorMessage}
              initialValues={initialValues ?? emptyCustomerForm()}
              isSubmitting={isSubmitting}
              mode={mode}
              onCancel={() => navigate(isCreate ? '/customers' : `/customers/${id}`)}
              onSubmit={handleSubmit}
            />
          </>
        )}
      </div>
    </section>
  )
}

export default CustomerFormPage
