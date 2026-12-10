import 'fake-indexeddb/auto'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { setupServer } from 'msw/node'
import { addDays, inputToIso, today } from '../../src/domain/dates'
import { demoAccounts, demoPassword, type ManagedEvent, type Session } from '../../src/domain/model'
import { makeHandlers } from '../../src/mocks/handlers'
import { createRepository } from '../../src/mocks/repository'
import { createService } from '../../src/mocks/service'

const base = 'http://campusflow.local'
const clock = () => new Date('2026-12-09T15:00:00Z')
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterAll(() => server.close())
beforeEach(() => {
  server.resetHandlers(...makeHandlers(createService(createRepository(`campusflow-${crypto.randomUUID()}`, clock), clock), base))
})

async function call(path: string, method = 'GET', token?: string, data?: unknown) {
  return fetch(`${base}/api${path}`, {
    method,
    headers: {
      ...(token ? { 'x-campusflow-session': token } : {}),
      ...(data === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: data === undefined ? undefined : JSON.stringify(data),
  })
}

async function signIn(role: keyof typeof demoAccounts) {
  const response = await call('/auth/login', 'POST', undefined, { email: demoAccounts[role], password: demoPassword })
  expect(response.status).toBe(200)
  return await response.json() as Session
}

describe('Mock API', () => {
  it('отклоняет дубль даже при одновременных запросах и разрешает запись заново после отмены', async () => {
    const { token } = await signIn('student')
    const attempts = await Promise.all([call('/events/cinema/registrations', 'POST', token), call('/events/cinema/registrations', 'POST', token)])
    expect(attempts.map((response) => response.status).sort()).toEqual([201, 409])
    const entry = await attempts.find((response) => response.status === 201)!.json() as { id: string }
    expect((await attempts.find((response) => response.status === 409)!.json()).code).toBe('ALREADY_REGISTERED')
    expect((await call(`/registrations/${entry.id}`, 'DELETE', token)).status).toBe(200)
    expect((await call(`/registrations/${entry.id}`, 'DELETE', token)).status).toBe(200)
    expect((await call('/events/cinema/registrations', 'POST', token)).status).toBe(201)
    expect((await call('/events/past-1/registrations', 'POST', token)).status).toBe(409)
  })

  it('сохраняет опубликованные поля и записи до одобрения новой редакции', async () => {
    const { token } = await signIn('admin')
    const old = await (await call('/admin/events/cinema', 'GET', token)).json() as ManagedEvent
    const next = { ...old.working, title: 'Киноклуб после занятий' }
    expect((await call('/admin/events/cinema', 'PATCH', token, next)).status).toBe(200)
    expect((await call('/admin/events/cinema/submit', 'POST', token)).status).toBe(200)
    expect((await (await call('/events/cinema')).json()).title).toBe(old.working.title)
    expect((await call('/admin/events/cinema/reject', 'POST', token, { reason: '' })).status).toBe(400)
    expect((await call('/admin/events/cinema/reject', 'POST', token, { reason: 'Проверить программу показа.' })).status).toBe(200)
    expect((await (await call('/events/cinema')).json()).title).toBe(old.working.title)
    expect((await call('/admin/events/cinema/submit', 'POST', token)).status).toBe(200)
    expect((await call('/admin/events/cinema/approve', 'POST', token)).status).toBe(200)
    expect((await (await call('/events/cinema')).json()).title).toBe(next.title)
    expect((await (await call('/admin/events/cinema/participants', 'GET', token)).json()).items[0].id).toBe('r-demo-film')
  })

  it('проверяет область доступа куратора в обработчиках и закрывает админский интерфейс API', async () => {
    const { token } = await signIn('curator')
    expect((await call('/groups/is-24/analytics', 'GET', token)).status).toBe(200)
    expect((await call('/groups/dz-23/analytics', 'GET', token)).status).toBe(403)
    expect((await call('/groups/is-24/students/dz-23-1', 'GET', token)).status).toBe(403)
    const detail = await (await call('/groups/is-24/students/is-24-1', 'GET', token)).json()
    expect(detail.student).not.toHaveProperty('email')
    expect((await call('/admin/events', 'GET', token)).status).toBe(403)
    expect((await call('/admin/events')).status).toBe(401)
    expect((await call('/events/draft-day')).status).toBe(404)
  })

  it('исправляет отметку без дублей и отражает её в личной истории студента', async () => {
    const { token } = await signIn('admin')
    const student = await signIn('student')
    const url = '/admin/events/past-1/participants/r-past-1-is-24-1/attendance'
    const visitCount = async () => {
      const { metrics } = await (await call('/groups/is-24/analytics', 'GET', token)).json()
      return metrics.visits as number
    }
    const before = await visitCount()
    expect((await call(url, 'PUT', token, { present: false })).status).toBe(200)
    expect(await visitCount()).toBe(before - 1)
    const afterRemoval = await (await call('/me/attendance', 'GET', student.token)).json() as { id: string }[]
    expect(afterRemoval.some((item) => item.id === 'r-past-1-is-24-1')).toBe(false)
    expect((await call(url, 'PUT', token, { present: true })).status).toBe(200)
    expect((await call(url, 'PUT', token, { present: true })).status).toBe(200)
    expect(await visitCount()).toBe(before)
    const afterMarks = await (await call('/me/attendance', 'GET', student.token)).json() as { id: string }[]
    expect(afterMarks.filter((item) => item.id === 'r-past-1-is-24-1')).toHaveLength(1)
  })

  it('создаёт только студенческий аккаунт и сохраняет вход после выхода', async () => {
    const data = {
      fullName: 'Новый Демо Студент', groupId: 'is-24', email: 'new@campusflow.test',
      password: 'TestPass2026!', confirmation: 'TestPass2026!', role: 'admin',
    }
    const response = await call('/auth/register', 'POST', undefined, data)
    expect(response.status).toBe(201)
    const { token, user } = await response.json() as Session
    expect(user.role).toBe('student')
    expect((await call('/auth/logout', 'POST', token)).status).toBe(200)
    expect(await (await call('/me', 'GET', token)).json()).toBeNull()
    expect((await call('/auth/login', 'POST', undefined, data)).status).toBe(200)
    expect((await call('/auth/register', 'POST', undefined, data)).status).toBe(409)
  })

  it('возвращает только опубликованные события и применяет дату, категорию и поиск', async () => {
    const date = addDays(today(clock()), 1)
    expect(inputToIso(`${date}T17:30`)).toBeDefined()
    const response = await call(`/events?from=${date}&to=${date}&category=culture&q=${encodeURIComponent('кино')}`)
    const result = await response.json() as { items: { id: string }[]; total: number }
    expect(result.items.map((item) => item.id)).toEqual(['cinema'])
    expect(result.total).toBe(1)
    expect((await call('/events?from=2026-02-30')).status).toBe(400)
  })

  it('сброс доступен только администратору и возвращает исходные данные', async () => {
    const student = await signIn('student')
    const admin = await signIn('admin')
    expect((await call('/events/cinema/registrations', 'POST', student.token)).status).toBe(201)
    expect((await call('/demo/reset', 'POST', student.token)).status).toBe(403)
    expect((await call('/demo/reset', 'POST', admin.token)).status).toBe(200)
    expect(await (await call('/me', 'GET', student.token)).json()).toBeNull()
    const restored = await signIn('student')
    const items = await (await call('/me/registrations', 'GET', restored.token)).json() as { eventId: string }[]
    expect(items.some((item) => item.eventId === 'cinema')).toBe(false)
    expect(items.some((item) => item.eventId === 'lab')).toBe(true)
  })
})
