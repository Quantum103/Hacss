export type AnalysisPeriod = { from: string; to: string }
export type RecommendationFilters = AnalysisPeriod & { category?: string; groupId?: string }

export type RecommendationEvidence = {
  metric: string
  value: number
  unit?: string
  numerator?: number
  denominator?: number
  group?: string
  period: AnalysisPeriod
}

export type RecommendationFinding = { title: string; description: string; evidence?: RecommendationEvidence[] }
export type Recommendation = { reason: string; action: string }

export type RecommendationsReport = {
  summary: string
  findings: RecommendationFinding[]
  evidence: RecommendationEvidence[]
  recommendations: Recommendation[]
  limitations: string[]
  generatedAt: string
  model: string
  mode: string
}

type Envelope<T> = { data: T }
type APIErrorBody = { error?: { message?: string; code?: string } }

let csrfToken: string | null = null
let csrfRequest: Promise<string> | null = null

export class AdminExtrasError extends Error {
  constructor(message: string, public readonly status = 0, public readonly code = 'request_failed') {
    super(message)
    this.name = 'AdminExtrasError'
  }
}

async function parseError(response: Response): Promise<AdminExtrasError> {
  const payload = await response.json().catch(() => undefined) as APIErrorBody | undefined
  return new AdminExtrasError(
    payload?.error?.message ?? 'Сервер не смог выполнить запрос. Повторите попытку.',
    response.status,
    payload?.error?.code ?? 'http_error',
  )
}

async function getCSRFToken(signal?: AbortSignal): Promise<string> {
  if (csrfToken) return csrfToken
  if (!csrfRequest) {
    csrfRequest = (async () => {
      let response: Response
      try {
        response = await fetch('/api/v1/auth/csrf', {
          credentials: 'include',
          cache: 'no-store',
          signal,
          headers: { Accept: 'application/json' },
        })
      } catch (error) {
        if (signal?.aborted) throw error
        throw new AdminExtrasError('Не удалось получить CSRF-токен. Обновите страницу и повторите попытку.', 0, 'csrf_unavailable')
      }
      if (!response.ok) throw await parseError(response)
      const payload = await response.json().catch(() => undefined) as Envelope<{ csrfToken: string }> | undefined
      if (!payload?.data || typeof payload.data.csrfToken !== 'string' || payload.data.csrfToken.length === 0) {
        throw new AdminExtrasError('Сервер не вернул CSRF-токен.', 502, 'invalid_response')
      }
      csrfToken = payload.data.csrfToken
      return csrfToken
    })().finally(() => { csrfRequest = null })
  }
  return csrfRequest
}

async function request<T>(path: string, method: 'PUT' | 'POST', body: unknown, signal?: AbortSignal): Promise<T> {
  const token = await getCSRFToken(signal)
  let response: Response
  try {
    response = await fetch('/api/v1' + path, {
      method,
      credentials: 'include',
      cache: 'no-store',
      signal,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-CSRF-Token': token,
      },
      body: JSON.stringify(body),
    })
  } catch (error) {
    if (signal?.aborted) throw error
    throw new AdminExtrasError('Не удалось связаться с сервером. Проверьте подключение и повторите.', 0, 'network_error')
  }
  if (!response.ok) {
    if (response.status === 401) csrfToken = null
    throw await parseError(response)
  }
  const payload = await response.json().catch(() => undefined) as Envelope<T> | undefined
  if (!payload || !Object.prototype.hasOwnProperty.call(payload, 'data')) {
    throw new AdminExtrasError('Сервер вернул ответ в неизвестном формате.', 502, 'invalid_response')
  }
  return payload.data
}

export async function updateAttendance(eventID: string, registrationID: string, present: boolean): Promise<void> {
  const result = await request<{ attended: boolean; present: boolean }>(
    `/admin/events/${encodeURIComponent(eventID)}/registrations/${encodeURIComponent(registrationID)}/attendance`,
    'PUT',
    { present },
  )
  if (result.attended !== present || result.present !== present) {
    throw new AdminExtrasError('Сервер не подтвердил сохранение посещаемости.', 502, 'invalid_response')
  }
}

export function generateRecommendations(
  filters: RecommendationFilters,
  signal: AbortSignal,
): Promise<RecommendationsReport> {
  return request<RecommendationsReport>('/admin/ai/recommendations', 'POST', {
    from: filters.from + 'T00:00:00Z',
    to: filters.to + 'T23:59:59.999999999Z',
    category: filters.category || undefined,
    groupId: filters.groupId || undefined,
  }, signal)
}
