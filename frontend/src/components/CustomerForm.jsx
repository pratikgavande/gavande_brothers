import { useState } from 'react'
import { validateCustomerForm } from './customerFormUtils.js'

const editableFields = [
  { name: 'name', label: 'Customer name', required: true, maxLength: 250 },
  { name: 'mobile', label: 'Mobile number', required: true, maxLength: 250 },
  {
    name: 'gst_no',
    label: 'GST number',
    maxLength: 250,
    requiredInRequest: true,
    hint: 'Required field; leave blank if unavailable.',
  },
  {
    name: 'email',
    label: 'Email address',
    maxLength: 250,
    requiredInRequest: true,
    type: 'email',
    hint: 'Required field; leave blank if unavailable.',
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
    const message = validateCustomerForm(values, { includeStatus: isCreate })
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

      <div className="row g-3">
        {editableFields.map((field) => (
          <div className="col-12 col-md-6" key={field.name}>
            <label className="form-label" htmlFor={`customer-${field.name}`}>
              {field.label}
              {(field.required || (isCreate && field.requiredInRequest)) && (
                <span className="text-danger ms-1">*</span>
              )}
            </label>
            <input
              autoComplete={field.name === 'email' ? 'email' : 'off'}
              className="form-control customer-form-control"
              id={`customer-${field.name}`}
              maxLength={field.maxLength}
              name={field.name}
              onChange={updateField}
              required={field.required}
              type={field.type ?? 'text'}
              value={values[field.name]}
            />
            {field.name === 'mobile' && (
              <div className="form-text">Use the mobile number format your business uses.</div>
            )}
            {field.hint && <div className="form-text">{field.hint}</div>}
          </div>
        ))}

        <div className="col-12">
          <label className="form-label" htmlFor="customer-address">
            Address
            {isCreate && <span className="text-danger ms-1">*</span>}{' '}
            <span className="text-muted fw-normal">(may be blank)</span>
          </label>
          <textarea
            className="form-control customer-form-control"
            id="customer-address"
            name="address"
            onChange={updateField}
            rows={3}
            value={values.address}
          />
        </div>

        {isCreate && (
          <div className="col-12 col-md-6">
            <label className="form-label" htmlFor="customer-status">
              Status <span className="text-danger ms-1">*</span>
            </label>
            <input
              className="form-control customer-form-control"
              id="customer-status"
              max={127}
              min={-128}
              name="status"
              onChange={updateField}
              required
              step="1"
              type="number"
              value={values.status}
            />
            <div className="form-text">
              Stored numeric status (-128 to 127); status meanings are defined by the backend data.
            </div>
          </div>
        )}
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
              <i className={`bi ${isCreate ? 'bi-person-plus' : 'bi-check2'} me-2`} aria-hidden="true" />
              {isCreate ? 'Create customer' : 'Save changes'}
            </>
          )}
        </button>
      </div>
    </form>
  )
}

export default CustomerForm
