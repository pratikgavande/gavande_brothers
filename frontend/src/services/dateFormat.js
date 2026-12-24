const displayDateFormatter = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
})

export function formatDisplayDate(value) {
  if (value == null || value === '') return '—'
  const text = value instanceof Date ? '' : String(value).trim()
  const dateOnly = text.match(/^\d{4}-\d{2}-\d{2}/)?.[0]
  const date = value instanceof Date
    ? value
    : new Date(dateOnly ? `${dateOnly}T00:00:00Z` : text)
  return Number.isNaN(date.getTime()) ? '—' : displayDateFormatter.format(date)
}
