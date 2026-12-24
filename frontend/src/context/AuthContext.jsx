import { useCallback, useEffect, useMemo, useState } from 'react'
import { login as requestLogin } from '../services/authService.js'
import { setAccessToken } from '../services/apiClient.js'
import AuthContext from './authContext.js'

const AUTH_SESSION_STORAGE_KEY = 'gavande-bros-auth-session'

function restoreSession() {
  const serializedSession = window.localStorage.getItem(AUTH_SESSION_STORAGE_KEY)
  if (!serializedSession) return null

  let storedSession
  try {
    storedSession = JSON.parse(serializedSession)
  } catch {
    window.localStorage.removeItem(AUTH_SESSION_STORAGE_KEY)
    return null
  }

  if (
    typeof storedSession?.token !== 'string' ||
    !storedSession.token ||
    !Number.isFinite(storedSession.expiresAt) ||
    storedSession.expiresAt <= Date.now() ||
    !storedSession.user ||
    typeof storedSession.user !== 'object'
  ) {
    window.localStorage.removeItem(AUTH_SESSION_STORAGE_KEY)
    return null
  }

  setAccessToken(storedSession.token)
  return storedSession
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(restoreSession)

  const clearSession = useCallback(() => {
    setAccessToken(null)
    setSession(null)
    window.localStorage.removeItem(AUTH_SESSION_STORAGE_KEY)
  }, [])

  const login = useCallback(async (email, password) => {
    const result = await requestLogin(email, password)
    const expiresAt = Date.parse(result.expires_at)
    if (expiresAt <= Date.now()) {
      throw new Error('The server returned an expired access token.')
    }

    const newSession = {
      token: result.access_token,
      expiresAt,
      user: result.user,
    }
    window.localStorage.setItem(AUTH_SESSION_STORAGE_KEY, JSON.stringify(newSession))
    setAccessToken(result.access_token)
    setSession(newSession)
    return result.user
  }, [])

  const updateUser = useCallback((user) => {
    if (!session) {
      throw new Error('There is no active session to update.')
    }

    const updatedSession = { ...session, user }
    window.localStorage.setItem(AUTH_SESSION_STORAGE_KEY, JSON.stringify(updatedSession))
    setSession(updatedSession)
  }, [session])

  useEffect(() => {
    const onUnauthorized = () => clearSession()
    window.addEventListener('auth:unauthorized', onUnauthorized)
    return () => window.removeEventListener('auth:unauthorized', onUnauthorized)
  }, [clearSession])

  useEffect(() => {
    if (!session) return undefined

    const remaining = Math.max(session.expiresAt - Date.now(), 0)
    const timeout = window.setTimeout(clearSession, remaining)
    return () => window.clearTimeout(timeout)
  }, [session, clearSession])

  const value = useMemo(
    () => ({
      user: session?.user ?? null,
      isAuthenticated: Boolean(session?.token),
      login,
      logout: clearSession,
      updateUser,
    }),
    [session, login, clearSession, updateUser],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
