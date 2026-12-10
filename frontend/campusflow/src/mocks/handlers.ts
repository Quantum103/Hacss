import { delay, http, HttpResponse } from 'msw'
import { DomainError, type EventFilters } from '../domain/model'
import { isCategory, periodInput, record } from '../domain/validation'
import type { createService } from './service'

function queryOf(request: Request) {
  return Object.fromEntries(new URL(request.url).searchParams.entries())
}

function eventFilters(request: Request): EventFilters {
  const fields = queryOf(request)
  if (fields.category && !isCategory(fields.category)) {
    throw new DomainError(400, 'INVALID_CATEGORY', 'Укажите категорию из списка.')
  }
  return {
    category: isCategory(fields.category ?? '') ? fields.category as EventFilters['category'] : undefined,
    q: fields.q, from: fields.from, to: fields.to,
    scope: fields.scope === 'past' || fields.scope === 'upcoming' ? fields.scope : undefined,
    sort: fields.sort === 'latest' ? 'latest' : 'soon',
    page: Number(fields.page),
    pageSize: fields.pageSize ? Number(fields.pageSize) : undefined,
  }
}

async function bodyOf(request: Request): Promise<unknown> {
  try {
    return await request.json() as unknown
  } catch {
    throw new DomainError(400, 'INVALID_BODY', 'Проверьте переданные данные.')
  }
}

function tokenOf(request: Request) {
  return request.headers.get('x-campusflow-session') ?? ''
}

type JsonValue = NonNullable<Parameters<typeof HttpResponse.json>[0]> | null

async function respond(action: () => Promise<JsonValue>, status = 200) {
  try {
    return HttpResponse.json(await action(), { status })
  } catch (error) {
    if (error instanceof DomainError) {
      return HttpResponse.json({
        code: error.code, message: error.message, fieldErrors: error.fieldErrors,
      }, { status: error.status })
    }
    return HttpResponse.json({ code: 'DEMO_UNAVAILABLE', message: 'Демоданные временно недоступны. Повторите запрос.' }, { status: 500 })
  }
}

function checkFault(request: Request, area: string) {
  const fault = request.headers.get('x-campusflow-fault')
  if (fault === `${area}:500`) throw new DomainError(500, 'DEMO_FAULT', 'Демонстрационная ошибка. Попробуйте ещё раз.')
}

export function makeHandlers(service: ReturnType<typeof createService>, base: string) {
  const url = (path: string) => `${base}/api${path}`
  const period = (request: Request) => {
    const fields = queryOf(request)
    return fields.from || fields.to ? periodInput(fields) : service.recent()
  }
  return [
    http.get(url('/events'), ({ request }) => respond(async () => {
      checkFault(request, 'events')
      return service.events(eventFilters(request))
    })),
    http.get(url('/events/:id'), ({ params }) => respond(() => service.event(String(params.id)))),
    http.get(url('/groups'), () => respond(() => service.groups())),
    http.get(url('/me'), ({ request }) => respond(() => service.me(tokenOf(request)))),
    http.patch(url('/me'), ({ request }) => respond(async () => service.updateProfile(tokenOf(request), await bodyOf(request)))),
    http.post(url('/auth/login'), ({ request }) => respond(async () => service.login(tokenOf(request), await bodyOf(request)))),
    http.post(url('/auth/register'), ({ request }) => respond(async () => service.register(tokenOf(request), await bodyOf(request)), 201)),
    http.post(url('/auth/logout'), ({ request }) => respond(() => service.logout(tokenOf(request)))),
    http.get(url('/me/registrations'), ({ request }) => respond(() => service.registrations(tokenOf(request)))),
    http.get(url('/me/attendance'), ({ request }) => respond(() => service.registrations(tokenOf(request), true))),
    http.post(url('/events/:id/registrations'), ({ request, params }) => respond(async () => {
      checkFault(request, 'join')
      return service.join(tokenOf(request), String(params.id))
    }, 201)),
    http.delete(url('/registrations/:id'), ({ request, params }) => respond(() => service.cancel(tokenOf(request), String(params.id)))),
    http.get(url('/groups/:id/analytics'), ({ request, params }) => respond(() => service.overview(tokenOf(request), String(params.id), period(request)))),
    http.get(url('/groups/:id/students'), ({ request, params }) => respond(() => service.roster(tokenOf(request), String(params.id)))),
    http.get(url('/groups/:id/students/:studentId'), ({ request, params }) =>
      respond(() => service.student(tokenOf(request), String(params.id), String(params.studentId), period(request)))),
    http.get(url('/admin/groups'), ({ request }) => respond(() => service.adminGroups(tokenOf(request)))),
    http.get(url('/admin/analytics'), ({ request }) => respond(() => service.college(tokenOf(request), period(request)))),
    http.get(url('/admin/events'), ({ request }) => respond(() => service.managedEvents(tokenOf(request)))),
    http.get(url('/admin/events/:id'), ({ request, params }) => respond(() => service.managedEvent(tokenOf(request), String(params.id)))),
    http.post(url('/admin/events'), ({ request }) => respond(async () => service.saveEvent(tokenOf(request), await bodyOf(request)), 201)),
    http.patch(url('/admin/events/:id'), ({ request, params }) =>
      respond(async () => service.saveEvent(tokenOf(request), await bodyOf(request), String(params.id)))),
    http.get(url('/admin/moderation'), ({ request }) => respond(() => service.managedEvents(tokenOf(request), true))),
    http.post(url('/admin/events/:id/submit'), ({ request, params }) =>
      respond(() => service.review(tokenOf(request), String(params.id), 'submit', undefined))),
    http.post(url('/admin/events/:id/approve'), ({ request, params }) =>
      respond(() => service.review(tokenOf(request), String(params.id), 'approve', undefined))),
    http.post(url('/admin/events/:id/reject'), ({ request, params }) =>
      respond(async () => service.review(tokenOf(request), String(params.id), 'reject', await bodyOf(request)))),
    http.get(url('/admin/events/:id/participants'), ({ request, params }) =>
      respond(() => service.participants(tokenOf(request), String(params.id)))),
    http.put(url('/admin/events/:id/participants/:registrationId/attendance'), ({ request, params }) =>
      respond(async () => service.markAttendance(tokenOf(request), String(params.id), String(params.registrationId), await bodyOf(request)))),
    http.post(url('/admin/ai/recommendations'), ({ request }) => respond(async () => {
      const input = record(await bodyOf(request))
      await delay(800)
      checkFault(request, 'ai')
      return service.ai(tokenOf(request), periodInput(input), typeof input.groupId === 'string' ? input.groupId : undefined)
    })),
    http.post(url('/demo/reset'), ({ request }) => respond(() => service.reset(tokenOf(request)))),
  ]
}
