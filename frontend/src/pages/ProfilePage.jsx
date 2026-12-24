import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/useAuth.js'
import { formatDisplayDate } from '../services/dateFormat.js'
import { fetchProfile, updatePassword, updateProfile } from '../services/profileService.js'
import './ProfilePage.css'

const emptyPasswords = {
  current_password: '',
  new_password: '',
  confirm_password: '',
}

function getErrorMessage(error, fallback) {
  if (error.response?.status === 409) {
    return 'That email address is already associated with another account.'
  }
  return error.response?.data?.error || error.message || fallback
}

function ProfilePage() {
  const location = useLocation()
  const navigate = useNavigate()
  const { updateUser } = useAuth()
  const [profile, setProfile] = useState(null)
  const [formValues, setFormValues] = useState({ full_name: '', email: '' })
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [isLocallyEditing, setIsLocallyEditing] = useState(false)
  const [isSavingProfile, setIsSavingProfile] = useState(false)
  const [profileMessage, setProfileMessage] = useState(null)
  const [passwords, setPasswords] = useState(emptyPasswords)
  const [visiblePasswords, setVisiblePasswords] = useState({})
  const [isSavingPassword, setIsSavingPassword] = useState(false)
  const [passwordMessage, setPasswordMessage] = useState(null)
  const profileNameInput = useRef(null)
  const currentPasswordInput = useRef(null)
  const isEditing = new URLSearchParams(location.search).get('edit') === '1' || isLocallyEditing

  useEffect(() => {
    const controller = new AbortController()
    fetchProfile({ signal: controller.signal })
      .then((currentProfile) => {
        if (controller.signal.aborted) return
        setProfile(currentProfile)
        setFormValues({
          full_name: currentProfile.full_name ?? '',
          email: currentProfile.email ?? '',
        })
      })
      .catch((error) => {
        if (!controller.signal.aborted) {
          setLoadError(getErrorMessage(error, 'Could not load your profile.'))
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setIsLoading(false)
      })

    return () => controller.abort()
  }, [])

  useEffect(() => {
    if (!profile || isLoading) return
    if (location.hash === '#change-password') {
      document.getElementById('change-password')?.scrollIntoView({ behavior: 'smooth' })
      currentPasswordInput.current?.focus({ preventScroll: true })
    } else if (location.hash === '#personal-information') {
      document.getElementById('personal-information')?.scrollIntoView({ behavior: 'smooth' })
    }
  }, [location.hash, profile, isLoading])

  useEffect(() => {
    if (isEditing) profileNameInput.current?.focus()
  }, [isEditing])

  function startEditing() {
    setFormValues({
      full_name: profile.full_name ?? '',
      email: profile.email ?? '',
    })
    setProfileMessage(null)
    setIsLocallyEditing(true)
  }

  function cancelEditing() {
    setFormValues({
      full_name: profile.full_name ?? '',
      email: profile.email ?? '',
    })
    setProfileMessage(null)
    setIsLocallyEditing(false)
    navigate('/profile#personal-information', { replace: true })
  }

  async function saveProfile(event) {
    event.preventDefault()
    setProfileMessage(null)
    const fullName = formValues.full_name.trim()
    const email = formValues.email.trim()
    if (!fullName || !email) {
      setProfileMessage({ type: 'error', text: 'Full name and email address are required.' })
      return
    }

    setIsSavingProfile(true)
    try {
      const updatedProfile = await updateProfile({ full_name: fullName, email })
      setProfile(updatedProfile)
      setFormValues({
        full_name: updatedProfile.full_name,
        email: updatedProfile.email,
      })
      updateUser(updatedProfile)
      setIsLocallyEditing(false)
      navigate('/profile#personal-information', { replace: true })
      setProfileMessage({ type: 'success', text: 'Profile updated successfully.' })
    } catch (error) {
      setProfileMessage({
        type: 'error',
        text: getErrorMessage(error, 'Could not update your profile.'),
      })
    } finally {
      setIsSavingProfile(false)
    }
  }

  async function savePassword(event) {
    event.preventDefault()
    setPasswordMessage(null)
    if (
      !passwords.current_password ||
      !passwords.new_password ||
      !passwords.confirm_password
    ) {
      setPasswordMessage({ type: 'error', text: 'All password fields are required.' })
      return
    }
    if (passwords.new_password !== passwords.confirm_password) {
      setPasswordMessage({ type: 'error', text: 'The new passwords do not match.' })
      return
    }

    setIsSavingPassword(true)
    try {
      await updatePassword({
        current_password: passwords.current_password,
        new_password: passwords.new_password,
      })
      setPasswords(emptyPasswords)
      setVisiblePasswords({})
      setPasswordMessage({ type: 'success', text: 'Password updated successfully.' })
    } catch (error) {
      setPasswordMessage({
        type: 'error',
        text: getErrorMessage(error, 'Could not update your password.'),
      })
    } finally {
      setIsSavingPassword(false)
    }
  }

  function togglePasswordVisibility(field) {
    setVisiblePasswords((current) => ({ ...current, [field]: !current[field] }))
  }

  function renderPasswordField(label, field, placeholder, inputRef) {
    const isVisible = Boolean(visiblePasswords[field])
    return (
      <div className="profile-password-field">
        <label className="profile-field-label" htmlFor={`profile-${field}`}>
          {label} <span aria-hidden="true">*</span>
        </label>
        <div className="profile-password-input">
          <input
            ref={inputRef}
            autoComplete={field === 'current_password' ? 'current-password' : 'new-password'}
            className="form-control"
            id={`profile-${field}`}
            onChange={(event) => {
              setPasswords((current) => ({ ...current, [field]: event.target.value }))
            }}
            placeholder={placeholder}
            required
            type={isVisible ? 'text' : 'password'}
            value={passwords[field]}
          />
          <button
            type="button"
            aria-label={isVisible ? `Hide ${label.toLowerCase()}` : `Show ${label.toLowerCase()}`}
            onClick={() => togglePasswordVisibility(field)}
          >
            <i className={`bi ${isVisible ? 'bi-eye' : 'bi-eye-slash'}`} aria-hidden="true" />
          </button>
        </div>
      </div>
    )
  }

  if (isLoading) {
    return <div className="profile-state" role="status">Loading your profile…</div>
  }
  if (loadError) {
    return <div className="profile-state profile-state-error" role="alert">{loadError}</div>
  }

  const roleName = profile.role?.name
    ?? (profile.role?.code === 'superadmin' ? 'Administrator' : 'Team member')
  const initial = profile.full_name?.trim()?.charAt(0)?.toUpperCase() || 'U'

  return (
    <div className="profile-page">
      <header className="profile-page-heading">
        <div className="profile-page-heading-icon">
          <i className="bi bi-person-circle" aria-hidden="true" />
        </div>
        <div>
          <h1>My Profile</h1>
          <p>Manage your profile and account settings.</p>
        </div>
      </header>

      <div className="profile-overview">
        <aside className="profile-photo-card" aria-label="Profile photo">
          <div className="profile-initial-avatar" aria-label={`Initial ${initial}`} role="img">
            {initial}
          </div>
        </aside>

        <form
          className="profile-information-card"
          id="personal-information"
          onSubmit={saveProfile}
        >
          <div className="profile-card-header">
            <div className="profile-card-title">
              <i className="bi bi-person-fill" aria-hidden="true" />
              <h2>Personal Information</h2>
            </div>
            {isEditing ? (
              <div className="profile-card-actions">
                <button className="profile-button profile-button-secondary" type="button" onClick={cancelEditing}>
                  Cancel
                </button>
                <button className="profile-button" disabled={isSavingProfile} type="submit">
                  <i className="bi bi-check2" aria-hidden="true" />
                  {isSavingProfile ? 'Saving…' : 'Save Changes'}
                </button>
              </div>
            ) : (
              <button className="profile-button profile-button-light" type="button" onClick={startEditing}>
                <i className="bi bi-pencil-fill" aria-hidden="true" />
                Edit Profile
              </button>
            )}
          </div>

          <div className="profile-information-body">
            {profileMessage && (
              <div className={`profile-message ${profileMessage.type}`} role={profileMessage.type === 'error' ? 'alert' : 'status'}>
                {profileMessage.text}
              </div>
            )}
            <div className="profile-information-grid">
              <div className="profile-information-field">
                <i className="bi bi-person-fill" aria-hidden="true" />
                <div>
                  {isEditing ? (
                    <>
                      <label className="profile-field-label" htmlFor="profile-full-name">Full Name</label>
                      <input
                        ref={profileNameInput}
                        autoComplete="name"
                        className="form-control"
                        id="profile-full-name"
                        maxLength={150}
                        onChange={(event) => setFormValues((current) => ({
                          ...current,
                          full_name: event.target.value,
                        }))}
                        required
                        value={formValues.full_name}
                      />
                    </>
                  ) : (
                    <>
                      <span className="profile-field-label">Full Name</span>
                      <span className="profile-field-value">{profile.full_name}</span>
                    </>
                  )}
                </div>
              </div>
              <div className="profile-information-field">
                <i className="bi bi-envelope-fill" aria-hidden="true" />
                <div>
                  {isEditing ? (
                    <>
                      <label className="profile-field-label" htmlFor="profile-email">Email Address</label>
                      <input
                        autoComplete="email"
                        className="form-control"
                        id="profile-email"
                        maxLength={191}
                        onChange={(event) => setFormValues((current) => ({
                          ...current,
                          email: event.target.value,
                        }))}
                        required
                        type="email"
                        value={formValues.email}
                      />
                    </>
                  ) : (
                    <>
                      <span className="profile-field-label">Email Address</span>
                      <span className="profile-field-value">{profile.email}</span>
                    </>
                  )}
                </div>
              </div>
              <div className="profile-information-field">
                <i className="bi bi-shield-fill" aria-hidden="true" />
                <div>
                  <span className="profile-field-label">Role</span>
                  <span className="profile-field-value">{roleName}</span>
                </div>
              </div>
              <div className="profile-information-field">
                <i className="bi bi-hash" aria-hidden="true" />
                <div>
                  <span className="profile-field-label">User ID</span>
                  <span className="profile-field-value">#{profile.id}</span>
                </div>
              </div>
              <div className="profile-information-field">
                <i className="bi bi-calendar3" aria-hidden="true" />
                <div>
                  <span className="profile-field-label">Account Created On</span>
                  <span className="profile-field-value">{formatDisplayDate(profile.created_at)}</span>
                </div>
              </div>
              <div className="profile-information-field">
                <i className={`bi ${profile.is_active ? 'bi-check-circle-fill' : 'bi-x-circle-fill'} ${profile.is_active ? 'is-active' : 'is-inactive'}`} aria-hidden="true" />
                <div>
                  <span className="profile-field-label">Status</span>
                  <span className={`profile-status ${profile.is_active ? 'is-active' : 'is-inactive'}`}>
                    {profile.is_active ? 'Active' : 'Inactive'}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </form>
      </div>

      <section className="profile-password-card" id="change-password">
        <header className="profile-card-header">
          <div className="profile-card-title">
            <i className="bi bi-lock-fill" aria-hidden="true" />
            <div>
              <h2>Change Password</h2>
              <p>Keep your account secure with a strong password.</p>
            </div>
          </div>
        </header>
        <form className="profile-password-body" onSubmit={savePassword}>
          {passwordMessage && (
            <div className={`profile-message ${passwordMessage.type}`} role={passwordMessage.type === 'error' ? 'alert' : 'status'}>
              {passwordMessage.text}
            </div>
          )}
          <div className="profile-password-grid">
            {renderPasswordField('Current Password', 'current_password', 'Enter current password', currentPasswordInput)}
            {renderPasswordField('New Password', 'new_password', 'Enter new password')}
            {renderPasswordField('Confirm New Password', 'confirm_password', 'Confirm new password')}
          </div>
          <div className="profile-password-actions">
            <button className="profile-button" disabled={isSavingPassword} type="submit">
              <i className="bi bi-arrow-repeat" aria-hidden="true" />
              {isSavingPassword ? 'Updating…' : 'Update Password'}
            </button>
          </div>
        </form>
      </section>
    </div>
  )
}

export default ProfilePage
