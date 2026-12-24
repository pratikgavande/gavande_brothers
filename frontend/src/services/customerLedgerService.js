import apiClient from './apiClient.js'
import {
  customerLedgerEntryAmounts,
  customerLedgerSummaryAmounts,
  formatLedgerCellAmount,
  formatCustomerMoney,
} from './customerLedgerFormat.js'

const PAYMENT_LIMIT = 25
const LEDGER_LIMIT = 50
const MAX_CUSTOMER_ID = 2_147_483_647
const MONEY_PATTERN = /^-?\d+\.\d{2}$/
const RECEIPT_PATTERN = /^REC\/\d{6,}$/

function assertEnvelope(response, resource) {
  const body = response.data
  if (body?.success !== true || body.data === undefined || body.data === null) {
    throw new Error(`The ${resource} API returned an unexpected response.`)
  }
  return body
}

function validateCustomerID(value) {
  const id = Number(value)
  if (!Number.isSafeInteger(id) || id < 1 || id > MAX_CUSTOMER_ID) {
    throw new Error('Customer reference is invalid.')
  }
  return id
}

function validateMoney(value, field) {
  if (typeof value !== 'string' || !MONEY_PATTERN.test(value)) {
    throw new Error(`The customer finance API returned an invalid "${field}" amount.`)
  }
}

function validatePagination(body, page, limit) {
  const pagination = body?.pagination
  if (
    body?.success !== true ||
    !Array.isArray(body.data) ||
    pagination?.page !== page ||
    pagination?.limit !== limit ||
    !Number.isSafeInteger(pagination?.total) ||
    pagination.total < 0
  ) {
    throw new Error('The customer finance API returned an unexpected paginated response.')
  }
  return { records: body.data, total: pagination.total }
}

function validateLedgerPagination(body, page, limit) {
  const pagination = body?.pagination
  if (
    body?.success !== true ||
    !body.data ||
    typeof body.data !== 'object' ||
    pagination?.page !== page ||
    pagination?.limit !== limit ||
    !Number.isSafeInteger(pagination?.total) ||
    pagination.total < 0
  ) {
    throw new Error('The customer finance API returned an unexpected paginated response.')
  }
  return pagination.total
}

export {
  customerLedgerEntryAmounts,
  customerLedgerSummaryAmounts,
  formatLedgerCellAmount,
  formatCustomerMoney,
}

export async function fetchCustomerFinancialSummary(customerID, { signal } = {}) {
  const id = validateCustomerID(customerID)
  const response = await apiClient.get(`/customers/${id}/financial-summary`, { signal })
  const data = assertEnvelope(response, 'customer financial summary').data
  const summary = data.summary
  for (const field of ['total_billed', 'total_received', 'total_tds', 'balance']) {
    validateMoney(summary?.[field], field)
  }
  if (
    !data.customer ||
    !Number.isSafeInteger(data.customer.customer_id) ||
    data.customer.customer_id !== id
  ) {
    throw new Error('The customer financial summary API returned an unexpected customer.')
  }
  return { customer: data.customer, summary }
}

export async function fetchCustomerPayments(customerID, page = 1, { signal, paymentId } = {}) {
  const id = validateCustomerID(customerID)
  if (!Number.isSafeInteger(page) || page < 1) {
    throw new Error('Payment history page must be a positive integer.')
  }
  if (paymentId !== undefined && (typeof paymentId !== 'string' || !/^\d+$/.test(paymentId))) {
    throw new Error('Payment reference is invalid.')
  }
  const response = await apiClient.get(`/customers/${id}/payments`, {
    params: { page, limit: PAYMENT_LIMIT, ...(paymentId ? { payment_id: paymentId } : {}) },
    signal,
  })
  const result = validatePagination(response.data, page, PAYMENT_LIMIT)
  const records = result.records.map((record) => {
    if (
      typeof record?.receipt_number !== 'string' ||
      !RECEIPT_PATTERN.test(record.receipt_number) ||
      typeof record.payment_date !== 'string' ||
      Number.isNaN(Date.parse(record.payment_date)) ||
      typeof record.payment_method !== 'string' ||
      typeof record.remarks !== 'string'
    ) {
      throw new Error('The customer payment history API returned an invalid receipt.')
    }
    validateMoney(record.amount_received, 'amount_received')
    validateMoney(record.tds_amount, 'tds_amount')
    return record
  })
  return { records, total: result.total, page, limit: PAYMENT_LIMIT }
}

