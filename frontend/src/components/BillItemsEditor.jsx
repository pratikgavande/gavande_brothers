import { calculateBillItemAmount } from './billItemFormUtils.js'

function BillItemsEditor({
  items,
  fieldErrors,
  onChange,
  onAdd,
  onRemove,
  disabled,
}) {
  function renderInput(item, index, field, label, type = 'text', step, min) {
    const error = fieldErrors[`items.${index}.${field}`]
    const id = `bill-item-${item.rowKey}-${field}`
    return (
      <>
        <input
          aria-describedby={error ? `${id}-error` : undefined}
          aria-invalid={Boolean(error)}
          className={`form-control customer-form-control bill-item-input${error ? ' is-invalid' : ''}`}
          id={id}
          onChange={(event) => onChange(item.rowKey, field, event.target.value)}
          min={min}
          type={type}
          step={step}
          value={item[field]}
          disabled={disabled}
          aria-label={`${label} for item ${index + 1}`}
        />
        {error && (
          <div className="invalid-feedback d-block" id={`${id}-error`}>
            {error}
          </div>
        )}
      </>
    )
  }

  function renderAmount(item, index) {
    const error = fieldErrors[`items.${index}.amount`]
    const id = `bill-item-${item.rowKey}-amount`
    let amount = ''
    try {
      amount = calculateBillItemAmount(item)
    } catch {
      amount = ''
    }
    return (
      <>
        <input
          aria-describedby={error ? `${id}-error` : undefined}
          aria-invalid={Boolean(error)}
          aria-label={`Calculated amount for item ${index + 1}`}
          className={`form-control customer-form-control bill-item-input${error ? ' is-invalid' : ''}`}
          id={id}
          readOnly
          type="number"
          value={amount}
        />
        {error && (
          <div className="invalid-feedback d-block" id={`${id}-error`}>
            {error}
          </div>
        )}
      </>
    )
  }

  return (
    <div className="bill-item-editor">
      <div className="table-responsive bill-item-editor-scroll">
        <table className="table bill-item-editor-table">
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">Item / Description</th>
              <th scope="col">Rate</th>
              <th scope="col">Unit</th>
              <th scope="col">Amount</th>
              <th scope="col">Action</th>
            </tr>
          </thead>
          <tbody>
            {items.map((item, index) => (
              <tr key={item.rowKey}>
                <td>{renderInput(item, index, 'date', 'Date', 'date')}</td>
                <td>
                  {renderInput(item, index, 'name', 'Item description')}
                </td>
                <td>{renderInput(item, index, 'rate', 'Rate', 'number', '1', '0')}</td>
                <td>{renderInput(item, index, 'unit', 'Unit', 'number', '0.001', '0.001')}</td>
                <td>{renderAmount(item, index)}</td>
                <td className="bill-item-action-cell">
                  <button
                    aria-label={`Remove item ${index + 1}`}
                    className="btn btn-sm btn-outline-danger bill-item-remove-button"
                    disabled={disabled || Boolean(item.item_id)}
                    onClick={() => onRemove(item.rowKey)}
                    type="button"
                    title={item.item_id ? 'Removing saved items is not supported' : 'Remove this item'}
                  >
                    <i className="bi bi-trash3" aria-hidden="true" />
                  </button>
                </td>
              </tr>
            ))}
            {items.length === 0 && (
              <tr>
                <td className="bill-item-empty-row" colSpan="6">
                  No bill items. Add an item before saving this bill.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="bill-item-editor-actions">
        <button
          className="btn btn-outline-secondary"
          disabled={disabled}
          onClick={onAdd}
          type="button"
        >
          <i className="bi bi-plus-lg me-2" aria-hidden="true" />
          Add Another Item
        </button>
      </div>
    </div>
  )
}

export default BillItemsEditor
