import type { Category, Period } from '../../domain/model'
import { ApiError } from '../../lib/api'

export interface StudentActivityEntry {
  id: string
  eventId: string
  eventTitle: string
  category: Category
  eventStartsAt: string
  registrationStatus: 'active' | 'cancelled'
  attended: boolean
  registeredAt: string
}

export interface StudentActivityDetails {
  student: { id: string; fullName: string; groupId: string }
  group: { id: string; name: string }
  statistics: { registrations: number; visits: number; attendanceRate: number }
  history: StudentActivityEntry[]
}

type BackendStudentActivity = Omit<StudentActivityDetails, 'history'> & {
  history: (Omit<StudentActivityEntry, 'category'> & { category: string })[]
}
type Envelope<T> = { data?: T; error?: { code?: string; message?: string; details?: { fields?: Record<string, string> } } }

const backendCategories: Record<Exclude<Category, 'other'>, string> = {
  study: 'educational',
  sports: 'sports',
  culture: 'cultural',
  career: 'career',
}

function categoryFromBackend(value: string): Category {
  switch (value) {
    case 'educational': return 'study'
    case 'sports': return 'sports'
    case 'cultural': return 'culture'
    case 'career': return 'career'
    default: return 'other'
  }
}

async function loadActivity(path: string, period: Period, signal?: AbortSignal): Promise<StudentActivityDetails> {
  const query = new URLSearchParams()
  if (period.from) query.set('dateFrom', period.from)
  if (period.to) query.set('dateTo', period.to)
  if (period.category) {
    if (period.category === 'other') {
      throw new ApiError(400, { code: 'invalid_category', message: 'У этой категории нет серверных мероприятий.' })
    }
    query.set('category', backendCategories[period.category])
  }

  let response: Response
  try {
    response = await fetch('/api/v1' + path + '?' + query.toString(), {
      method: 'GET',
      credentials: 'include',
      cache: 'no-store',
      headers: { Accept: 'application/json' },
      signal,
    })
  } catch {
    throw new ApiError(0, { code: 'network_error', message: 'Не удалось загрузить историю активности. Проверьте подключение.' })
  }

  const payload = await response.json().catch(() => undefined) as Envelope<BackendStudentActivity> | undefined
  if (!response.ok) {
    throw new ApiError(response.status, {
      code: payload?.error?.code ?? 'http_error',
      message: payload?.error?.message ?? 'Сервер не смог загрузить историю активности.',
      fieldErrors: payload?.error?.details?.fields,
    })
  }
  if (!payload?.data?.student || !payload.data.group || !payload.data.statistics || !Array.isArray(payload.data.history)) {
    throw new ApiError(502, { code: 'invalid_response', message: 'Сервер вернул историю активности в неизвестном формате.' })
  }

  return {
    ...payload.data,
    history: payload.data.history.map((item) => ({
      ...item,
      category: categoryFromBackend(item.category),
    })),
  }
}

export function getCuratorStudentActivity(studentId: string, period: Period, signal?: AbortSignal) {
  return loadActivity(
    '/curator/students/' + encodeURIComponent(studentId) + '/activity',
    period,
    signal,
  )
}

export function getAdminStudentActivity(groupId: string, studentId: string, period: Period, signal?: AbortSignal) {
  return loadActivity(
    '/admin/groups/' + encodeURIComponent(groupId) + '/students/' + encodeURIComponent(studentId) + '/activity',
    period,
    signal,
  )
}
