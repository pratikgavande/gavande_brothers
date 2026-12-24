import { todayDateInputValue } from '../services/accountingFormat.js'

const INT32_MAX = 2_147_483_647
const UNIT_SCALE = 1000n

export function emptyBillItem() {
  return {
    name: '',
    rate: '',
    unit: '',
    amount: '',
    date: todayDateInputValue(),
  }
}

export function billItemToForm(item) {
  return {
    name: item.name,
    rate: item.rate == null ? '' : String(item.rate),
    unit: item.unit == null ? '' : Number(item.unit).toFixed(3),
    amount: String(item.amount),
    date: item.date ?? '',
  }
}

function parseRate(value) {
  if (!/^\d+$/.test(String(value))) {
    throw new Error('Rate must be a non-negative whole number.')
  }
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed > INT32_MAX) {
    throw new Error(`Rate must not exceed ${INT32_MAX}.`)
  }
  return parsed
}

function parseUnitMilli(value) {
  const text = String(value)
  if (!/^\d+(?:\.\d{1,3})?$/.test(text)) {
    throw new Error('Unit must be positive and have no more than three decimal places.')
  }
  const [whole, fraction = ''] = text.split('.')
  const milli = BigInt(whole) * UNIT_SCALE + BigInt(fraction.padEnd(3, '0') || '0')
  if (milli <= 0n || milli > 999_999_999_999n) {
    throw new Error('Unit must be positive and within the supported range.')
  }
  return milli
}

export function calculateBillItemAmount(values) {
  if (values.rate === '' || values.unit === '') return ''
  const rate = BigInt(parseRate(values.rate))
  const unitMilli = parseUnitMilli(values.unit)
  const amount = (rate * unitMilli + 500n) / UNIT_SCALE
  if (amount > BigInt(INT32_MAX)) {
    throw new Error(`Calculated amount must not exceed ${INT32_MAX}.`)
  }
  return Number(amount)
}

function captureError(errors, field, callback) {
  try {
    callback()
  } catch (error) {
    errors[field] = error.message
  }
}

function validateItem(values, { partial = false, initialValues } = {}) {
  const errors = {}
  const fields = partial
    ? ['name', 'rate', 'unit', 'date'].filter(
        (field) => values[field] !== initialValues[field],
      )
    : ['name', 'rate', 'unit']

  if (!partial || fields.includes('name')) {
    captureError(errors, 'name', () => {
      if (!values.name.trim()) throw new Error('Item name is required.')
      if (Array.from(values.name).length > 250) {
        throw new Error('Item name must not exceed 250 characters.')
      }
    })
  }
  if (!partial || fields.includes('rate') || fields.includes('unit')) {
    captureError(errors, 'rate', () => parseRate(values.rate))
    captureError(errors, 'unit', () => parseUnitMilli(values.unit))
    if (!errors.rate && !errors.unit) {
      captureError(errors, 'amount', () => calculateBillItemAmount(values))
    }
  }
  return errors
}

export function getBillItemErrors(values, options) {
  return validateItem(values, options)
}

export function buildCreateBillItem(values) {
  const errors = validateItem(values)
  if (Object.keys(errors).length) throw new Error(Object.values(errors)[0])
  return {
    name: values.name.trim(),
    rate: parseRate(values.rate),
    unit: Number(parseUnitMilli(values.unit)) / Number(UNIT_SCALE),
    date: values.date === '' ? null : values.date,
  }
}

export function buildBillItemPatch(values, initialValues) {
  const errors = validateItem(values, { partial: true, initialValues })
  if (Object.keys(errors).length) throw new Error(Object.values(errors)[0])

  const patch = {}
  for (const field of ['name', 'rate', 'unit', 'date']) {
    if (values[field] === initialValues[field]) continue
    switch (field) {
      case 'name':
        patch.name = values.name.trim()
        break
      case 'rate':
        patch.rate = parseRate(values.rate)
        break
      case 'unit':
        patch.unit = Number(parseUnitMilli(values.unit)) / Number(UNIT_SCALE)
        break
      case 'date':
        patch.date = values.date === '' ? null : values.date
        break
      default:
        break
    }
  }
  if (Object.keys(patch).length === 0) {
    throw new Error('No changes to save.')
  }
  return patch
}
