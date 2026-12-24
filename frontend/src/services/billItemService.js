import apiClient from './apiClient.js'

const MAX_ID = 2_147_483_647
const INT32_MIN = -2_147_483_648
const INT32_MAX = 2_147_483_647

function validateID(id, label) {
  const parsed = Number(id)
  if (!Number.isSafeInteger(parsed) || parsed < 1 || parsed > MAX_ID) {
    throw new Error(`${label} must be a positive 32-bit integer.`)
  }
  return parsed
}

function assertEnvelope(response, resource) {
  const body = response.data
  if (body?.success !== true || !Object.hasOwn(body, 'data')) {
    throw new Error(`The ${resource} API returned an unexpected response.`)
  }
  return body
}

function validateItem(item) {
  if (
    !item ||
    !Number.isSafeInteger(item.item_id) ||
    item.item_id < 1 ||
    item.item_id > MAX_ID ||
    !Number.isInteger(item.bill_id) ||
    item.bill_id < INT32_MIN ||
    item.bill_id > INT32_MAX ||
    typeof item.name !== 'string' ||
    (item.rate !== null &&
      (!Number.isInteger(item.rate) || item.rate < 0 || item.rate > INT32_MAX)) ||
    (item.unit !== null &&
      (typeof item.unit !== 'number' ||
        !Number.isFinite(item.unit) ||
        item.unit <= 0 ||
        item.unit > 999_999_999.999)) ||
    !Number.isInteger(item.amount) ||
    item.amount < INT32_MIN ||
    item.amount > INT32_MAX ||
    (item.date !== null && typeof item.date !== 'string')
  ) {
    throw new Error('The bill items API returned an unexpected item record.')
  }
  return item
}

export async function fetchBillItems(billID, { signal } = {}) {
  const id = validateID(billID, 'Bill ID')
  const response = await apiClient.get(`/bills/${id}/items`, { signal })
  const body = assertEnvelope(response, 'bill items')
  if (!Array.isArray(body.data)) {
    throw new Error('The bill items API returned an unexpected item list.')
  }
  const items = body.data.map(validateItem)
  if (items.some((item) => item.bill_id !== id)) {
    throw new Error('The bill items API returned an item for a different bill.')
  }
  if (new Set(items.map((item) => item.item_id)).size !== items.length) {
    throw new Error('The bill items API returned duplicate items.')
  }
  return items
}

export async function fetchBillItem(itemID, { signal } = {}) {
  const id = validateID(itemID, 'Bill item ID')
  const response = await apiClient.get(`/bill-items/${id}`, { signal })
  return validateItem(assertEnvelope(response, 'bill item detail').data)
}

export async function createBillItems(billID, items) {
  const id = validateID(billID, 'Bill ID')
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error('Add at least one item before saving.')
  }
  const response = await apiClient.post(`/bills/${id}/items`, { items })
  const body = assertEnvelope(response, 'create bill items')
  if (!Array.isArray(body.data)) {
    throw new Error('The create bill items API returned an unexpected response.')
  }
  const createdItems = body.data.map(validateItem)
  if (createdItems.length !== items.length) {
    throw new Error('The create bill items API returned an unexpected item count.')
  }
  if (createdItems.some((item) => item.bill_id !== id)) {
    throw new Error('The create bill items API returned an item for a different bill.')
  }
  if (new Set(createdItems.map((item) => item.item_id)).size !== createdItems.length) {
    throw new Error('The create bill items API returned duplicate items.')
  }
  return { message: body.message, items: createdItems }
}

export async function updateBillItem(itemID, payload) {
  const id = validateID(itemID, 'Bill item ID')
  const response = await apiClient.patch(`/bill-items/${id}`, payload)
  return validateItem(assertEnvelope(response, 'update bill item').data)
}

export function getBillItemErrorMessage(error) {
  if (error.response?.status === 401) {
    return 'Your session has expired. Sign in again to continue.'
  }
  if (!error.response) {
    return error.message || 'Could not connect to the billing service.'
  }
  return (
    error.response.data?.message ||
    error.message ||
    'The bill item request could not be completed.'
  )
}
