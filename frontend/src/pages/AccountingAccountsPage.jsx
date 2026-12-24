import { useEffect, useMemo, useState } from 'react'
import AccountingNav from '../components/AccountingNav.jsx'
import {
  archiveAccountingAccount,
  createAccountingAccount,
  fetchAccountingAccounts,
  fetchPaymentMethodAccounts,
  getAccountingErrorMessage,
  updateAccountingAccount,
  updatePaymentMethodAccount,
} from '../services/accountingService.js'
import './Accounting.css'

const accountTypes = ['asset', 'liability', 'equity', 'income', 'expense']
const paymentMethods = ['Cash', 'UPI', 'Bank Transfer', 'Cheque', 'Other']

const emptyAccount = {
  account_code: '',
  account_name: '',
  account_type: 'expense',
  account_subtype: 'other',
  description: '',
}

function AccountingAccountsPage() {
  const [accounts, setAccounts] = useState([])
  const [mappings, setMappings] = useState([])
  const [values, setValues] = useState(emptyAccount)
  const [editing, setEditing] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [isSaving, setIsSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  function fetchData(signal) {
    return Promise.all([
      fetchAccountingAccounts({ activeOnly: false, signal }),
      fetchPaymentMethodAccounts({ signal }),
    ])
  }

  useEffect(() => {
    const controller = new AbortController()
    fetchData(controller.signal)
      .then(([accountList, mappingList]) => {
        if (!controller.signal.aborted) {
          setAccounts(accountList)
          setMappings(mappingList)
        }
      })
      .catch((requestError) => {
        if (!controller.signal.aborted) setError(getAccountingErrorMessage(requestError))
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false)
      })
    return () => controller.abort()
  }, [])

  const settlementAccounts = useMemo(
    () => accounts.filter((account) => account.is_active && account.account_type === 'asset' && ['cash', 'bank'].includes(account.account_subtype)),
    [accounts],
  )

  function resetForm() {
    setValues(emptyAccount)
    setEditing(null)
    setError('')
  }

  async function saveAccount(event) {
    event.preventDefault()
    setIsSaving(true)
    setError('')
    setNotice('')
    try {
      if (editing) {
        await updateAccountingAccount(editing.account_id, {
          account_name: values.account_name,
          account_subtype: values.account_subtype,
          description: values.description,
        })
        setNotice('Account updated.')
      } else {
        await createAccountingAccount(values)
        setNotice('Account created.')
      }
      resetForm()
      const [accountList, mappingList] = await fetchData()
      setAccounts(accountList)
      setMappings(mappingList)
    } catch (requestError) {
      setError(getAccountingErrorMessage(requestError))
    } finally {
      setIsSaving(false)
    }
  }

  async function archiveAccount(account) {
    if (!window.confirm(`Archive ${account.account_name}? Historical entries will remain unchanged.`)) return
    setError('')
    setNotice('')
    try {
      await archiveAccountingAccount(account.account_id)
      setNotice('Account archived. Historical entries were preserved.')
      const [accountList, mappingList] = await fetchData()
      setAccounts(accountList)
      setMappings(mappingList)
    } catch (requestError) {
      setError(getAccountingErrorMessage(requestError))
    }
  }

  async function changeMapping(method, accountId) {
    setError('')
    setNotice('')
    try {
      await updatePaymentMethodAccount(method, Number(accountId))
      setNotice(`${method} payment mapping updated.`)
      setMappings(await fetchPaymentMethodAccounts())
    } catch (requestError) {
      setError(getAccountingErrorMessage(requestError))
    }
  }

  function beginEdit(account) {
    setEditing(account)
    setValues({
      account_code: account.account_code,
      account_name: account.account_name,
      account_type: account.account_type,
      account_subtype: account.account_subtype,
      description: account.description || '',
    })
    setError('')
  }

  const mappingByMethod = new Map(mappings.map((mapping) => [mapping.payment_method, mapping]))

  return (
    <section className="accounting-page">
      <div className="page-eyebrow mb-2">Financial workspace</div>
      <div className="mb-4">
        <h1 className="page-title mb-2">Chart of accounts</h1>
        <p className="accounting-subtitle mb-0">Manage account names, categories, and customer payment destinations.</p>
      </div>
      <AccountingNav />

      {error && <div className="alert alert-danger" role="alert">{error}</div>}
      {notice && <div className="alert alert-success" role="status">{notice}</div>}

      <div className="row g-4 mb-4">
        <div className="col-xl-5">
          <form className="accounting-card accounting-card-body h-100" onSubmit={saveAccount}>
            <h2 className="bill-section-title mb-3">{editing ? 'Edit account' : 'Add account'}</h2>
            <div className="row g-3">
              <div className="col-md-6">
                <label className="form-label" htmlFor="account-code">Account code</label>
                <input
                  className="form-control"
                  disabled={Boolean(editing)}
                  id="account-code"
                  maxLength={32}
                  onChange={(event) => setValues((current) => ({ ...current, account_code: event.target.value.toUpperCase() }))}
                  required
                  value={values.account_code}
                />
              </div>
              <div className="col-md-6">
                <label className="form-label" htmlFor="account-name">Account name</label>
                <input
                  className="form-control"
                  id="account-name"
                  maxLength={120}
                  onChange={(event) => setValues((current) => ({ ...current, account_name: event.target.value }))}
                  required
                  value={values.account_name}
                />
              </div>
              <div className="col-md-6">
                <label className="form-label" htmlFor="account-type">Account type</label>
                <select
                  className="form-select"
                  disabled={Boolean(editing)}
                  id="account-type"
                  onChange={(event) => setValues((current) => ({ ...current, account_type: event.target.value }))}
                  value={values.account_type}
                >
                  {accountTypes.map((type) => <option key={type} value={type}>{type}</option>)}
                </select>
              </div>
              <div className="col-md-6">
                <label className="form-label" htmlFor="account-subtype">Sub-type</label>
                <input
                  className="form-control"
                  id="account-subtype"
                  maxLength={32}
                  onChange={(event) => setValues((current) => ({ ...current, account_subtype: event.target.value }))}
                  required
                  value={values.account_subtype}
                />
              </div>
              <div className="col-12">
                <label className="form-label" htmlFor="account-description">Description</label>
                <textarea
                  className="form-control"
                  id="account-description"
                  maxLength={500}
                  onChange={(event) => setValues((current) => ({ ...current, description: event.target.value }))}
                  rows={2}
                  value={values.description}
                />
              </div>
            </div>
            <div className="d-flex justify-content-end gap-2 mt-3">
              {editing && <button className="btn btn-outline-secondary" onClick={resetForm} type="button">Cancel edit</button>}
              <button className="btn customer-primary-button" disabled={isSaving} type="submit">
                {isSaving ? 'Saving…' : editing ? 'Save changes' : 'Add account'}
              </button>
            </div>
          </form>
        </div>
        <div className="col-xl-7">
          <div className="accounting-card h-100">
            <div className="accounting-card-heading">
              <h2 className="bill-section-title mb-1">Customer payment account mappings</h2>
              <p className="accounting-muted mb-0">Select the cash or bank account for each recorded payment method.</p>
            </div>
            <div className="accounting-card-body">
              {paymentMethods.map((method) => {
                const current = mappingByMethod.get(method)
                return (
                  <div className="row align-items-center g-2 mb-3" key={method}>
                    <label className="col-sm-4 form-label mb-0" htmlFor={`payment-${method}`}>{method}</label>
                    <div className="col-sm-8">
                      <select
                        className="form-select"
                        disabled={!settlementAccounts.length}
                        id={`payment-${method}`}
                        onChange={(event) => changeMapping(method, event.target.value)}
                        value={current?.account_id || ''}
                      >
                        <option value="" disabled>Select cash or bank account</option>
                        {settlementAccounts.map((account) => (
                          <option key={account.account_code} value={account.account_id}>{account.account_name}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </div>
      </div>

      <div className="accounting-card">
        <div className="accounting-card-heading">
          <h2 className="bill-section-title mb-1">Accounts</h2>
          <p className="accounting-muted mb-0">{accounts.length.toLocaleString('en-IN')} accounts</p>
        </div>
        {isLoading ? (
          <div className="customer-state-panel" role="status"><h3>Loading accounts</h3></div>
        ) : accounts.length === 0 ? (
          <div className="customer-state-panel"><h3>No accounts found</h3></div>
        ) : (
          <div className="table-responsive">
            <table className="table accounting-table align-middle mb-0">
              <thead>
                <tr>
                  <th scope="col">Code</th>
                  <th scope="col">Account</th>
                  <th scope="col">Type</th>
                  <th scope="col">Sub-type</th>
                  <th scope="col">Status</th>
                  <th scope="col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {accounts.map((account) => (
                  <tr key={account.account_code}>
                    <td className="fw-semibold">{account.account_code}</td>
                    <td>{account.account_name}</td>
                    <td className="text-capitalize">{account.account_type}</td>
                    <td className="text-capitalize">{account.account_subtype.replaceAll('_', ' ')}</td>
                    <td>{account.is_active ? 'Active' : 'Archived'}</td>
                    <td className="d-flex gap-2">
                      <button className="btn btn-outline-secondary btn-sm" onClick={() => beginEdit(account)} type="button">Edit</button>
                      {account.is_active && !account.is_system && (
                        <button className="btn btn-outline-danger btn-sm" onClick={() => archiveAccount(account)} type="button">Archive</button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}

export default AccountingAccountsPage
