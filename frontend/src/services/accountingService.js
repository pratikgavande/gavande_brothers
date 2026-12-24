import apiClient from './apiClient.js'

const PAGE_LIMIT = 25
const TRANSACTION_PAGE_LIMIT = 10
const MAX_ID = Number.MAX_SAFE_INTEGER
const CATEGORIES = new Set([
  'Site Expenses',
  'Office Expenses',
  'Employee Salary',
  'Maintenance & Repairs',
  'Travel & Conveyance',
  'Other',
])
const PAYMENT_METHODS = new Set(['Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Other'])
const MAX_EXPENSE_CENTS = 999_999_999_999n
const ACCOUNTING_V2 = '/accounting/v2'
const ACCOUNT_TYPES = new Set(['asset', 'liability', 'equity', 'income', 'expense'])
const VOUCHER_TYPES = new Set(['expense', 'income', 'receipt', 'payment', 'contra', 'journal', 'opening', 'adjustment'])
const VOUCHER_STATUSES = new Set(['draft', 'posted', 'reversed'])

function assertEnvelope(response, resource) {
  const body = response.data
  if (body?.success !== true || body.data === undefined || body.data === null) {
    throw new Error(`The ${resource} API returned an unexpected response.`)
  }
  return body
}

function validateID(value, field) {
  if (!Number.isSafeInteger(value) || value <= 0 || value > MAX_ID) {
    throw new Error(`The accounting API returned an invalid "${field}" field.`)
  }
}

function validateDecimalAmount(value, field, allowNegative = false) {
  const pattern = allowNegative ? /^-?\d+\.\d{2}$/ : /^\d+\.\d{2}$/
  if (typeof value !== 'string' || !pattern.test(value)) {
    throw new Error(`The accounting API returned an invalid "${field}" field.`)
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
    throw new Error('The accounting API returned an unexpected paginated response.')
  }
  return { records: body.data, total: pagination.total }
}

function validateIncome(record) {
  if (
    !(record?.customer_name === null || typeof record.customer_name === 'string') ||
    !PAYMENT_METHODS.has(record?.payment_method)
  ) {
    throw new Error('The accounting API returned an invalid customer payment record.')
  }
  validateDecimalAmount(record.amount_received, 'amount_received')
  if (typeof record.date !== 'string' || Number.isNaN(Date.parse(record.date))) {
    throw new Error('The accounting API returned an invalid "date" field.')
  }
  return record
}

function validateExpense(record) {
  validateID(record?.transaction_id, 'transaction_id')
  validateDecimalAmount(record?.amount)
  if (!CATEGORIES.has(record?.category)) {
    throw new Error('The accounting API returned an invalid "category" field.')
  }
  if (
    typeof record.description !== 'string' ||
    !record.description.trim() ||
    !PAYMENT_METHODS.has(record.payment_method)
  ) {
    throw new Error('The accounting API returned an invalid expense record.')
  }
  if (typeof record.date !== 'string' || Number.isNaN(Date.parse(record.date))) {
    throw new Error('The accounting API returned an invalid "date" field.')
  }
  return record
}

function validateAccountingTransaction(record) {
  if (
    !['income', 'expense'].includes(record?.type) ||
    typeof record?.particulars !== 'string' ||
    typeof record?.description !== 'string' ||
    typeof record?.payment_method !== 'string' ||
    typeof record?.date !== 'string' ||
    Number.isNaN(Date.parse(record.date))
  ) {
    throw new Error('The accounting API returned an invalid transaction.')
  }
  validateDecimalAmount(record.amount)
  if (record.type === 'income') {
    if (
      !Number.isSafeInteger(record.customer_id) ||
      record.customer_id < 1 ||
      typeof record.payment_id !== 'string' ||
      !/^\d+$/.test(record.payment_id)
    ) {
      throw new Error('The accounting API returned invalid customer payment references.')
    }
  } else if (
    typeof record.transaction_id !== 'string' ||
    !/^\d+$/.test(record.transaction_id)
  ) {
    throw new Error('The accounting API returned an invalid expense reference.')
  }
  return record
}

function dateFilters(filters) {
  return {
    ...(filters.startDate ? { start_date: filters.startDate } : {}),
    ...(filters.endDate ? { end_date: filters.endDate } : {}),
  }
}

