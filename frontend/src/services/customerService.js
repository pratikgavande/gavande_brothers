import apiClient from './apiClient.js'

const PAGE_LIMIT = 10
const MAX_CUSTOMER_ID = 2_147_483_647

export function getCustomerErrorMessage(error, { operation = 'load', customerID } = {}) {
  if (error.response?.status === 401) {
    return 'Your session has expired. Sign in again to continue.'
  }
  if (error.response?.status === 404) {
    const id = customerID ?? error.config?.url?.match(/\/customers\/(\d+)$/)?.[1]
    if (operation === 'update') {
      return `The API could not find customer${id ? ` #${id}` : ''} while updating it. Verify the customer_id shown in the customer list and that the backend is connected to the database containing that record.`
    }
    return `The API could not find customer${id ? ` #${id}` : ''} while loading its details. Verify the customer_id shown in the customer list and that the backend is connected to the database containing that record.`
  }
  if (!error.response) {
    return 'Could not connect to the server. Check that the backend is running and try again.'
  }
  return (
    error.response.data?.message ||
    error.message ||
    'The customer request could not be completed.'
  )
}

function assertEnvelope(response, resource, hasPagination = false) {
  const body = response.data
  if (
    body?.success !== true ||
    !Array.isArray(body.data) && hasPagination ||
    hasPagination &&
      (!Number.isSafeInteger(body.pagination?.page) ||
        !Number.isSafeInteger(body.pagination?.limit) ||
        !Number.isSafeInteger(body.pagination?.total))
  ) {
    throw new Error(`The ${resource} API returned an unexpected response.`)
  }
  return body
}

function validateCustomer(customer) {
  if (
    !customer ||
    !Number.isSafeInteger(customer.customer_id) ||
    customer.customer_id < 1 ||
    customer.customer_id > MAX_CUSTOMER_ID ||
    !['name', 'mobile', 'gst_no', 'email', 'address'].every(
      (field) => typeof customer[field] === 'string',
    ) ||
    !Number.isInteger(customer.status) ||
    customer.status < -128 ||
    customer.status > 127
  ) {
    throw new Error('The customer API returned an unexpected customer record.')
  }
  return customer
}

function validateCustomerList(response, expectedPage) {
  const body = assertEnvelope(response, 'customer list', true)
  const { page, limit, total } = body.pagination
  if (
    page !== expectedPage ||
    limit !== PAGE_LIMIT ||
    total < 0 ||
    body.data.length !== Math.max(0, Math.min(limit, total - (page - 1) * limit))
  ) {
    throw new Error('The customer API returned invalid pagination information.')
  }
  const customers = body.data.map(validateCustomer)
  const ids = new Set(customers.map((customer) => customer.customer_id))
  if (ids.size !== customers.length) {
    throw new Error('The customer API returned duplicate customer records.')
  }
  return { customers, pagination: body.pagination }
}

function validatePayload(payload, { partial = false } = {}) {
  const required = ['name', 'mobile', 'gst_no', 'email', 'address', 'status']
  const allowed = new Set(partial ? required.slice(0, 5) : required)
  const keys = Object.keys(payload)
  if (
    keys.length === 0 ||
    keys.some((key) => !allowed.has(key)) ||
    (!partial && required.some((key) => !Object.hasOwn(payload, key)))
  ) {
    throw new Error('The customer request contains missing or unsupported fields.')
  }
  for (const field of ['name', 'mobile', 'gst_no', 'email', 'address']) {
    if (Object.hasOwn(payload, field) && typeof payload[field] !== 'string') {
      throw new Error(`${field} must be a string.`)
    }
    if (
      Object.hasOwn(payload, field) &&
      field !== 'address' &&
      payload[field].length > 250
    ) {
      throw new Error(`${field} must not exceed 250 characters.`)
    }
  }
  if (
    Object.hasOwn(payload, 'name') &&
    payload.name.trim() === ''
  ) {
    throw new Error('name must not be blank.')
  }
  if (
    Object.hasOwn(payload, 'mobile') &&
    payload.mobile.trim() === ''
  ) {
    throw new Error('mobile must not be blank.')
  }
  if (
    (!partial || Object.hasOwn(payload, 'status')) &&
    (!Number.isInteger(payload.status) || payload.status < -128 || payload.status > 127)
  ) {
    throw new Error('status must be an integer from -128 to 127.')
  }
}

export async function fetchCustomers({ page = 1, search = '', signal } = {}) {
  if (!Number.isSafeInteger(page) || page < 1) {
    throw new Error('page must be a positive integer.')
  }
  const response = await apiClient.get('/customers', {
    params: { page, limit: PAGE_LIMIT, ...(search ? { search } : {}) },
    signal,
  })
  return validateCustomerList(response, page)
}

export async function fetchCustomer(id, { signal } = {}) {
  const customerID = Number(id)
  if (
    !Number.isSafeInteger(customerID) ||
    customerID < 1 ||
    customerID > MAX_CUSTOMER_ID
  ) {
    throw new Error('Customer ID must be a positive 32-bit integer.')
  }
  const response = await apiClient.get(`/customers/${customerID}`, { signal })
  const body = assertEnvelope(response, 'customer detail')
  return validateCustomer(body.data)
}

export async function fetchCustomerBills(customerID, { signal } = {}) {
  const id = Number(customerID)
  if (!Number.isSafeInteger(id) || id < 1 || id > MAX_CUSTOMER_ID) {
    throw new Error('Customer ID must be a positive 32-bit integer.')
  }
  const response = await apiClient.get('/bills', {
    params: { page: 1, limit: 5, customerId: id },
    signal,
  })
  const body = assertEnvelope(response, 'customer bill list', true)
  const { page, limit, total } = body.pagination
  if (
    page !== 1 ||
    limit !== 5 ||
    total < 0 ||
    body.data.length !== Math.min(5, total)
  ) {
    throw new Error('The customer bill API returned invalid pagination information.')
  }
  for (const bill of body.data) {
    if (
      bill.customer_id !== id ||
      !Number.isSafeInteger(bill.bill_id) ||
      !Number.isSafeInteger(bill.bill_no) ||
      !Number.isInteger(bill.amount) ||
      !Number.isInteger(bill.amount_pending) ||
      typeof bill.date !== 'string' ||
      Number.isNaN(Date.parse(bill.date))
    ) {
      throw new Error('The customer bill API returned an unexpected bill record.')
    }
  }
  if (new Set(body.data.map((bill) => bill.bill_id)).size !== body.data.length) {
    throw new Error('The customer bill API returned duplicate bill records.')
  }
  return { bills: body.data, total }
}

export async function createCustomer(payload) {
  validatePayload(payload)
  const response = await apiClient.post('/customers', payload)
  const body = assertEnvelope(response, 'create customer')
  return validateCustomer(body.data)
}

export async function updateCustomer(id, payload) {
  validatePayload(payload, { partial: true })
  const customerID = Number(id)
  if (
    !Number.isSafeInteger(customerID) ||
    customerID < 1 ||
    customerID > MAX_CUSTOMER_ID
  ) {
    throw new Error('Customer ID must be a positive 32-bit integer.')
  }
  const response = await apiClient.patch(`/customers/${customerID}`, payload)
  const body = assertEnvelope(response, 'update customer')
  return validateCustomer(body.data)
}
