import assert from 'node:assert/strict'
import test from 'node:test'
import { expenseCategoryLabel, formatAccountingCurrency } from './accountingFormat.js'

test('formats accounting amounts with exact paise and Indian grouping', () => {
  assert.equal(formatAccountingCurrency('123456.78'), '₹1,23,456.78')
  assert.equal(formatAccountingCurrency('-12.34'), '-₹12.34')
})

test('shows the configured expense category label', () => {
  assert.equal(expenseCategoryLabel('Maintenance & Repairs'), 'Maintenance & Repairs')
})
