import apiClient from './apiClient.js'
import { fetchCustomers } from './customerService.js'

const BILL_PAGE_LIMIT = 100
const CUSTOMER_PAGE_LIMIT = 10
const MAX_ID = 2_147_483_647
const INT32_MIN = -2_147_483_648
const INT32_MAX = 2_147_483_647
const INT8_MIN = -128
const INT8_MAX = 127
function assertEnvelope(response, resource) {
  const body = response.data
  if (body?.success !== true || !body.data) {
    throw new Error(`The ${resource} API returned an unexpected response.`)
  }
  return body
}

function validateBill(bill) {
  const billNumberIsValid =
    typeof bill?.bill_no === 'string' &&
    bill.bill_no.length > 0 &&
    bill.bill_no.length <= 20
  const validID = (value) =>
    Number.isSafeInteger(value) && value > 0 && value <= MAX_ID
  const validCustomerID = (value) =>
    Number.isInteger(value) && value >= INT32_MIN && value <= INT32_MAX
  const validTinyInt = (value) =>
    Number.isInteger(value) && value >= INT8_MIN && value <= INT8_MAX
  const validInt32 = (value) =>
    Number.isInteger(value) && value >= INT32_MIN && value <= INT32_MAX
  const invalidField = !bill
    ? 'record'
    : !validID(bill.bill_id)
      ? 'bill_id'
      : !billNumberIsValid
        ? 'bill_no'
        : !validCustomerID(bill.customer_id)
          ? 'customer_id'
          : typeof bill.date !== 'string' || Number.isNaN(Date.parse(bill.date))
            ? 'date'
            : !validTinyInt(bill.gst_status)
              ? 'gst_status'
              : !validInt32(bill.gst_amount)
                ? 'gst_amount'
                : !validInt32(bill.amount)
                  ? 'amount'
                  : typeof bill.engineers_name !== 'string'
                    ? 'engineers_name'
                    : typeof bill.site_name !== 'string'
                      ? 'site_name'
                      : typeof bill.location !== 'string'
                        ? 'location'
                        : !validInt32(bill.item_count)
                          ? 'item_count'
                          : null
  if (invalidField) {
    if (invalidField === 'bill_id' || invalidField === 'customer_id') {
      throw new Error('The bill API returned an unexpected bill record.')
    }
    throw new Error(`The bill API returned an invalid "${invalidField}" field.`)
  }
  return bill
}

function validateCreatedBill(bill) {
  const record = validateBill(bill)
  if (!Array.isArray(record.items) || record.items.length === 0) {
    throw new Error('The bill creation API returned no saved items.')
  }
  const seenItemIDs = new Set()
  for (const item of record.items) {
    const validID =
      Number.isSafeInteger(item?.item_id) && item.item_id > 0 && item.item_id <= MAX_ID
    if (
      !validID ||
      item.bill_id !== record.bill_id ||
      typeof item.name !== 'string' ||
      !item.name.trim() ||
      item.name.length > 250 ||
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
      (item.date !== null && typeof item.date !== 'string') ||
      seenItemIDs.has(item.item_id)
    ) {
      throw new Error('The bill creation API returned an invalid saved item.')
    }
    seenItemIDs.add(item.item_id)
  }
  const itemsTotal = record.items.reduce((total, item) => total + item.amount, 0)
  const billTotal = itemsTotal + record.gst_amount
  if (
    record.item_count !== record.items.length ||
    !Number.isSafeInteger(billTotal) ||
    billTotal !== record.amount
  ) {
    throw new Error('The bill creation API returned an inconsistent item total.')
  }
  return record
}

function validatePagination(body, page, limit, expectedTotal) {
  const pagination = body?.pagination
  if (
    body?.success !== true ||
    !Array.isArray(body.data) ||
    !Number.isSafeInteger(pagination?.page) ||
    !Number.isSafeInteger(pagination?.limit) ||
    !Number.isSafeInteger(pagination?.total) ||
    pagination.page !== page ||
    pagination.limit !== limit ||
    pagination.total < 0 ||
    (expectedTotal !== undefined && pagination.total !== expectedTotal)
  ) {
    throw new Error('The bills API returned an unexpected paginated response.')
  }
  return { records: body.data, total: pagination.total }
}

export async function fetchAllBills(signal, filters = {}) {
  if (
    filters.billNo &&
    (typeof filters.billNo !== 'string' || filters.billNo.length > 20)
  ) {
    throw new Error('Bill number filter must not exceed 20 characters.')
  }
  if (filters.date && !/^\d{4}-\d{2}-\d{2}$/.test(filters.date)) {
    throw new Error('Bill date filter must use YYYY-MM-DD format.')
  }
  const bills = []
  const seenIDs = new Set()
  let total
  let page = 1

  while (total === undefined || bills.length < total) {
    const response = await apiClient.get('/bills', {
      params: {
        page,
        limit: BILL_PAGE_LIMIT,
        ...(filters.billNo ? { billNo: filters.billNo } : {}),
        ...(filters.date ? { date: filters.date } : {}),
      },
      signal,
    })
    const result = validatePagination(
      response.data,
      page,
      BILL_PAGE_LIMIT,
      total,
    )
    total = result.total
    const expectedLength = Math.min(BILL_PAGE_LIMIT, total - bills.length)
    if (result.records.length !== expectedLength) {
      throw new Error('Bill records changed while loading. Refresh and try again.')
    }

    for (const record of result.records) {
      const bill = validateBill(record)
      if (seenIDs.has(bill.bill_id)) {
        throw new Error('The bills API returned duplicate records.')
      }
      seenIDs.add(bill.bill_id)
      bills.push(bill)
    }
    page += 1
  }

  if (bills.length !== total || seenIDs.size !== total) {
    throw new Error('Could not verify the complete bill list. Refresh and try again.')
  }
  return bills
}

