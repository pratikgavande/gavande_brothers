import { NavLink } from 'react-router-dom'

const links = [
  { label: 'Overview', path: '/accounting', end: true },
  { label: 'Income', path: '/accounting/income' },
  { label: 'Expenses', path: '/accounting/expenses' },
]

function AccountingNav() {
  return (
    <nav className="accounting-nav nav nav-pills mb-4" aria-label="Accounting sections">
      {links.map((link) => (
        <NavLink
          className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
          end={link.end}
          key={link.path}
          to={link.path}
        >
          {link.label}
        </NavLink>
      ))}
    </nav>
  )
}

export default AccountingNav