export async function recordCustomerPayment(customerID, payload, idempotencyKey) {
  const id = validateCustomerID(customerID)
  const response = await apiClient.post(`/customers/${id}/payments`, payload, {
    headers: { 'Idempotency-Key': idempotencyKey },
  })
  const record = assertEnvelope(response, 'record customer payment').data
  if (
    !RECEIPT_PATTERN.test(record?.receipt_number) ||
    record.amount_received !== payload.amount_received ||
    record.tds_amount !== payload.tds_amount ||
    record.payment_date?.slice(0, 10) !== payload.payment_date
  ) {
    throw new Error('The customer payment API returned an unexpected receipt.')
  }
  return record
}

export async function updateCustomerPayment(customerID, receiptNumber, payload) {
  const id = validateCustomerID(customerID)
  if (typeof receiptNumber !== 'string' || !RECEIPT_PATTERN.test(receiptNumber)) {
    throw new Error('Payment reference is invalid.')
  }
  const paymentID = receiptNumber.slice('REC/'.length)
  const response = await apiClient.patch(`/customers/${id}/payments/${paymentID}`, payload)
  const record = assertEnvelope(response, 'update customer payment').data
  if (
    record?.receipt_number !== receiptNumber ||
    record.amount_received !== payload.amount_received ||
    record.tds_amount !== payload.tds_amount ||
    record.payment_date?.slice(0, 10) !== payload.payment_date
  ) {
    throw new Error('The customer payment API returned an unexpected updated receipt.')
  }
  return record
}

export async function fetchCustomerLedger(customerID, page = 1, dateRange = {}, { signal } = {}) {
  const id = validateCustomerID(customerID)
  if (!Number.isSafeInteger(page) || page < 1) {
    throw new Error('Ledger page must be a positive integer.')
  }
  const response = await apiClient.get(`/customers/${id}/ledger`, {
    params: {
      page,
      limit: LEDGER_LIMIT,
      start_date: dateRange.startDate,
      end_date: dateRange.endDate,
    },
    signal,
  })
  const body = response.data
  const total = validateLedgerPagination(body, page, LEDGER_LIMIT)
  const ledger = body.data
  if (
    !ledger.customer ||
    ledger.customer.customer_id !== id ||
    typeof ledger.start_date !== 'string' ||
    typeof ledger.end_date !== 'string' ||
    !Array.isArray(ledger.entries)
  ) {
    throw new Error('The customer ledger API returned an unexpected ledger.')
  }
  const expectedEntries = Math.max(
    0,
    Math.min(LEDGER_LIMIT, total - (page - 1) * LEDGER_LIMIT),
  )
  if (ledger.entries.length !== expectedEntries) {
    throw new Error('The customer ledger API returned invalid pagination information.')
  }
  validateMoney(ledger.opening_balance, 'opening_balance')
  validateMoney(ledger.current_total_debit, 'current_total_debit')
  validateMoney(ledger.current_total_credit, 'current_total_credit')
  validateMoney(ledger.closing_balance, 'closing_balance')
  for (const entry of ledger.entries) {
    if (
      typeof entry?.date !== 'string' ||
      Number.isNaN(Date.parse(entry.date)) ||
      typeof entry.particulars !== 'string' ||
      typeof entry.voucher_type !== 'string' ||
      typeof entry.voucher_number !== 'string'
    ) {
      throw new Error('The customer ledger API returned an invalid entry.')
    }
    for (const field of ['debit', 'credit', 'balance']) {
      validateMoney(entry[field], field)
    }
  }
  return { ...ledger, total, page, limit: LEDGER_LIMIT }
}

export async function downloadCustomerLedgerPDF(customerID, dateRange = {}) {
  const id = validateCustomerID(customerID)
  const response = await apiClient.get(`/customers/${id}/ledger/pdf`, {
    params: {
      start_date: dateRange.startDate,
      end_date: dateRange.endDate,
    },
    responseType: 'blob',
  })
  const contentType = response.headers['content-type']?.toLowerCase() ?? ''
  if (!contentType.includes('application/pdf') || response.data.size === 0) {
    throw new Error('The customer ledger endpoint did not return a PDF file.')
  }
  const filename = response.headers['content-disposition']?.match(/filename="?([^";]+)"?/i)?.[1]
  return { blob: response.data, filename: filename || 'gavande-bros-customer-ledger.pdf' }
}

export const CUSTOMER_PAYMENT_METHODS = [
  'Cash',
  'UPI',
  'Bank Transfer',
  'Cheque',
  'Other',
]