function validateAccount(account) {
  validateID(account?.account_id, 'account_id')
  if (
    typeof account.account_code !== 'string' ||
    typeof account.account_name !== 'string' ||
    typeof account.account_subtype !== 'string' ||
    typeof account.description !== 'string' ||
    !ACCOUNT_TYPES.has(account.account_type) ||
    typeof account.is_active !== 'boolean'
  ) {
    throw new Error('The accounting API returned an invalid account.')
  }
  return account
}

function validateVoucher(voucher) {
  if (
    typeof voucher?.voucher_number !== 'string' ||
    !VOUCHER_TYPES.has(voucher.voucher_type) ||
    !VOUCHER_STATUSES.has(voucher.status) ||
    !Array.isArray(voucher.lines)
  ) {
    throw new Error('The accounting API returned an invalid voucher.')
  }
  for (const line of voucher.lines) {
    validateID(line.account_id, 'account_id')
    validateDecimalAmount(line.debit, 'debit')
    validateDecimalAmount(line.credit, 'credit')
  }
  return voucher
}

function validateReport(report) {
  if (typeof report?.report_type !== 'string') {
    throw new Error('The accounting API returned an invalid report.')
  }
  if (Array.isArray(report.accounts)) {
    for (const account of report.accounts) {
      if (account.account_id) validateID(account.account_id, 'account_id')
      validateDecimalAmount(account.debit_balance, 'debit_balance')
      validateDecimalAmount(account.credit_balance, 'credit_balance')
    }
  }
  if (Array.isArray(report.transactions)) {
    for (const transaction of report.transactions) {
      validateDecimalAmount(transaction.debit, 'debit')
      validateDecimalAmount(transaction.credit, 'credit')
    }
  }
  return report
}

function validateIdempotencyKey(key) {
  if (typeof key !== 'string' || !/^[0-9a-f-]{36}$/i.test(key)) {
    throw new Error('A valid idempotency key is required to save this voucher.')
  }
}

async function postVoucherRequest(path, payload, idempotencyKey) {
  validateIdempotencyKey(idempotencyKey)
  const response = await apiClient.post(path, payload, {
    headers: { 'Idempotency-Key': idempotencyKey },
  })
  return validateVoucher(assertEnvelope(response, 'voucher').data)
}

export async function fetchAccountingSummary(filters = {}, { signal } = {}) {
  const response = await apiClient.get('/accounting/summary', {
    params: dateFilters(filters),
    signal,
  })
  const summary = assertEnvelope(response, 'accounting summary').data
  validateDecimalAmount(summary.total_income, 'total_income')
  validateDecimalAmount(summary.total_expenses, 'total_expenses')
  validateDecimalAmount(summary.net_balance, 'net_balance', true)
  if (
    !Number.isSafeInteger(summary.income_count) ||
    !Number.isSafeInteger(summary.expense_count) ||
    summary.income_count < 0 ||
    summary.expense_count < 0
  ) {
    throw new Error('The accounting summary API returned invalid transaction counts.')
  }
  return summary
}

export async function fetchAccountingTransactions(
  page = 1,
  filters = {},
  sort = 'recent',
  { signal } = {},
) {
  const limit = TRANSACTION_PAGE_LIMIT
  const response = await apiClient.get('/accounting/transactions', {
    params: { page, limit, sort, ...dateFilters(filters) },
    signal,
  })
  const result = validatePagination(response.data, page, limit)
  return {
    ...result,
    records: result.records.map(validateAccountingTransaction),
    page,
    limit,
  }
}

export async function fetchAccountingDashboardV2(financialYearStart, { signal } = {}) {
  const response = await apiClient.get(`${ACCOUNTING_V2}/dashboard`, {
    params: financialYearStart ? { financial_year_start: financialYearStart } : {},
    signal,
  })
  const summary = assertEnvelope(response, 'accounting dashboard').data
  for (const field of ['total_income', 'total_expenses', 'cash_balance', 'bank_balance', 'net_profit']) {
    validateDecimalAmount(summary[field], field, true)
  }
  return summary
}

