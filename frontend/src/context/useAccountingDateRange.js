import { useContext } from 'react'
import AccountingDateRangeContext from './accountingDateRangeContext.js'

export default function useAccountingDateRange() {
  const context = useContext(AccountingDateRangeContext)
  if (!context) {
    throw new Error('useAccountingDateRange must be used within AccountingDateRangeProvider.')
  }
  return context
}
