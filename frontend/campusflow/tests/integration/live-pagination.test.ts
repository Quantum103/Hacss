import { beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../../src/lib/api.live'

const eventId = 'event-1'
const pageSize = 100
type EventStatus = 'draft' | 'pending' | 'approved' | 'rejected'
type TestEvent = {
  id: string; title: string; description: string; category: string; location: string;
  startsAt: string; endsAt: string; capacity: number | null; status: EventStatus;
  createdAt: string; updatedAt: string
}

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } })
}

function paged<T>(items: T[], page: number) {
  return {
    data: items.slice((page - 1) * pageSize, page * pageSize),
    pagination: { page, pageSize, totalItems: items.length, totalPages: items.length === 0 ? 0 : Math.ceil(items.length / pageSize) },
  }
}

function event(index: number, status: EventStatus = 'draft', id = 'event-' + index): TestEvent {
  return {
    id, title: 'Event ' + index, description: 'Description', category: 'educational', location: 'College',
    startsAt: '2099-12-10T10:00:00Z', endsAt: '2099-12-10T11:00:00Z', capacity: null, status,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
    updatedAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
  }
}

function registration(index: number, status: 'active' | 'cancelled' = 'active', category = 'educational') {
  return {
    id: 'registration-' + index, eventId: 'event-' + index, status,
    createdAt: new Date(Date.UTC(2026, 0, 2, 0, index)).toISOString(),
    updatedAt: new Date(Date.UTC(2026, 0, 2, 0, index)).toISOString(),
    cancelledAt: status === 'cancelled' ? '2026-01-03T00:00:00Z' : null,
    attended: false, reviewSubmitted: false,
    event: {
      id: 'event-' + index, title: 'Event ' + index, category,
      startsAt: '2099-12-10T10:00:00Z', endsAt: '2099-12-10T11:00:00Z',
      location: 'College', status: 'approved',
    },
  }
}

function participant(index: number, status: 'active' | 'cancelled' = 'active') {
  return {
    id: 'participant-registration-' + status + '-' + index, status,
    createdAt: new Date(Date.UTC(2026, 0, 2, 0, index)).toISOString(),
    cancelledAt: status === 'cancelled' ? '2026-01-03T00:00:00Z' : null,
    attended: false,
    student: {
      id: 'student-' + status + '-' + index, fullName: 'Student ' + index,
      group: 'ИС-21', email: 'student-' + index + '@example.test',
    },
  }
}

function installFetch(role: 'admin' | 'organizer' | 'student', route: (url: URL) => unknown | Promise<unknown>) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const url = new URL(String(input), 'http://campusflow.local')
    if (url.pathname === '/api/v1/auth/me') {
      return json({ data: { user: { id: 'user-1', role, fullName: 'Test User', email: 'user@example.test' } } })
    }
    if (url.pathname === '/api/v1/auth/csrf') return json({ data: { csrfToken: 'csrf-test' } })
    const response = await route(url)
    return response instanceof Response ? response : json(response)
  })
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

async function authenticate() {
  const user = await api.me()
  expect(user).not.toBeNull()
}

