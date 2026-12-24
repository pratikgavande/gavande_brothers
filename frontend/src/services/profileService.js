import apiClient from './apiClient.js'

export async function fetchProfile({ signal } = {}) {
  const { data } = await apiClient.get('/auth/me', { signal })
  if (!data?.user || typeof data.user !== 'object') {
    throw new Error('The profile API returned an unexpected response.')
  }
  return data.user
}

export async function updateProfile(profile) {
  const { data } = await apiClient.patch('/auth/me', profile)
  if (!data?.user || typeof data.user !== 'object') {
    throw new Error('The profile API returned an unexpected response.')
  }
  return data.user
}

export async function updatePassword(passwords) {
  const { data } = await apiClient.post('/auth/me/password', passwords)
  return data
}
