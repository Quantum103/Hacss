import type {
  AiReport,
  ApiProblem,
  Attendance,
  CollegeAnalytics,
  EventData,
  EventFilters,
  EventPage,
  Group,
  GroupAnalytics,
  LoginInput,
  ManagedEvent,
  ParticipantList,
  Period,
  ProfileInput,
  PublicEvent,
  RegisterInput,
  Registration,
  RegistrationView,
  Session,
  StudentDetail,
  User,
} from '../domain/model'
import { apiBase, getToken, mockMode } from './config'

export class ApiError extends Error {
  constructor(public readonly status: number, public readonly problem: ApiProblem) {
    super(problem.message)
  }
}

interface RequestOptions {
  signal?: AbortSignal
  method?: string
  data?: unknown
}

async function request<T>(path: string, { signal, method = 'GET', data }: RequestOptions = {}) {
  const headers = new Headers({ Accept: 'application/json' })
  if (data !== undefined) headers.set('Content-Type', 'application/json')
  if (mockMode) {
    const token = getToken()
    if (token) headers.set('x-campusflow-session', token)
    const fault = sessionStorage.getItem('campusflow.mock.fault')
    if (fault) headers.set('x-campusflow-fault', fault)
  }
  const response = await fetch(`${apiBase}${path}`, {
    signal, method, headers, body: data === undefined ? undefined : JSON.stringify(data), credentials: 'same-origin',
  })
  if (!response.ok) {
    const fallback = { code: 'REQUEST_ERROR', message: 'Запрос не выполнен. Попробуйте ещё раз.' }
    const problem = await response.json().catch(() => fallback) as ApiProblem
    throw new ApiError(response.status, typeof problem?.message === 'string' ? problem : fallback)
  }
  return response.json() as Promise<T>
}

function search(source: object) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(source)) {
    if (typeof value === 'string' || typeof value === 'number') params.set(key, String(value))
  }
  return params.size ? `?${params}` : ''
}

const segment = encodeURIComponent
const adminEvent = (id: string) => `/api/admin/events/${segment(id)}`
const groupPath = (id: string) => `/api/groups/${segment(id)}`

export const api = {
  me: (signal?: AbortSignal) => request<User | null>('/api/me', { signal }),
  groups: (signal?: AbortSignal) => request<Group[]>('/api/groups', { signal }),
  login: (data: LoginInput) => request<Session>('/api/auth/login', { method: 'POST', data }),
  register: (data: RegisterInput) => request<Session>('/api/auth/register', { method: 'POST', data }),
  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  profile: (data: ProfileInput) => request<User>('/api/me', { method: 'PATCH', data }),
  events: (filters: EventFilters, signal?: AbortSignal) => request<EventPage>(`/api/events${search(filters)}`, { signal }),
  event: (id: string, signal?: AbortSignal) => request<PublicEvent>(`/api/events/${segment(id)}`, { signal }),
  registrations: (signal?: AbortSignal) => request<RegistrationView[]>('/api/me/registrations', { signal }),
  attendance: (signal?: AbortSignal) => request<RegistrationView[]>('/api/me/attendance', { signal }),
  join: (id: string) => request<Registration>(`/api/events/${segment(id)}/registrations`, { method: 'POST' }),
  cancel: (id: string, _eventId?: string) => { void _eventId; return request<Registration>(`/api/registrations/${segment(id)}`, { method: 'DELETE' }) },
  overview: (id: string, period: Period, signal?: AbortSignal) =>
    request<GroupAnalytics>(`${groupPath(id)}/analytics${search(period)}`, { signal }),
  student: (groupId: string, studentId: string, period: Period, signal?: AbortSignal) =>
    request<StudentDetail>(`${groupPath(groupId)}/students/${segment(studentId)}${search(period)}`, { signal }),
  college: (period: Period, signal?: AbortSignal) => request<CollegeAnalytics>(`/api/admin/analytics${search(period)}`, { signal }),
  adminGroups: (signal?: AbortSignal) => request<Group[]>('/api/admin/groups', { signal }),
  managedEvents: (signal?: AbortSignal) => request<ManagedEvent[]>('/api/admin/events', { signal }),
  managedEvent: (id: string, signal?: AbortSignal) => request<ManagedEvent>(adminEvent(id), { signal }),
  pending: (signal?: AbortSignal) => request<ManagedEvent[]>('/api/admin/moderation', { signal }),
  saveEvent: (data: EventData, id?: string) =>
    request<ManagedEvent>(id ? adminEvent(id) : '/api/admin/events', { method: id ? 'PATCH' : 'POST', data }),
  review: (id: string, action: 'submit' | 'approve' | 'reject', reason?: string) =>
    request<ManagedEvent>(`${adminEvent(id)}/${action}`, { method: 'POST', data: reason === undefined ? undefined : { reason } }),
  participants: (id: string, signal?: AbortSignal) => request<ParticipantList>(`${adminEvent(id)}/participants`, { signal }),
  mark: (eventId: string, registrationId: string, present: boolean) => request<Attendance | null>(
    `${adminEvent(eventId)}/participants/${segment(registrationId)}/attendance`, { method: 'PUT', data: { present } },
  ),
  ai: (data: Period & { groupId?: string }, signal: AbortSignal) =>
    request<AiReport>('/api/admin/ai/recommendations', { method: 'POST', data, signal }),
  reset: () => request<{ ok: boolean }>('/api/demo/reset', { method: 'POST' }),
}

export function messageOf(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : 'Не удалось загрузить данные. Проверьте соединение и повторите.'
}

export function fieldsOf(error: unknown) {
  return error instanceof ApiError ? error.problem.fieldErrors ?? {} : {}
}
