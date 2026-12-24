import assert from 'node:assert/strict'
import test from 'node:test'
import apiClient from './apiClient.js'
import {
  customerLedgerEntryAmounts,
  customerLedgerSummaryAmounts,
  formatLedgerCellAmount,
  formatCustomerMoney,
} from './customerLedgerFormat.js'
import { updateCustomerPayment } from './customerLedgerService.js'

test('formats decimal rupee amounts without losing paise', () => {
  assert.equal(formatCustomerMoney('123456.78'), '₹1,23,456.78')
  assert.equal(formatCustomerMoney('0.05'), '₹0.05')
  assert.equal(formatCustomerMoney('-12.34'), '-₹12.34')
})

test('rejects values that are not fixed-precision decimal amounts', () => {
  for (const value of ['12', '12.3', '12.345', '₹12.34']) {
    assert.throws(() => formatCustomerMoney(value), /invalid money amount/)
  }
})

test('presents billed, received, and pending summary values with clear labels', () => {
  assert.deepEqual(customerLedgerSummaryAmounts({
    current_total_debit: '76026.00',
    current_total_credit: '11000.00',
    closing_balance: '65026.00',
  }), {
    totalBilled: '76026.00',
    totalAmountReceived: '11000.00',
    amountPending: '65026.00',
  })
})

test('shows payment and TDS amounts separately from billed amounts without debit/credit labels', () => {
  assert.deepEqual(customerLedgerEntryAmounts({
    debit: '50000.00',
    credit: '0.00',
    balance: '50000.00',
  }), {
    receivedOrTds: '0.00',
    billAmount: '50000.00',
    balance: '50000.00',
  })
  assert.deepEqual(customerLedgerEntryAmounts({
    debit: '0.00',
    credit: '10000.00',
    balance: '40000.00',
  }), {
    receivedOrTds: '10000.00',
    billAmount: '0.00',
    balance: '40000.00',
  })
  assert.equal(formatLedgerCellAmount('0.00'), '—')
  assert.equal(formatLedgerCellAmount('10000.00'), '₹10,000.00')
})

test('updates the existing payment identified by its receipt number', async () => {
  const originalPatch = apiClient.patch
  const payload = {
    amount_received: '250.00',
    tds_amount: '10.00',
    payment_date: '2026-12-08',
    payment_method: 'UPI',
    remarks: 'Updated receipt',
  }
  apiClient.patch = async (url, requestPayload) => {
    assert.equal(url, '/customers/17/payments/000123')
    assert.deepEqual(requestPayload, payload)
    return {
      data: {
        success: true,
        message: 'Customer payment updated successfully',
        data: {
          receipt_number: 'REC/000123',
          ...payload,
        },
      },
    }
  }

  try {
    const updated = await updateCustomerPayment(17, 'REC/000123', payload)
    assert.equal(updated.receipt_number, 'REC/000123')
  } finally {
    apiClient.patch = originalPatch
  }
})

test('rejects invalid payment receipt references before sending an update', async () => {
  await assert.rejects(
    updateCustomerPayment(17, '17', {
      amount_received: '250.00',
      tds_amount: '10.00',
      payment_date: '2026-12-08',
      payment_method: 'UPI',
      remarks: '',
    }),
    /Payment reference is invalid/,
  )
})
