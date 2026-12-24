import assert from 'node:assert/strict'
import test from 'node:test'
import {
  buildBillItemPatch,
  buildCreateBillItem,
  emptyBillItem,
  getBillItemErrors,
} from './billItemFormUtils.js'
import { todayDateInputValue } from '../services/accountingFormat.js'

test('bill item creation sends numeric rate and decimal quantity without an amount', () => {
  assert.equal(emptyBillItem().date, todayDateInputValue())
  const item = {
    ...emptyBillItem(),
    name: 'Excavation',
    rate: '10000',
    unit: '2.700',
  }
  const payload = buildCreateBillItem(item)

  assert.equal(payload.rate, 10000)
  assert.equal(payload.unit, 2.7)
  assert.equal(payload.date, todayDateInputValue())
  assert.equal(Object.hasOwn(payload, 'amount'), false)
})

test('bill item validation rejects quantity precision beyond three decimals', () => {
  const errors = getBillItemErrors({
    ...emptyBillItem(),
    name: 'Excavation',
    rate: '10000',
    unit: '2.7001',
  })

  assert.match(errors.unit, /three decimal places/i)
})

test('bill item patch recalculates through numeric measurement fields', () => {
  const initial = {
    ...emptyBillItem(),
    name: 'Excavation',
    rate: '10000',
    unit: '2.700',
  }
  const changed = { ...initial, unit: '2.500' }
  const patch = buildBillItemPatch(changed, initial)

  assert.deepEqual(patch, { unit: 2.5 })
  assert.equal(Object.hasOwn(patch, 'amount'), false)
})