describe('Полная загрузка списков live API', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('загружает все страницы регистраций текущего студента в правильном порядке', async () => {
    const rows = Array.from({ length: 125 }, (_, index) => registration(index))
    const fetchMock = installFetch('student', (url) => {
      if (url.pathname === '/api/v1/me/registrations') return paged(rows, Number(url.searchParams.get('page')))
      throw new Error('Unexpected request: ' + url.href)
    })
    await authenticate()

    const result = await api.registrations()
    expect(result).toHaveLength(125)
    expect(result[0].id).toBe('registration-0')
    expect(result.at(-1)?.id).toBe('registration-124')
    const requested = fetchMock.mock.calls.map(([input]) => new URL(String(input), 'http://campusflow.local'))
    expect(requested.filter((url) => url.pathname.endsWith('/me/registrations')).map((url) => url.searchParams.get('page')))
      .toEqual(['1', '2'])
  })

  it('загружает все активные и отменённые регистрации мероприятия без дублей', async () => {
    const active = Array.from({ length: 105 }, (_, index) => participant(index, 'active'))
    const cancelled = Array.from({ length: 7 }, (_, index) => participant(index, 'cancelled'))
    const logs = Array.from({ length: 102 }, (_, index) => ({
      id: 'moderation-' + index, toStatus: 'approved', comment: null,
      createdAt: new Date(Date.UTC(2026, 0, 1, 0, index)).toISOString(),
    }))
    const fetchMock = installFetch('admin', (url) => {
      if (url.pathname === '/api/v1/admin/events/' + eventId) return { data: event(0, 'approved', eventId) }
      if (url.pathname === '/api/v1/admin/events/' + eventId + '/moderation-logs') {
        return paged(logs, Number(url.searchParams.get('page')))
      }
      if (url.pathname === '/api/v1/admin/events/' + eventId + '/registrations') {
        const rows = url.searchParams.get('status') === 'active' ? active : cancelled
        return paged(rows, Number(url.searchParams.get('page')))
      }
      throw new Error('Unexpected request: ' + url.href)
    })
    await authenticate()

    const result = await api.participants(eventId)
    expect(result.items).toHaveLength(112)
    expect(new Set(result.items.map((item) => item.id)).size).toBe(112)
    expect(result.items[0].status).toBe('active')
    expect(result.items.at(-1)?.status).toBe('cancelled')
    expect(result.event.history).toHaveLength(102)
    const requestedPages = fetchMock.mock.calls
      .map(([input]) => new URL(String(input), 'http://campusflow.local'))
      .filter((url) => url.pathname.endsWith('/registrations') || url.pathname.endsWith('/moderation-logs'))
    expect(requestedPages.some((url) => url.pathname.endsWith('/registrations') && url.searchParams.get('status') === 'active' && url.searchParams.get('page') === '2')).toBe(true)
    expect(requestedPages.some((url) => url.pathname.endsWith('/registrations') && url.searchParams.get('status') === 'cancelled' && url.searchParams.get('page') === '1')).toBe(true)
    expect(requestedPages.some((url) => url.pathname.endsWith('/moderation-logs') && url.searchParams.get('page') === '2')).toBe(true)
  })

  it('загружает все статусы и страницы мероприятий администратора, сохраняя уникальность', async () => {
    const byStatus: Record<EventStatus, TestEvent[]> = {
      draft: Array.from({ length: 105 }, (_, index) => event(index, 'draft')),
      pending: [event(200, 'pending', 'shared-id')],
      approved: [event(201, 'approved', 'shared-id'), event(202, 'approved')],
      rejected: [event(203, 'rejected')],
    }
    const fetchMock = installFetch('admin', (url) => {
      if (url.pathname === '/api/v1/admin/events') {
        const status = url.searchParams.get('status') as EventStatus
        return paged(byStatus[status], Number(url.searchParams.get('page')))
      }
      throw new Error('Unexpected request: ' + url.href)
    })
    await authenticate()

    const result = await api.managedEvents()
    expect(result).toHaveLength(108)
    expect(new Set(result.map((item) => item.id)).size).toBe(108)
    expect(result.filter((item) => item.status === 'draft')).toHaveLength(105)
    expect(result.some((item) => item.status === 'approved' && item.id === 'event-202')).toBe(true)
    const draftPageTwo = fetchMock.mock.calls.some(([input]) => {
      const url = new URL(String(input), 'http://campusflow.local')
      return url.pathname === '/api/v1/admin/events' && url.searchParams.get('status') === 'draft' && url.searchParams.get('page') === '2'
    })
    expect(draftPageTwo).toBe(true)
  })

  it('загружает все страницы мероприятий организатора только из его endpoint', async () => {
    const rows = Array.from({ length: 130 }, (_, index) => event(index, 'draft'))
    const fetchMock = installFetch('organizer', (url) => {
      if (url.pathname === '/api/v1/organizer/events') return paged(rows, Number(url.searchParams.get('page')))
      throw new Error('Unexpected request: ' + url.href)
    })
    await authenticate()

    const result = await api.managedEvents()
    expect(result).toHaveLength(130)
    expect(result[0].id).toBe('event-0')
    expect(result.at(-1)?.id).toBe('event-129')
    const adminRequests = fetchMock.mock.calls.some(([input]) => new URL(String(input), 'http://campusflow.local').pathname === '/api/v1/admin/events')
    expect(adminRequests).toBe(false)
  })

  it('загружает все страницы очереди модерации', async () => {
    const rows = Array.from({ length: 115 }, (_, index) => event(index, 'pending'))
    const fetchMock = installFetch('admin', (url) => {
      if (url.pathname === '/api/v1/admin/events' && url.searchParams.get('status') === 'pending') {
        return paged(rows, Number(url.searchParams.get('page')))
      }
      throw new Error('Unexpected request: ' + url.href)
    })
    await authenticate()

    const result = await api.pending()
    expect(result).toHaveLength(115)
    expect(result[0].status).toBe('pending')
    expect(result.at(-1)?.id).toBe('event-114')
    const pageTwo = fetchMock.mock.calls.some(([input]) => {
      const url = new URL(String(input), 'http://campusflow.local')
      return url.pathname === '/api/v1/admin/events' && url.searchParams.get('status') === 'pending' && url.searchParams.get('page') === '2'
    })
    expect(pageTwo).toBe(true)
  })
})


