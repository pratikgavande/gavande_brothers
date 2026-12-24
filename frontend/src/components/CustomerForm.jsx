import { useState } from 'react'
import { validateCustomerForm } from './customerFormUtils.js'

const editableFields = [
  {
    name: 'name',
    label: 'Customer Name',
    placeholder: 'Enter customer name',
    icon: 'person',
    required: true,
    maxLength: 250,
  },
  {
    name: 'mobile',
    label: 'Mobile Number',
    placeholder: 'Enter mobile number',
    icon: 'telephone-fill',
    required: true,
    maxLength: 250,
  },
  {
    name: 'gst_no',
    label: 'GST Number',
    placeholder: 'Enter GST number (optional)',
    icon: 'file-earmark-text',
    maxLength: 250,
  },
  {
    name: 'email',
    label: 'Email Address',
    placeholder: 'Enter email address (optional)',
    icon: 'envelope',
    maxLength: 250,
    type: 'email',
  },
]

function CustomerForm({
  initialValues,
  mode,
  isSubmitting,
  errorMessage,
  onCancel,
  onSubmit,
}) {
  const [values, setValues] = useState(initialValues)
  const [validationMessage, setValidationMessage] = useState('')
  const isCreate = mode === 'create'

  function updateField(event) {
    const { name, value } = event.target
    setValues((current) => ({ ...current, [name]: value }))
    setValidationMessage('')
  }

  function handleSubmit(event) {
    event.preventDefault()
    const message = validateCustomerForm(values)
    if (message) {
      setValidationMessage(message)
      return
    }
    setValidationMessage('')
    onSubmit(values)
  }

  return (
    <form onSubmit={handleSubmit} noValidate>
      {(validationMessage || errorMessage) && (
        <div className="alert alert-danger" role="alert">
          {validationMessage || errorMessage}
        </div>
      )}

      <div className="row g-3 customer-form-fields">
        {editableFields.map((field) => (
          <div className="col-12 col-md-6" key={field.name}>
            <label className="form-label" htmlFor={`customer-${field.name}`}>
              {field.label}
              {(field.required || field.name === 'gst_no' || field.name === 'email') && (
                <span className="text-danger ms-1">*</span>
              )}
            </label>
            <div className="customer-form-input-wrap">
              <span aria-hidden="true" className="customer-form-input-icon">
                <i className={`bi bi-${field.icon}`} />
              </span>
              <input
                autoComplete={field.name === 'email' ? 'email' : 'off'}
                className="form-control customer-form-control"
                id={`customer-${field.name}`}
                maxLength={field.maxLength}
                name={field.name}
                onChange={updateField}
                placeholder={field.placeholder}
                required={field.required}
                type={field.type ?? 'text'}
                value={values[field.name]}
              />
            </div>
          </div>
        ))}

        <div className="col-12">
          <label className="form-label" htmlFor="customer-address">
            Address <span className="text-danger">*</span> (may be blank)
          </label>
          <div className="customer-form-input-wrap customer-form-address-wrap">
            <span aria-hidden="true" className="customer-form-input-icon">
              <i className="bi bi-geo-alt" />
            </span>
            <textarea
              className="form-control customer-form-control"
              id="customer-address"
              name="address"
              onChange={updateField}
              placeholder="Enter customer address..."
              rows={2}
              value={values.address}
            />
          </div>
        </div>

      </div>

      <div className="customer-form-footer d-flex flex-wrap justify-content-end gap-2 mt-4">
        <button
          className="btn btn-outline-secondary customer-secondary-button"
          disabled={isSubmitting}
          onClick={onCancel}
          type="button"
        >
          Cancel
        </button>
        <button className="btn customer-primary-button" disabled={isSubmitting} type="submit">
          {isSubmitting ? (
            <>
              <span className="spinner-border spinner-border-sm me-2" aria-hidden="true" />
              Saving...
            </>
          ) : (
            <>
              <i className={`bi ${isCreate ? 'bi-person-plus-fill' : 'bi-check2'} me-2`} aria-hidden="true" />
              {isCreate ? 'Create Customer' : 'Save Changes'}
            </>
          )}
        </button>
      </div>
    </form>
  )
}

export default CustomerForm