export async function fetchBillCount(signal) {
  const response = await apiClient.get('/bills', {
    params: { page: 1, limit: BILL_PAGE_LIMIT },
    signal,
  })
  const result = validatePagination(response.data, 1, BILL_PAGE_LIMIT)
  const expectedLength = Math.min(BILL_PAGE_LIMIT, result.total)
  if (result.records.length !== expectedLength) {
    throw new Error('The bill count API returned an incomplete first page.')
  }
  result.records.forEach(validateBill)
  return result.total
}

export async function fetchAllCustomers(signal) {
  const customers = []
  const seenIDs = new Set()
  let total
  let page = 1

  while (total === undefined || customers.length < total) {
    const result = await fetchCustomers({ page, signal })
    const pageTotal = result.pagination.total
    if (total !== undefined && pageTotal !== total) {
      throw new Error('Customer records changed while loading. Refresh and try again.')
    }
    total = pageTotal
    const expectedLength = Math.min(CUSTOMER_PAGE_LIMIT, total - customers.length)
    if (result.customers.length !== expectedLength) {
      throw new Error('Customer records changed while loading. Refresh and try again.')
    }

    for (const customer of result.customers) {
      if (seenIDs.has(customer.customer_id)) {
        throw new Error('The customers API returned duplicate records.')
      }
      seenIDs.add(customer.customer_id)
      customers.push(customer)
    }
    page += 1
  }

  if (customers.length !== total || seenIDs.size !== total) {
    throw new Error('Could not verify the complete customer list. Refresh and try again.')
  }
  return customers
}

function validateID(id) {
  const billID = Number(id)
  if (!Number.isSafeInteger(billID) || billID < 1 || billID > MAX_ID) {
    throw new Error('Bill reference must be a valid positive integer.')
  }
  return billID
}

export async function fetchBill(id, { signal } = {}) {
  const billID = validateID(id)
  const response = await apiClient.get(`/bills/${billID}`, {
    signal,
  })
  return validateBill(assertEnvelope(response, 'bill detail').data)
}

export async function createBill(payload, idempotencyKey) {
  if (Object.prototype.hasOwnProperty.call(payload, 'bill_no')) {
    throw new Error('Bill number is generated by the backend and cannot be supplied.')
  }
  if (!Array.isArray(payload.items) || payload.items.length === 0) {
    throw new Error('At least one bill item is required.')
  }
  const response = await apiClient.post('/bills', payload, {
    headers: { 'Idempotency-Key': idempotencyKey },
  })
  return validateCreatedBill(assertEnvelope(response, 'create bill').data)
}

export async function updateBill(id, payload) {
  const billID = validateID(id)
  const response = await apiClient.patch(`/bills/${billID}`, payload)
  return validateBill(assertEnvelope(response, 'update bill').data)
}

export async function downloadBillPDF(id, billNumber) {
  const billID = validateID(id)
  try {
    const response = await apiClient.get(`/bills/${billID}/pdf`, {
      responseType: 'blob',
    })
    const contentType = response.headers['content-type']?.toLowerCase() ?? ''
    if (!contentType.includes('application/pdf') || response.data.size === 0) {
      throw new Error('The bill PDF endpoint did not return a PDF file.')
    }
    const filenameHeader = response.headers['content-disposition'] ?? ''
    const filename = filenameHeader.match(/filename="?([^";]+)"?/i)?.[1]
    return {
      blob: response.data,
      filename:
        filename ||
        `gavande-bros-bill-${String(billNumber ?? billID).replaceAll('/', '-')}.pdf`,
    }
  } catch (error) {
    if (error.response?.data instanceof Blob) {
      try {
        const body = JSON.parse(await error.response.data.text())
        if (typeof body.message === 'string') error.apiMessage = body.message
      } catch {
        // Keep the original API/network error when the response is not JSON.
      }
    }
    throw error
  }
}

export async function sendBillEmail(id) {
  const billID = validateID(id)
  const response = await apiClient.post(`/bills/${billID}/send`)
  const body = assertEnvelope(response, 'send bill')
  if (body.data.bill_id !== billID) {
    throw new Error('The email API returned an unexpected bill ID.')
  }
  return body
}

export function getBillErrorMessage(error) {
  if (error.response?.status === 401) {
    return 'Your session has expired. Sign in again to continue.'
  }
  if (!error.response) {
    return error.message || 'Could not connect to the billing service.'
  }
  return (
    error.apiMessage ||
    error.response.data?.message ||
    error.message ||
    'The bill request could not be completed.'
  )
}

export function formatBillNumber(value) {
  return String(value)
}