describe('Регистрации студента и даты мероприятий', () => {
  it('сохраняет endsAt с часовым поясом и статус отменённой регистрации из live API', async () => {
    const active = {
      ...registration(1, 'active'),
      event: {
        ...registration(1, 'active').event,
        startsAt: '2026-12-10T13:00:00+03:00',
        endsAt: '2026-12-10T14:00:00+03:00',
      },
    }
    const cancelled = registration(2, 'cancelled')
    installFetch('student', (url) => {
      if (url.pathname === '/api/v1/me/registrations') {
        return paged([active, cancelled], Number(url.searchParams.get('page')))
      }
      throw new Error('Unexpected request: ' + url.href)
    })
    await authenticate()

    const result = await api.registrations()
    expect(result).toHaveLength(2)
    expect(result[0].event.startsAt).toBe('2026-12-10T13:00:00+03:00')
    expect(result[0].event.endsAt).toBe('2026-12-10T14:00:00+03:00')
    expect(result[1].status).toBe('cancelled')
  })
})


describe('Категории мероприятий в live API', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('передаёт все категории истории регистраций для соответствующих мероприятий', async () => {
    const rows = [
      registration(1, 'active', 'educational'),
      registration(2, 'active', 'sports'),
      registration(3, 'cancelled', 'cultural'),
      registration(4, 'active', 'career'),
      registration(5, 'active', 'unexpected-category'),
    ]
    const incomplete = registration(6)
    const incompleteEvent = { ...incomplete.event }
    Reflect.deleteProperty(incompleteEvent, 'category')
    rows.push({ ...incomplete, event: incompleteEvent })

    installFetch('student', (url) => {
      if (url.pathname === '/api/v1/me/registrations') {
        return paged(rows, Number(url.searchParams.get('page')))
      }
      throw new Error('Unexpected request: ' + url.href)
    })
    await authenticate()

    const result = await api.registrations()
    expect(result.map((item) => [item.eventId, item.event.category])).toEqual([
      ['event-1', 'study'],
      ['event-2', 'sports'],
      ['event-3', 'culture'],
      ['event-4', 'career'],
      ['event-5', 'other'],
      ['event-6', 'other'],
    ])
    expect(result.map((item) => item.event.cover)).toEqual([
      'lab', 'court', 'cinema', 'career', 'photo', 'photo',
    ])
    expect(result[2]).toMatchObject({
      id: 'registration-3',
      eventId: 'event-3',
      status: 'cancelled',
      event: {
        id: 'event-3',
        title: 'Event 3',
        startsAt: '2099-12-10T10:00:00Z',
        endsAt: '2099-12-10T11:00:00Z',
        location: 'College',
        category: 'culture',
      },
    })
  })

  it('сохраняет отображение категорий в публичном списке мероприятий', async () => {
    const rows = [
      event(1, 'approved'),
      { ...event(2, 'approved'), category: 'sports' },
      { ...event(3, 'approved'), category: 'cultural' },
      { ...event(4, 'approved'), category: 'career' },
      { ...event(5, 'approved'), category: 'unknown-category' },
      { ...event(6, 'approved'), category: null },
    ]
    installFetch('student', (url) => {
      if (url.pathname === '/api/v1/events') {
        return paged(rows, Number(url.searchParams.get('page')))
      }
      throw new Error('Unexpected request: ' + url.href)
    })

    const result = await api.events({ page: 1 })
    expect(result.items.map((item) => item.category)).toEqual([
      'study', 'sports', 'culture', 'career', 'other', 'other',
    ])
  })
})
