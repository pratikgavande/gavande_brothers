import { NavLink } from 'react-router-dom'
import { useAuth } from '../context/useAuth.js'

const navigation = [
  { label: 'Overview', path: '/', icon: 'bi-grid-1x2' },
  { label: 'Customer Management', path: '/customers', icon: 'bi-people' },
  { label: 'Ledger', path: '/ledger', icon: 'bi-book-half' },
  { label: 'Bills', path: '/bills', icon: 'bi-receipt' },
  { label: 'Bill items', path: '/bill-items', icon: 'bi-list-check' },
  { label: 'Accounting', path: '/accounting', icon: 'bi-journal-text' },
  { label: 'Users & roles', path: '/users-roles', icon: 'bi-shield-check' },
]

function Sidebar({ isOpen, onNavigate }) {
  const { user } = useAuth()
  const visibleNavigation = navigation.filter(
    (item) => item.path !== '/accounting' || user?.role?.code === 'superadmin',
  )

  return (
    <aside className={`sidebar d-flex flex-column ${isOpen ? 'is-open' : ''}`}>
      <div className="sidebar-brand d-flex align-items-center gap-2">
        <img className="brand-logo" src="/logo.png" alt="Gavande Brothers logo" />
        <div>
          <div className="brand-name">Gavande Bros</div>
          <div className="brand-caption">Billing management</div>
        </div>
      </div>

      <div className="nav-section-label">Workspace</div>
      <nav className="nav flex-column" aria-label="Main navigation">
        {visibleNavigation.map((item) => (
          <NavLink
            key={item.path}
            to={item.path}
            end={item.path === '/'}
            className={({ isActive }) => `nav-link${isActive ? ' active' : ''}`}
            onClick={onNavigate}
          >
            <i className={`bi ${item.icon}`} aria-hidden="true" />
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>

      <div className="sidebar-footer">
        <i className="bi bi-geo-alt me-2" aria-hidden="true" />
        Land surveying services
      </div>
    </aside>
  )
}

export default Sidebar
