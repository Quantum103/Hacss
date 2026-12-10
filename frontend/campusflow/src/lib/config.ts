type CampusFlowImportMeta = ImportMeta & {
  readonly env: {
    readonly VITE_API_BASE_URL?: string
    readonly VITE_VK_BOT_URL?: string
    readonly MODE: string
    readonly DEV: boolean
    readonly VITE_MOCK_MODE?: string
  }
}

const env = (import.meta as CampusFlowImportMeta).env

export const apiBase = (env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '')
export const vkBotUrl = env.VITE_VK_BOT_URL?.trim()
export const mockMode = (
  env.MODE !== 'integration'
  && (env.DEV || env.MODE === 'demo')
  && env.VITE_MOCK_MODE !== 'false'
)

const sessionKey = 'campusflow.session'

export function getToken() {
  return sessionStorage.getItem(sessionKey) ?? ''
}

export function setToken(token: string | null) {
  if (token) sessionStorage.setItem(sessionKey, token)
  else sessionStorage.removeItem(sessionKey)
}