export async function fetchAccountingAccounts({ activeOnly = true, accountType = '', signal } = {}) {
  const response = await apiClient.get(`${ACCOUNTING_V2}/accounts`, {
    params: { active_only: activeOnly, ...(accountType ? { account_type: accountType } : {}) },
    signal,
  })
  const accounts = assertEnvelope(response, 'accounts').data
  if (!Array.isArray(accounts)) throw new Error('The accounting API returned an invalid account list.')
  return accounts.map(validateAccount)
}

export async function createAccountingAccount(payload) {
  const response = await apiClient.post(`${ACCOUNTING_V2}/accounts`, payload)
  return validateAccount(assertEnvelope(response, 'create account').data)
}

export async function updateAccountingAccount(accountId, payload) {
  validateID(accountId, 'account_id')
  const response = await apiClient.patch(`${ACCOUNTING_V2}/accounts/${encodeURIComponent(accountId)}`, payload)
  return validateAccount(assertEnvelope(response, 'update account').data)
}

export async function archiveAccountingAccount(accountId) {
  validateID(accountId, 'account_id')
  const response = await apiClient.delete(`${ACCOUNTING_V2}/accounts/${encodeURIComponent(accountId)}`)
  if (response.data?.success !== true) {
    throw new Error('The archive account API returned an unexpected response.')
  }
  return response.data
}

export async function fetchPaymentMethodAccounts({ signal } = {}) {
  const response = await apiClient.get(`${ACCOUNTING_V2}/payment-mappings`, { signal })
  const records = assertEnvelope(response, 'payment mappings').data
  if (!Array.isArray(records)) throw new Error('The accounting API returned an invalid payment mapping list.')
  return records.map((record) => {
    validateID(record.account_id, 'account_id')
    if (typeof record.payment_method !== 'string' || typeof record.account_name !== 'string') {
      throw new Error('The accounting API returned an invalid payment mapping.')
    }
    return record
  })
}

export async function updatePaymentMethodAccount(method, accountId) {
  validateID(accountId, 'account_id')
  const response = await apiClient.put(`${ACCOUNTING_V2}/payment-mappings/${encodeURIComponent(method)}`, {
    account_id: accountId,
  })
  return assertEnvelope(response, 'update payment mapping')
}

export async function fetchVouchers(page = 1, filters = {}, { signal } = {}) {
  const limit = PAGE_LIMIT
  const response = await apiClient.get(`${ACCOUNTING_V2}/vouchers`, {
    params: {
      page,
      limit,
      ...(filters.voucherType ? { voucher_type: filters.voucherType } : {}),
      ...(filters.status ? { status: filters.status } : {}),
      ...dateFilters(filters),
    },
    signal,
  })
  const result = validatePagination(response.data, page, limit)
  return { ...result, records: result.records.map(validateVoucher), page, limit }
}

export async function fetchVoucherByNumber(voucherNumber, { signal } = {}) {
  const response = await apiClient.get(`${ACCOUNTING_V2}/vouchers/by-number`, {
    params: { voucher_number: voucherNumber },
    signal,
  })
  return validateVoucher(assertEnvelope(response, 'voucher detail').data)
}

export async function createJournalVoucher(payload, idempotencyKey) {
  return postVoucherRequest(`${ACCOUNTING_V2}/vouchers/journal`, payload, idempotencyKey)
}

export async function createExpenseVoucher(payload, idempotencyKey) {
  return postVoucherRequest(`${ACCOUNTING_V2}/expense-vouchers`, payload, idempotencyKey)
}

export async function createIncomeVoucher(payload, idempotencyKey) {
  return postVoucherRequest(`${ACCOUNTING_V2}/income-vouchers`, payload, idempotencyKey)
}

export async function createTransferVoucher(payload, idempotencyKey) {
  return postVoucherRequest(`${ACCOUNTING_V2}/transfers`, payload, idempotencyKey)
}

export async function updateDraftVoucher(payload) {
  const response = await apiClient.put(`${ACCOUNTING_V2}/vouchers/draft`, payload)
  return validateVoucher(assertEnvelope(response, 'update voucher').data)
}

export async function postDraftVoucher(voucherNumber) {
  const response = await apiClient.post(`${ACCOUNTING_V2}/vouchers/post`, { voucher_number: voucherNumber })
  return validateVoucher(assertEnvelope(response, 'post voucher').data)
}

