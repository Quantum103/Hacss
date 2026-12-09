export const apiBase = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '')
export const mockMode = (
  import.meta.env.MODE !== 'integration'
  && (import.meta.env.DEV || import.meta.env.MODE === 'demo')
  && import.meta.env.VITE_MOCK_MODE !== 'false'
)

const sessionKey = 'campusflow.session'

export function getToken() {
  return sessionStorage.getItem(sessionKey) ?? ''
}

export function setToken(token: string | null) {
  if (token) sessionStorage.setItem(sessionKey, token)
  else sessionStorage.removeItem(sessionKey)
}
