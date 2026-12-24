import assert from 'node:assert/strict'
import test from 'node:test'
import {
  calculateBillItemsTotal,
  createBillPayload,
  emptyBillForm,
  getCreateBillErrors,
} from './billFormUtils.js'
import { emptyBillItem } from './billItemFormUtils.js'
import { todayDateInputValue } from '../services/accountingFormat.js'

test('create bill payload includes items and derives its total', () => {
  assert.equal(emptyBillForm().date, todayDateInputValue())

  const values = {
    ...emptyBillForm(),
    customer_id: '7',
    date: '2026-11-10',
    engineers_name: 'Engineer',
    site_name: 'Site',
    location: 'Pune',
  }
  const items = [
    { ...emptyBillItem(), name: 'Excavation', rate: '10000', unit: '2.700', date: '2026-12-01' },
    { ...emptyBillItem(), name: 'Material', rate: '16000', unit: '2.400' },
  ]
  values.include_cgst_sgst = true
  const payload = createBillPayload(values, [{ customer_id: 7 }], items)

  assert.equal(Object.hasOwn(payload, 'bill_no'), false)
  assert.equal(Object.hasOwn(payload, 'amount'), false)
  assert.equal(Object.hasOwn(payload, 'gst_amount'), false)
  assert.equal(Object.hasOwn(payload, 'amount_received'), false)
  assert.equal(Object.hasOwn(payload, 'amount_pending'), false)
  assert.equal(Object.hasOwn(payload, 'item_count'), false)
  assert.equal(payload.include_cgst_sgst, true)
  assert.equal(payload.gst_status, 0)
  assert.equal(Object.hasOwn(payload, 'payment_status'), false)
  assert.equal(Object.hasOwn(payload, 'payment_date'), false)
  assert.equal(Object.hasOwn(payload, 'payment_method'), false)
  assert.equal(payload.items.length, 2)
  assert.equal(payload.items[0].rate, 10000)
  assert.equal(payload.items[0].unit, 2.7)
  assert.equal(Object.hasOwn(payload.items[0], 'amount'), false)
  assert.equal(payload.items[0].date, '2026-12-01')
  assert.equal(payload.items[1].date, todayDateInputValue())
  assert.equal(calculateBillItemsTotal(items), 65400)
  assert.equal(calculateBillItemsTotal(items, true), 77172)
})

test('create bill payload excludes legacy payment details and does not require confirmation', () => {
  const values = {
    ...emptyBillForm(),
    customer_id: '7',
    date: '2026-11-10',
    amount_received: '100',
    payment_date: '2026-11-10',
    payment_method: 'UPI',
    zero_payment_confirmed: false,
    engineers_name: 'Engineer',
    site_name: 'Site',
    location: 'Pune',
  }
  const item = {
    ...emptyBillItem(),
    name: 'Work',
    rate: '100',
    unit: '1',
  }
  const payload = createBillPayload(values, [{ customer_id: 7 }], [item])

  for (const field of [
    'amount_received',
    'amount_pending',
    'payment_date',
    'payment_method',
    'payment_status',
    'zero_payment_confirmed',
  ]) {
    assert.equal(Object.hasOwn(payload, field), false)
  }
})

test('bill creation rejects zero items and invalid item data', () => {
  const values = {
    ...emptyBillForm(),
    customer_id: '7',
    date: '2026-11-10',
  }
  const customers = [{ customer_id: 7 }]

  assert.match(getCreateBillErrors(values, customers).items, /at least one/i)
  assert.throws(
    () => createBillPayload(values, customers, [emptyBillItem()]),
    /Item name is required/,
  )
})

test('bill creation rejects item totals outside the bill amount range', () => {
  const values = {
    ...emptyBillForm(),
    customer_id: '7',
    date: '2026-11-10',
  }
  const item = {
    ...emptyBillItem(),
    name: 'Large amount',
    rate: '2147483647',
    unit: '1',
  }
  const secondItem = { ...emptyBillItem(), name: 'Second', rate: '1', unit: '1' }

  assert.match(
    getCreateBillErrors(values, [{ customer_id: 7 }], [item, secondItem]).items,
    /item total/i,
  )
})
