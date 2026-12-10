import type { Role } from '../domain/model'

export const boardPath = '/afisha'
export const boardSearchHash = '#afisha-filters'
export const boardSearchPath = boardPath + boardSearchHash

const boardParams = ['category', 'q', 'when', 'from', 'to', 'sort', 'view', 'page']

export function isLegacyBoardUrl(search: string, hash: string) {
  const params = new URLSearchParams(search)
  return hash === boardSearchHash || boardParams.some((key) => params.has(key))
}

export function eventBackPath(value: unknown) {
  if (typeof value !== 'string') return boardPath
  if (value === '/' || value === boardPath || value.startsWith(`${boardPath}?`) || value.startsWith(`${boardPath}#`)) return value
  if (value.startsWith('/?') || value === `/${boardSearchHash}`) return boardPath + value.slice(1)
  return boardPath
}

export function submissionFollowUp(role: Role | undefined, eventId: string) {
  return role === 'organizer'
    ? { to: '/organizer/events', label: 'Мои мероприятия' }
    : { to: `/admin/moderation/${encodeURIComponent(eventId)}`, label: 'Проверить событие' }
}

export const adminEventsPath = '/admin/events'
