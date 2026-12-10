import { QueryClient, useQuery } from '@tanstack/react-query'
import type { Role, Session } from '../domain/model'
import { api, ApiError } from '../lib/api'
import { mockMode, setToken } from '../lib/config'

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 12_000,
      retry: (count, error) => count === 0 && (!(error instanceof ApiError) || error.status >= 500),
      retryDelay: 400,
    },
  },
})

export const sessionKey = ['session'] as const
export const publicKey = ['public'] as const
export const privateKey = ['private'] as const

export const accountPath: Record<Role, string> = { student: '/student', curator: '/curator', organizer: '/organizer/events', admin: '/admin' }

export function useSession() {
  return useQuery({ queryKey: sessionKey, queryFn: ({ signal }) => api.me(signal) })
}

export function useRegistrations(studentId?: string) {
  return useQuery({
    queryKey: [...privateKey, studentId, 'registrations'],
    queryFn: ({ signal }) => api.registrations(signal),
    enabled: Boolean(studentId),
  })
}

export async function establishSession(session: Session | null) {
  await Promise.all([
    queryClient.cancelQueries({ queryKey: privateKey }),
    queryClient.cancelQueries({ queryKey: sessionKey }),
  ])
  queryClient.removeQueries({ queryKey: privateKey })
  setToken(mockMode ? session?.token ?? null : null)
  queryClient.setQueryData(sessionKey, session?.user ?? null)
}

export async function invalidateActivity() {
  await queryClient.invalidateQueries({ queryKey: privateKey })
}

export async function invalidateEvents() {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: publicKey }),
    invalidateActivity(),
  ])
}

export function registrationDestination(value: string | null) {
  return value && /^\/events\/[\w-]+(?:\?intent=register)?$/.test(value) ? value : null
}