export async function reverseAccountingVoucher(voucherNumber, reversalDate, remarks) {
  const response = await apiClient.post(`${ACCOUNTING_V2}/vouchers/reverse`, {
    voucher_number: voucherNumber,
    reversal_date: reversalDate ? `${reversalDate}T00:00:00.000Z` : undefined,
    remarks,
  })
  return validateVoucher(assertEnvelope(response, 'reverse voucher').data)
}

export async function fetchAccountingReport(reportType, filters = {}, { signal } = {}) {
  const response = await apiClient.get(`${ACCOUNTING_V2}/reports/${encodeURIComponent(reportType)}`, {
    params: {
      ...dateFilters(filters),
      ...(filters.accountId ? { account_id: filters.accountId } : {}),
      ...(filters.voucherType ? { voucher_type: filters.voucherType } : {}),
    },
    signal,
  })
  return validateReport(assertEnvelope(response, 'accounting report').data)
}

export async function fetchIncome(page = 1, filters = {}, { signal } = {}) {
  const limit = PAGE_LIMIT
  const response = await apiClient.get('/income', {
    params: {
      page,
      limit,
      ...dateFilters(filters),
      ...(filters.search ? { search: filters.search } : {}),
    },
    signal,
  })
  const result = validatePagination(response.data, page, limit)
  return { ...result, records: result.records.map(validateIncome), page, limit }
}

export async function fetchExpenses(page = 1, filters = {}, { signal } = {}) {
  const limit = PAGE_LIMIT
  const response = await apiClient.get('/expenses', {
    params: {
      page,
      limit,
      ...dateFilters(filters),
      ...(filters.category ? { category: filters.category } : {}),
      ...(filters.search ? { search: filters.search } : {}),
    },
    signal,
  })
  const result = validatePagination(response.data, page, limit)
  return { ...result, records: result.records.map(validateExpense), page, limit }
}

export async function fetchExpense(id, { signal } = {}) {
  const response = await apiClient.get(`/expenses/${encodeURIComponent(id)}`, { signal })
  return validateExpense(assertEnvelope(response, 'expense detail').data)
}

function normalizeExpensePayload(payload) {
  const amountValue = String(payload?.amount ?? '').trim()
  if (amountValue.length > 32 || !/^\d+(?:\.\d{0,2})?$/.test(amountValue)) {
    throw new Error('Expense amount must be a positive decimal with at most two decimal places.')
  }
  const [whole, fraction = ''] = amountValue.split('.')
  const cents = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))
  if (cents <= 0n || cents > MAX_EXPENSE_CENTS) {
    throw new Error('Expense amount must fit the supported DECIMAL(12,2) range.')
  }
  if (
    !CATEGORIES.has(payload.category) ||
    !PAYMENT_METHODS.has(payload.payment_method) ||
    typeof payload.description !== 'string' ||
    !payload.description.trim() ||
    typeof payload.date !== 'string' ||
    Number.isNaN(Date.parse(payload.date))
  ) {
    throw new Error('Enter all required expense details.')
  }
  return {
    amount: `${BigInt(whole)}.${fraction.padEnd(2, '0')}`,
    category: payload.category,
    date: payload.date,
    description: payload.description.trim(),
    payment_method: payload.payment_method,
  }
}

export async function createExpense(payload) {
  const response = await apiClient.post('/expenses', normalizeExpensePayload(payload))
  return validateExpense(assertEnvelope(response, 'create expense').data)
}

export async function updateExpense(id, payload) {
  validateID(Number(id), 'transaction_id')
  const response = await apiClient.put(
    `/expenses/${encodeURIComponent(id)}`,
    normalizeExpensePayload(payload),
  )
  return validateExpense(assertEnvelope(response, 'update expense').data)
}

export async function deleteExpense(id) {
  validateID(Number(id), 'transaction_id')
  const response = await apiClient.delete(`/expenses/${encodeURIComponent(id)}`)
  if (response.data?.success !== true) {
    throw new Error('The delete expense API returned an unexpected response.')
  }
  return response.data
}

export function getAccountingErrorMessage(error) {
  if (error.response?.status === 401) {
    return 'Your session has expired. Sign in again to continue.'
  }
  if (!error.response) {
    return error.message || 'Could not connect to the accounting service.'
  }
  return (
    error.response.data?.message ||
    error.message ||
    'The accounting request could not be completed.'
  )
}
