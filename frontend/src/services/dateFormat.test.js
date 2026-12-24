import assert from 'node:assert/strict'
import test from 'node:test'
import { formatDisplayDate } from './dateFormat.js'

test('formats display dates consistently as day, short month, and year', () => {
  assert.equal(formatDisplayDate('2026-12-09'), '09 Dec 2026')
  assert.equal(formatDisplayDate('2026-12-09T00:00:00Z'), '09 Dec 2026')
})

test('uses a placeholder for missing or invalid dates', () => {
  assert.equal(formatDisplayDate('not-a-date'), '—')
  assert.equal(formatDisplayDate(null), '—')
})
