import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../context/useAuth.js'

const pageTitles = {
  '/': 'Overview',
  '/customers': 'Customer Management',
  '/bills': 'Bills',
  '/bill-items': 'Bill items',
  '/accounting': 'Accounting',
  '/users-roles': 'Users & roles',
  '/profile': 'My Profile',
}

function TopNavbar({ onMenuClick }) {
  const { pathname } = useLocation()
  const { user, logout } = useAuth()
  const [profileMenuOpen, setProfileMenuOpen] = useState(false)
  const profileMenuRef = useRef(null)
  const isLedgerPage = pathname === '/ledger' || pathname.startsWith('/ledger/')
  const pageTitle = pathname.startsWith('/customers/')
    ? 'Customer Management'
    : pathname.startsWith('/ledger/')
      ? 'Customer Ledger'
      : pathname.startsWith('/bills/') && pathname.includes('/items')
        ? 'Bill items'
        : pathname.startsWith('/bills/')
          ? 'Bills'
          : pathname.startsWith('/bill-items/')
            ? 'Bill items'
            : pathname.startsWith('/accounting/')
              ? 'Accounting'
              : pageTitles[pathname] ?? 'Workspace'
  const roleLabel = user?.role?.name
    ?? (user?.role?.code === 'superadmin' ? 'Administrator' : 'Team member')

  useEffect(() => {
    if (!profileMenuOpen) return undefined

    function handlePointerDown(event) {
      if (!profileMenuRef.current?.contains(event.target)) {
        setProfileMenuOpen(false)
      }
    }

    function handleKeyDown(event) {
      if (event.key === 'Escape') setProfileMenuOpen(false)
    }

    document.addEventListener('pointerdown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [profileMenuOpen])

  function closeProfileMenu() {
    setProfileMenuOpen(false)
  }

  return (
    <header className="topbar">
      <div className="topbar-context">
        <button
          type="button"
          className="topbar-menu-button"
          aria-label="Open navigation menu"
          onClick={onMenuClick}
        >
          <i className="bi bi-list" aria-hidden="true" />
        </button>
        <span aria-hidden="true" className="topbar-title-accent" />
        <div className="topbar-heading">
          <div className="topbar-title">{pageTitle}</div>
          <div className="topbar-subtitle">
            {isLedgerPage ? 'Customer-wise billing, receipts, and balances' : 'Gavande Bros Billing System'}
          </div>
        </div>
      </div>
      <div className="topbar-actions">
        <span className="topbar-notification" aria-hidden="true">
          <i className="bi bi-bell" />
          <span className="topbar-notification-dot" />
        </span>
        <span aria-hidden="true" className="topbar-divider" />
        <div className="topbar-profile" ref={profileMenuRef}>
          <button
            type="button"
            className="topbar-profile-trigger"
            aria-haspopup="menu"
            aria-expanded={profileMenuOpen}
            aria-label="Open profile menu"
            onClick={() => setProfileMenuOpen((isOpen) => !isOpen)}
          >
            <span className="topbar-user-copy">
              <span className="topbar-user-name">{user?.full_name ?? user?.email}</span>
              <span className="topbar-user-role">{roleLabel}</span>
            </span>
            <span className="avatar" aria-hidden="true">
              {user?.full_name?.trim()?.charAt(0)?.toUpperCase() ?? 'U'}
            </span>
            <i className="bi bi-chevron-down topbar-profile-chevron" aria-hidden="true" />
          </button>
          {profileMenuOpen && (
            <div className="profile-dropdown" role="menu" aria-label="Account options">
              <div className="profile-dropdown-identity">
                <strong>{user?.full_name ?? user?.email}</strong>
                <span>{roleLabel}</span>
                <span>{user?.email}</span>
              </div>
              <div className="profile-dropdown-divider" />
              <Link
                className="profile-dropdown-item"
                to="/profile"
                role="menuitem"
                onClick={closeProfileMenu}
              >
                <i className="bi bi-person-circle" aria-hidden="true" />
                My Profile
              </Link>
              <Link
                className="profile-dropdown-item"
                to="/profile?edit=1#personal-information"
                role="menuitem"
                onClick={closeProfileMenu}
              >
                <i className="bi bi-pencil-square" aria-hidden="true" />
                Edit Profile
              </Link>
              <Link
                className="profile-dropdown-item"
                to="/profile#change-password"
                role="menuitem"
                onClick={closeProfileMenu}
              >
                <i className="bi bi-shield-lock" aria-hidden="true" />
                Change Password
              </Link>
              <div className="profile-dropdown-divider" />
              <button
                className="profile-dropdown-item profile-dropdown-signout"
                type="button"
                role="menuitem"
                onClick={() => {
                  closeProfileMenu()
                  logout()
                }}
              >
                <i className="bi bi-box-arrow-right" aria-hidden="true" />
                Sign out
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  )
}

export default TopNavbar
