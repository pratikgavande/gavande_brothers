import { formatCustomerMoney } from './customerLedgerFormat.js'
import { formatDisplayDate } from './dateFormat.js'

export function formatAccountingCurrency(value) {
  return formatCustomerMoney(value)
}

export function formatAccountingDate(value) {
  return formatDisplayDate(value)
}

export function todayDateInputValue() {
  const now = new Date()
  return new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 10)
}

export function expenseCategoryLabel(category) {
  return {
    office: 'Office',
    site: 'Site',
    employee_salary: 'Employee salary',
    other: 'Other',
    'Site Expenses': 'Site Expenses',
    'Office Expenses': 'Office Expenses',
    'Employee Salary': 'Employee Salary',
    'Maintenance & Repairs': 'Maintenance & Repairs',
    'Travel & Conveyance': 'Travel & Conveyance',
  }[category] ?? category
}
