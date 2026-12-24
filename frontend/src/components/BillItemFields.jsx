import { calculateBillItemAmount } from './billItemFormUtils.js'

function BillItemFields({ values, onChange, errors = {}, idPrefix, variant }) {
  const fields = [
    { name: 'name', label: 'Item name', type: 'text', placeholder: 'Name', icon: 'bi-file-earmark-text' },
    { name: 'rate', label: 'Rate', type: 'number', step: '1', min: '0', placeholder: 'Rate', icon: 'bi-currency-rupee' },
    { name: 'unit', label: 'Quantity', type: 'number', step: '0.001', min: '0.001', placeholder: 'Quantity', icon: 'bi-box' },
    { name: 'amount', label: 'Calculated amount', type: 'number', readOnly: true, icon: 'bi-calculator' },
    { name: 'date', label: 'Date (optional)', type: 'date', placeholder: 'Date text', icon: 'bi-calendar3' },
  ]
  let calculatedAmount = ''
  try {
    calculatedAmount = calculateBillItemAmount(values)
  } catch {
    calculatedAmount = ''
  }
  if (calculatedAmount === '' && values.rate === '' && values.unit === '') {
    calculatedAmount = values.amount ?? ''
  }

  return (
    <div className="row g-3">
      {fields.map((field) => {
        const inputID = `${idPrefix}-${field.name}`
        const isLegacyDate = field.name === 'date' &&
          Boolean(values.date) &&
          !/^\d{4}-\d{2}-\d{2}$/.test(values.date)
        return (
          <div className={`col-md-6${variant === 'edit' ? ' bill-item-edit-field' : ''}${errors[field.name] ? ' has-error' : ''}`} key={field.name}>
            <label className="form-label" htmlFor={inputID}>
              {field.label}
            </label>
            <div className={variant === 'edit' ? 'bill-item-edit-control' : undefined}>
              {variant === 'edit' && (
                <span aria-hidden="true" className="bill-item-edit-field-icon">
                  <i className={`bi ${field.icon}`} />
                </span>
              )}
              <input
                className={`form-control${errors[field.name] ? ' is-invalid' : ''}`}
                id={inputID}
                name={field.name}
                type={isLegacyDate ? 'text' : field.type}
                step={field.step}
                min={field.min}
                readOnly={field.readOnly}
                value={field.name === 'amount' ? calculatedAmount : values[field.name]}
                placeholder={field.placeholder}
                aria-invalid={Boolean(errors[field.name])}
                onChange={field.readOnly ? undefined : (event) => onChange(field.name, event.target.value)}
              />
            </div>
            {errors[field.name] && (
              <div className="invalid-feedback">{errors[field.name]}</div>
            )}
          </div>
        )
      })}
      <div className="col-12">
        <p className="bill-item-form-note mb-0">
          Amount is calculated from rate × quantity and rounded to the nearest whole rupee.
        </p>
      </div>
    </div>
  )
}

export default BillItemFields
