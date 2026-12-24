import {
  calculateBillItemAmount,
  buildCreateBillItem,
  getBillItemErrors,
} from './billItemFormUtils.js'

import { todayDateInputValue } from '../services/accountingFormat.js'

const INT32_MAX = 2_147_483_647
const DEFAULT_GST_STATUS = 0

export const BILL_EDITABLE_FIELDS = [
  'date',
  'engineers_name',
  'site_name',
  'location',
]

export function emptyBillForm() {
  return {
    customer_id: '',
    date: todayDateInputValue(),
    gst_status: '',
    include_cgst_sgst: false,
    engineers_name: '',
    site_name: '',
    location: '',
  }
}

function toLocalDateTime(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const offset = date.getTimezoneOffset() * 60_000
  return new Date(date.getTime() - offset).toISOString().slice(0, 16)
}

export function billToForm(bill) {
  return {
    bill_no: String(bill.bill_no),
    customer_id: String(bill.customer_id),
    date: toLocalDateTime(bill.date),
    gst_status: String(bill.gst_status),
    amount: String(bill.amount),
    engineers_name: bill.engineers_name,
    site_name: bill.site_name,
    location: bill.location,
    item_count: String(bill.item_count),
  }
}

function parseInteger(value, label, min, max) {
  if (!/^-?\d+$/.test(value)) {
    throw new Error(`${label} must be a whole number.`)
  }
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed) || parsed < min || parsed > max) {
    throw new Error(`${label} must be between ${min} and ${max}.`)
  }
  return parsed
}

function parseDate(value) {
  if (!value) throw new Error('Bill date is required.')
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) {
    throw new Error('Enter a valid bill date and time.')
  }
  return date.toISOString()
}

function captureError(errors, field, callback) {
  try {
    callback()
  } catch (error) {
    errors[field] = error.message
  }
}

export function calculateBillItemsTotal(items = [], includeCGSTSGST = false) {
  const subtotal = items.reduce((total, item) => {
    try {
      const amount = calculateBillItemAmount(item)
      return amount === '' ? total : total + amount
    } catch {
      return total
    }
  }, 0)
  if (!includeCGSTSGST) return subtotal
  const taxAmount = Math.floor((subtotal * 9 + 50) / 100)
  return subtotal + taxAmount * 2
}

export function getCreateBillErrors(values, customers, items = []) {
  const errors = {}
  captureError(errors, 'customer_id', () => {
    const customerID = parseInteger(values.customer_id, 'Customer', 1, INT32_MAX)
    if (!customers.some((customer) => customer.customer_id === customerID)) {
      throw new Error('Select a customer from the existing customer list.')
    }
  })
  captureError(errors, 'date', () => parseDate(values.date))
  if (!items.length) {
    errors.items = 'Add at least one bill item.'
  }
  items.forEach((item, index) => {
    for (const [field, message] of Object.entries(getBillItemErrors(item))) {
      errors[`items.${index}.${field}`] = message
    }
  })
  const itemsAreValid =
    items.length > 0 &&
    !Object.keys(errors).some((field) => field.startsWith('items.'))
  const total = calculateBillItemsTotal(items, values.include_cgst_sgst)
  if (itemsAreValid) {
    if (total < 0 || total > INT32_MAX) {
      errors.items = `The item total must be between 0 and ${INT32_MAX}.`
    }
  }
  return errors
}

export function createBillPayload(values, customers, items = []) {
  const errors = getCreateBillErrors(values, customers, items)
  if (Object.keys(errors).length) throw new Error(Object.values(errors)[0])
  return {
    customer_id: Number(values.customer_id),
    date: parseDate(values.date),
    gst_status: DEFAULT_GST_STATUS,
    include_cgst_sgst: Boolean(values.include_cgst_sgst),
    engineers_name: values.engineers_name,
    site_name: values.site_name,
    location: values.location,
    items: items.map(buildCreateBillItem),
  }
}

function parseEditableValue(field, value) {
  if (field === 'date') return parseDate(value)
  return value
}

export function billPatchFromForm(values, initialValues, allowEmpty = false) {
  const patch = {}
  for (const field of BILL_EDITABLE_FIELDS) {
    if (values[field] !== initialValues[field]) {
      patch[field] = parseEditableValue(field, values[field])
    }
  }
  if (!allowEmpty && Object.keys(patch).length === 0) {
    throw new Error('No changes to save.')
  }
  return patch
}

export function getBillPatchErrors(values, initialValues) {
  const errors = {}
  for (const field of BILL_EDITABLE_FIELDS) {
    if (values[field] !== initialValues[field]) {
      captureError(errors, field, () => parseEditableValue(field, values[field]))
    }
  }
  return errors
}
