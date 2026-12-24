import './SearchControl.css'

export function SearchInput({
  ariaLabel,
  children,
  id,
  maxLength,
  onChange,
  placeholder,
  value,
}) {
  return (
    <div className="input-group app-search-input-group">
      <span className="input-group-text">
        <i className="bi bi-search" aria-hidden="true" />
      </span>
      <input
        aria-label={ariaLabel}
        className="form-control"
        id={id}
        maxLength={maxLength}
        onChange={onChange}
        placeholder={placeholder}
        type="search"
        value={value}
      />
      {children}
    </div>
  )
}

function SearchControl({
  ariaLabel,
  className = '',
  disabled = false,
  id,
  label,
  maxLength,
  onChange,
  onClear,
  onSubmit,
  placeholder,
  showClear = false,
  value,
}) {
  return (
    <form
      className={`app-search-form ${className}`.trim()}
      onSubmit={onSubmit}
      role="search"
    >
      <label className="visually-hidden" htmlFor={id}>{label}</label>
      <div className="app-search-controls">
        <SearchInput
          ariaLabel={ariaLabel}
          id={id}
          maxLength={maxLength}
          onChange={onChange}
          placeholder={placeholder}
          value={value}
        >
          {showClear && onClear && (
            <button
              aria-label="Clear search"
              className="btn app-search-clear"
              onClick={onClear}
              type="button"
            >
              <i className="bi bi-x-lg" aria-hidden="true" />
            </button>
          )}
        </SearchInput>
        <button className="btn app-search-button" disabled={disabled} type="submit">
          <i className="bi bi-search" aria-hidden="true" />
          <span>Search</span>
        </button>
      </div>
    </form>
  )
}

export default SearchControl
