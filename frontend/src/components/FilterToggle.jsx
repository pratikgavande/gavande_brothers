import './FilterToggle.css'

function FilterToggle({
  active = false,
  className = '',
  disabled = false,
  expanded,
  onClick,
}) {
  return (
    <button
      aria-expanded={expanded}
      className={`btn app-filter-toggle ${className}${expanded ? ' is-open' : ''}${active ? ' has-filter' : ''}`.trim()}
      disabled={disabled}
      onClick={onClick}
      type="button"
    >
      <i className="bi bi-funnel" aria-hidden="true" />
      <span>Filters</span>
      <i className={`bi bi-chevron-${expanded ? 'up' : 'down'}`} aria-hidden="true" />
    </button>
  )
}

export default FilterToggle
