import { useMemo, useState } from 'react'
import AccountingDateRangeContext from './accountingDateRangeContext.js'

function initialDateRange() {
  return { startDate: '', endDate: '' }
}

export default function AccountingDateRangeProvider({ children }) {
  const [dateRange, setDateRange] = useState(initialDateRange)
  const [draftDateRange, setDraftDateRange] = useState(dateRange)

  const value = useMemo(
    () => ({
      dateRange,
      draftDateRange,
      setDraftDateRange,
      applyDateRange: () => setDateRange({ ...draftDateRange }),
      clearDateRange: () => {
        const allDates = { startDate: '', endDate: '' }
        setDateRange(allDates)
        setDraftDateRange(allDates)
      },
    }),
    [dateRange, draftDateRange],
  )

  return (
    <AccountingDateRangeContext.Provider value={value}>
      {children}
    </AccountingDateRangeContext.Provider>
  )
}

