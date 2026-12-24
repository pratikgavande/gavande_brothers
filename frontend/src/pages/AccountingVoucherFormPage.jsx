import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import AccountingNav from '../components/AccountingNav.jsx'
import {
  createExpenseVoucher,
  createIncomeVoucher,
  createJournalVoucher,
  createTransferVoucher,
  fetchAccountingAccounts,
  fetchVoucherByNumber,
  getAccountingErrorMessage,
  updateDraftVoucher,
} from '../services/accountingService.js'
import { todayDateInputValue } from '../services/accountingFormat.js'
import { idempotencyKeyFor } from '../services/idempotency.js'
import './Accounting.css'

const supportedTypes = new Set(['expense', 'income', 'contra', 'journal', 'opening'])
const paymentModes = ['Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Other']

function freshValues(type) {
  return {
    voucher_type: type,
    voucher_date: todayDateInputValue(),
    description: '',
    remarks: '',
    status: 'draft',
    base_amount: '',
    gst_amount: '0.00',
    expense_account_id: '',
    settlement_account_id: '',
    payment_mode: 'Cash',
    vendor_name: '',
    invoice_number: '',
    income_account_id: '',
    receiving_account_id: '',
    received_through: 'Cash',
    received_from: '',
    reference_number: '',
    from_account_id: '',
    to_account_id: '',
    amount: '',
    lines: [{ account_id: '', description: '', debit: '', credit: '' }, { account_id: '', description: '', debit: '', credit: '' }],
  }
}

function amountCents(value) {
  const match = /^(\d+)(?:\.(\d{0,2}))?$/.exec(value.trim())
  if (!match) return 0n
  const fraction = (match[2] || '').padEnd(2, '0')
  return BigInt(match[1]) * 100n + BigInt(fraction || '0')
}

function formatCents(cents) {
  return `${cents / 100n}.${String(cents % 100n).padStart(2, '0')}`
}

function dateTimeAtMidnight(date) {
  return `${date}T00:00:00.000Z`
}

function AccountingVoucherFormPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const voucherNumber = searchParams.get('number') || ''
  const requestedType = searchParams.get('type') || 'journal'
  const [values, setValues] = useState(() => freshValues(supportedTypes.has(requestedType) ? requestedType : 'journal'))
  const [accounts, setAccounts] = useState([])
  const [isLoading, setIsLoading] = useState(Boolean(voucherNumber))
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')
  const idempotencyRef = useRef(null)
  const isEditing = Boolean(voucherNumber)
  const type = isEditing ? values.voucher_type : (supportedTypes.has(requestedType) ? requestedType : 'journal')

  useEffect(() => {
    const controller = new AbortController()
    fetchAccountingAccounts({ signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) setAccounts(result)
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) setError(getAccountingErrorMessage(requestError))
      })
    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!voucherNumber) return undefined
    const controller = new AbortController()
    fetchVoucherByNumber(voucherNumber, { signal: controller.signal })
      .then((voucher) => {
        if (controller.signal.aborted) return
        const detail = voucher.expense_details || voucher.income_details || voucher.transfer_details || {}
        setValues({
          ...freshValues(voucher.voucher_type),
          voucher_type: voucher.voucher_type,
          voucher_date: String(voucher.voucher_date).slice(0, 10),
          description: voucher.description || '',
          remarks: voucher.remarks || '',
          status: voucher.status,
          ...detail,
          base_amount: detail.base_amount || '',
          gst_amount: detail.gst_amount || '0.00',
          amount: detail.amount || '',
          expense_account_id: detail.expense_account_id ? String(detail.expense_account_id) : '',
          settlement_account_id: detail.settlement_account_id ? String(detail.settlement_account_id) : '',
          income_account_id: detail.income_account_id ? String(detail.income_account_id) : '',
          receiving_account_id: detail.receiving_account_id ? String(detail.receiving_account_id) : '',
          from_account_id: detail.from_account_id ? String(detail.from_account_id) : '',
          to_account_id: detail.to_account_id ? String(detail.to_account_id) : '',
          lines: voucher.lines.map((line) => ({
            account_id: String(line.account_id),
            description: line.description || '',
            debit: line.debit === '0.00' ? '' : line.debit,
            credit: line.credit === '0.00' ? '' : line.credit,
          })),
        })
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) setError(getAccountingErrorMessage(requestError))
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false)
      })
    return () => controller.abort()
  }, [voucherNumber])

  const activeAccounts = useMemo(() => accounts.filter((account) => account.is_active), [accounts])
  const expenseAccounts = activeAccounts.filter((account) => account.account_type === 'expense')
  const incomeAccounts = activeAccounts.filter((account) => account.account_type === 'income')
  const settlementAccounts = activeAccounts.filter(
    (account) => account.account_type === 'asset' && ['cash', 'bank'].includes(account.account_subtype),
  )

  function changeField(field, value) {
    setValues((current) => ({ ...current, [field]: value }))
    setError('')
  }

  function changeLine(index, field, value) {
    setValues((current) => ({
      ...current,
      lines: current.lines.map((line, lineIndex) => (
        lineIndex === index ? { ...line, [field]: value } : line
      )),
    }))
    setError('')
  }

  function addLine() {
    setValues((current) => ({
      ...current,
      lines: [...current.lines, { account_id: '', description: '', debit: '', credit: '' }],
    }))
  }

  function removeLine(index) {
    setValues((current) => ({
      ...current,
      lines: current.lines.filter((_, lineIndex) => lineIndex !== index),
    }))
  }

  function buildPayload() {
    const base = {
      voucher_type: type,
      voucher_date: dateTimeAtMidnight(values.voucher_date),
      description: values.description.trim(),
      remarks: values.remarks,
      status: values.status,
    }
    if (type === 'expense') {
      return {
        ...base,
        base_amount: values.base_amount,
        gst_amount: values.gst_amount || '0.00',
        expense_account_id: Number(values.expense_account_id),
        settlement_account_id: Number(values.settlement_account_id),
        payment_mode: values.payment_mode,
        vendor_name: values.vendor_name || null,
        invoice_number: values.invoice_number || null,
      }
    }
    if (type === 'income') {
      return {
        ...base,
        base_amount: values.base_amount,
        gst_amount: values.gst_amount || '0.00',
        income_account_id: Number(values.income_account_id),
        receiving_account_id: Number(values.receiving_account_id),
        received_through: values.received_through,
        received_from: values.received_from || null,
        reference_number: values.reference_number || null,
      }
    }
    if (type === 'contra') {
      return {
        ...base,
        from_account_id: Number(values.from_account_id),
        to_account_id: Number(values.to_account_id),
        amount: values.amount,
      }
    }
    return {
      ...base,
      lines: values.lines.map((line) => ({
        account_id: Number(line.account_id),
        description: line.description,
        debit: line.debit || '0.00',
        credit: line.credit || '0.00',
      })),
    }
  }

  function buildUpdatePayload(payload) {
    if (type === 'expense') {
      const { base_amount, gst_amount, expense_account_id, settlement_account_id, payment_mode, vendor_name, invoice_number, ...header } = payload
      return {
        voucher_number: voucherNumber,
        ...header,
        expense_details: {
          base_amount,
          gst_amount,
          expense_account_id,
          settlement_account_id,
          payment_mode,
          vendor_name,
          invoice_number,
          remarks: values.remarks,
        },
      }
    }
    if (type === 'income') {
      const { base_amount, gst_amount, income_account_id, receiving_account_id, received_through, received_from, reference_number, ...header } = payload
      return {
        voucher_number: voucherNumber,
        ...header,
        income_details: {
          base_amount,
          gst_amount,
          income_account_id,
          receiving_account_id,
          received_through,
          received_from,
          reference_number,
          remarks: values.remarks,
        },
      }
    }
    if (type === 'contra') {
      const { from_account_id, to_account_id, amount, ...header } = payload
      return {
        voucher_number: voucherNumber,
        ...header,
        transfer_details: { from_account_id, to_account_id, amount, remarks: values.remarks },
      }
    }
    return { voucher_number: voucherNumber, ...payload }
  }

  async function submit(event) {
    event.preventDefault()
    if (!values.description.trim()) {
      setError('Enter a voucher description.')
      return
    }
    const payload = buildPayload()
    setIsSaving(true)
    setError('')
    try {
      let voucher
      if (isEditing) {
        voucher = await updateDraftVoucher(buildUpdatePayload(payload))
      } else {
        const key = idempotencyKeyFor(idempotencyRef, payload)
        if (type === 'expense') voucher = await createExpenseVoucher(payload, key)
        else if (type === 'income') voucher = await createIncomeVoucher(payload, key)
        else if (type === 'contra') voucher = await createTransferVoucher(payload, key)
        else voucher = await createJournalVoucher(payload, key)
      }
      navigate(`/accounting/voucher?number=${encodeURIComponent(voucher.voucher_number)}`, {
        replace: true,
        state: { notice: 'Voucher saved successfully.' },
      })
    } catch (requestError) {
      setError(getAccountingErrorMessage(requestError))
    } finally {
      setIsSaving(false)
    }
  }

  const title = isEditing ? 'Edit draft voucher' : `Create ${type === 'contra' ? 'transfer' : type} voucher`
  const categoryAccounts = type === 'expense' ? expenseAccounts : incomeAccounts
  const categoryField = type === 'expense' ? 'expense_account_id' : 'income_account_id'
  const settlementField = type === 'expense' ? 'settlement_account_id' : 'receiving_account_id'
  const paymentField = type === 'expense' ? 'payment_mode' : 'received_through'

  return (
    <section className="accounting-page">
      <div className="page-eyebrow mb-2">Financial workspace</div>
      <div className="d-flex flex-wrap justify-content-between align-items-end gap-3 mb-4">
        <div>
          <h1 className="page-title mb-2">{title}</h1>
          <p className="accounting-subtitle mb-0">Amounts use decimal rupees. Drafts do not affect financial reports.</p>
        </div>
      </div>
      <AccountingNav />

      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      {isLoading ? (
        <div className="customer-state-panel accounting-card" role="status"><h3>Loading voucher</h3></div>
      ) : (
        <form className="accounting-card accounting-card-body" onSubmit={submit}>
          <div className="row g-3">
            {!isEditing && (
              <div className="col-md-4">
                <label className="form-label" htmlFor="voucher-type">Voucher type</label>
                <select
                  className="form-select"
                  id="voucher-type"
                  onChange={(event) => {
                    const nextType = event.target.value
                    if (supportedTypes.has(nextType)) {
                      const next = freshValues(nextType)
                      setValues((current) => ({ ...next, voucher_date: current.voucher_date }))
                      setSearchParams({ type: nextType })
                    }
                  }}
                  value={type}
                >
                  <option value="expense">Expense</option>
                  <option value="income">Other income</option>
                  <option value="contra">Cash / bank transfer</option>
                  <option value="journal">Journal</option>
                  <option value="opening">Opening balance</option>
                </select>
              </div>
            )}
            <div className="col-md-4">
              <label className="form-label" htmlFor="voucher-date">Voucher date</label>
              <input
                className="form-control"
                id="voucher-date"
                onChange={(event) => changeField('voucher_date', event.target.value)}
                required
                type="date"
                value={values.voucher_date}
              />
            </div>
            <div className="col-md-4">
              <label className="form-label" htmlFor="voucher-status">Save as</label>
              <select
                className="form-select"
                disabled={isEditing && values.status !== 'draft'}
                id="voucher-status"
                onChange={(event) => changeField('status', event.target.value)}
                value={values.status === 'posted' ? 'posted' : 'draft'}
              >
                <option value="draft">Draft</option>
                {!isEditing && <option value="posted">Post now</option>}
              </select>
            </div>
            <div className="col-12">
              <label className="form-label" htmlFor="voucher-description">Description</label>
              <input
                className="form-control"
                id="voucher-description"
                maxLength={65535}
                onChange={(event) => changeField('description', event.target.value)}
                required
                value={values.description}
              />
            </div>

            {(type === 'expense' || type === 'income') && (
              <>
                <div className="col-md-4">
                  <label className="form-label" htmlFor="voucher-base">Amount before GST (₹)</label>
                  <input className="form-control" id="voucher-base" inputMode="decimal" onChange={(event) => changeField('base_amount', event.target.value)} required value={values.base_amount} />
                </div>
                <div className="col-md-4">
                  <label className="form-label" htmlFor="voucher-gst">GST amount (₹)</label>
                  <input className="form-control" id="voucher-gst" inputMode="decimal" onChange={(event) => changeField('gst_amount', event.target.value)} required value={values.gst_amount} />
                </div>
                <div className="col-md-4">
                  <label className="form-label" htmlFor="voucher-category-account">{type === 'expense' ? 'Expense account' : 'Income account'}</label>
                  <select className="form-select" id="voucher-category-account" onChange={(event) => changeField(categoryField, event.target.value)} required value={values[categoryField]}>
                    <option value="">Select account</option>
                    {categoryAccounts.map((account) => <option key={account.account_code} value={account.account_id}>{account.account_code} — {account.account_name}</option>)}
                  </select>
                </div>
                <div className="col-md-6">
                  <label className="form-label" htmlFor="voucher-settlement">{type === 'expense' ? 'Paid from' : 'Received into'}</label>
                  <select className="form-select" id="voucher-settlement" onChange={(event) => changeField(settlementField, event.target.value)} required value={values[settlementField]}>
                    <option value="">Select cash or bank account</option>
                    {settlementAccounts.map((account) => <option key={account.account_code} value={account.account_id}>{account.account_code} — {account.account_name}</option>)}
                  </select>
                </div>
                <div className="col-md-6">
                  <label className="form-label" htmlFor="voucher-payment-method">{type === 'expense' ? 'Payment method' : 'Received through'}</label>
                  <select className="form-select" id="voucher-payment-method" onChange={(event) => changeField(paymentField, event.target.value)} value={values[paymentField]}>
                    {paymentModes.map((mode) => <option key={mode} value={mode}>{mode}</option>)}
                  </select>
                </div>
                {type === 'expense' ? (
                  <>
                    <div className="col-md-6">
                      <label className="form-label" htmlFor="voucher-vendor">Vendor / payee</label>
                      <input className="form-control" id="voucher-vendor" maxLength={250} onChange={(event) => changeField('vendor_name', event.target.value)} value={values.vendor_name} />
                    </div>
                    <div className="col-md-6">
                      <label className="form-label" htmlFor="voucher-invoice">Invoice number</label>
                      <input className="form-control" id="voucher-invoice" maxLength={100} onChange={(event) => changeField('invoice_number', event.target.value)} value={values.invoice_number} />
                    </div>
                  </>
                ) : (
                  <>
                    <div className="col-md-6">
                      <label className="form-label" htmlFor="voucher-source">Received from</label>
                      <input className="form-control" id="voucher-source" maxLength={250} onChange={(event) => changeField('received_from', event.target.value)} value={values.received_from} />
                    </div>
                    <div className="col-md-6">
                      <label className="form-label" htmlFor="voucher-reference">Reference</label>
                      <input className="form-control" id="voucher-reference" maxLength={100} onChange={(event) => changeField('reference_number', event.target.value)} value={values.reference_number} />
                    </div>
                  </>
                )}
                <div className="col-12">
                  <div className="accounting-voucher-total">
                    <span>Amount before GST: ₹{formatCents(amountCents(values.base_amount))}</span>
                    <span>GST: ₹{formatCents(amountCents(values.gst_amount))}</span>
                    <strong>Total: ₹{formatCents(amountCents(values.base_amount) + amountCents(values.gst_amount))}</strong>
                  </div>
                </div>
              </>
            )}

            {type === 'contra' && (
              <>
                <div className="col-md-4">
                  <label className="form-label" htmlFor="transfer-amount">Amount (₹)</label>
                  <input className="form-control" id="transfer-amount" inputMode="decimal" onChange={(event) => changeField('amount', event.target.value)} required value={values.amount} />
                </div>
                <div className="col-md-4">
                  <label className="form-label" htmlFor="transfer-from">Transfer from</label>
                  <select className="form-select" id="transfer-from" onChange={(event) => changeField('from_account_id', event.target.value)} required value={values.from_account_id}>
                    <option value="">Select account</option>
                    {settlementAccounts.map((account) => <option key={account.account_code} value={account.account_id}>{account.account_name}</option>)}
                  </select>
                </div>
                <div className="col-md-4">
                  <label className="form-label" htmlFor="transfer-to">Transfer to</label>
                  <select className="form-select" id="transfer-to" onChange={(event) => changeField('to_account_id', event.target.value)} required value={values.to_account_id}>
                    <option value="">Select account</option>
                    {settlementAccounts.map((account) => <option key={account.account_code} value={account.account_id}>{account.account_name}</option>)}
                  </select>
                </div>
              </>
            )}

            {(type === 'journal' || type === 'opening') && (
              <div className="col-12">
                <div className="d-flex justify-content-between align-items-center mb-2">
                  <h2 className="bill-section-title mb-0">Journal lines</h2>
                  <button className="btn btn-outline-secondary btn-sm" onClick={addLine} type="button">Add line</button>
                </div>
                <div className="table-responsive">
                  <table className="table accounting-table align-middle">
                    <thead><tr><th>Account</th><th>Description</th><th>Debit (₹)</th><th>Credit (₹)</th><th aria-label="Actions" /></tr></thead>
                    <tbody>
                      {values.lines.map((line, index) => (
                        <tr key={`line-${index}`}>
                          <td>
                            <select className="form-select" onChange={(event) => changeLine(index, 'account_id', event.target.value)} required value={line.account_id}>
                              <option value="">Select account</option>
                              {activeAccounts.map((account) => <option key={account.account_code} value={account.account_id}>{account.account_code} — {account.account_name}</option>)}
                            </select>
                          </td>
                          <td><input className="form-control" onChange={(event) => changeLine(index, 'description', event.target.value)} value={line.description} /></td>
                          <td><input className="form-control" inputMode="decimal" onChange={(event) => changeLine(index, 'debit', event.target.value)} value={line.debit} /></td>
                          <td><input className="form-control" inputMode="decimal" onChange={(event) => changeLine(index, 'credit', event.target.value)} value={line.credit} /></td>
                          <td><button className="btn btn-outline-danger btn-sm" disabled={values.lines.length <= 2} onClick={() => removeLine(index)} type="button" aria-label="Remove line"><i className="bi bi-trash" aria-hidden="true" /></button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="col-12">
              <label className="form-label" htmlFor="voucher-remarks">Remarks</label>
              <textarea className="form-control" id="voucher-remarks" onChange={(event) => changeField('remarks', event.target.value)} rows={3} value={values.remarks} />
            </div>
          </div>
          <div className="d-flex justify-content-end gap-2 mt-4">
            <Link className="btn btn-outline-secondary" to="/accounting/vouchers">Cancel</Link>
            <button className="btn customer-primary-button" disabled={isSaving} type="submit">
              {isSaving ? 'Saving…' : values.status === 'posted' && !isEditing ? 'Create and post' : 'Save draft'}
            </button>
          </div>
        </form>
      )}
    </section>
  )
}

export default AccountingVoucherFormPage
