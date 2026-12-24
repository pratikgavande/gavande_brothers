const integerFormatter = new Intl.NumberFormat('en-IN')
const MONEY_PATTERN = /^-?\d+\.\d{2}$/

export function formatCustomerMoney(value) {
  if (typeof value !== 'string' || !MONEY_PATTERN.test(value)) {
    throw new Error('Cannot format an invalid money amount.')
  }
  const cents = BigInt(value.replace('.', ''))
  const negative = cents < 0n
  const absolute = negative ? -cents : cents
  const whole = absolute / 100n
  const fraction = String(absolute % 100n).padStart(2, '0')
  return `${negative ? '-₹' : '₹'}${integerFormatter.format(whole)}.${fraction}`
}

export function customerLedgerSummaryAmounts(ledger) {
  return {
    totalBilled: ledger.current_total_debit,
    totalAmountReceived: ledger.current_total_credit,
    amountPending: ledger.closing_balance,
  }
}

export function customerLedgerEntryAmounts(entry) {
  return {
    receivedOrTds: entry.credit,
    billAmount: entry.debit,
    balance: entry.balance,
  }
}

export function formatLedgerCellAmount(value) {
  return value === '0.00' ? '—' : formatCustomerMoney(value)
}
