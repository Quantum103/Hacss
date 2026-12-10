import { endTime, isDay, localDay, recentPeriod } from '../domain/dates'
import {
  demoPassword,
  DomainError,
  type CollegeAnalytics,
  type EventData,
  type EventFilters,
  type EventPage,
  type GroupAnalytics,
  type ParticipantList,
  type Period,
  type PublicEvent,
  type Registration,
  type RegistrationView,
  type Role,
  type Session,
  type StudentDetail,
  type User,
} from '../domain/model'
import { eventInput, loginInput, profileInput, record, registerInput } from '../domain/validation'
import { calculateAnalytics, recommendations } from './analytics'
import type { Repository } from './repository'
import { createSeed, type DemoState, type StoredEvent, type StoredUser } from './seed'

function publicUser({ id, role, fullName, email, groupId }: StoredUser): User {
  return { id, role, fullName, email, groupId }
}

function currentUser(state: DemoState, token: string) {
  const session = state.sessions.find((item) => item.token === token)
  return session && state.users.find((item) => item.id === session.userId)
}

function authorize(state: DemoState, token: string, ...roles: Role[]) {
  const user = currentUser(state, token)
  if (!user) throw new DomainError(401, 'SESSION_REQUIRED', 'Войдите в демо-аккаунт.')
  if (roles.length && !roles.includes(user.role)) {
    throw new DomainError(403, 'FORBIDDEN', 'У этой роли нет доступа к разделу.')
  }
  return user
}

function groupScope(state: DemoState, token: string, groupId: string) {
  const actor = authorize(state, token, 'curator', 'admin')
  if (actor.role === 'curator' && actor.groupId !== groupId) {
    throw new DomainError(403, 'GROUP_SCOPE', 'Доступна только ваша группа.')
  }
  const group = state.groups.find((item) => item.id === groupId)
  if (!group) throw new DomainError(404, 'GROUP_NOT_FOUND', 'Группа не найдена.')
  return group
}

function findEvent(state: DemoState, id: string) {
  const event = state.events.find((item) => item.id === id)
  if (!event) throw new DomainError(404, 'EVENT_NOT_FOUND', 'Событие не найдено.')
  return event
}

function eventDto(event: StoredEvent, now: Date): PublicEvent {
  if (!event.published) throw new DomainError(404, 'EVENT_NOT_FOUND', 'Событие не опубликовано.')
  return {
    ...event.published, id: event.id, featured: event.featured,
    registrationOpen: Date.parse(event.published.startsAt) > now.getTime(),
  }
}

function attendanceOpen(event: EventData | undefined, now: Date) {
  return Boolean(event && Date.parse(endTime(event)) <= now.getTime())
}

function sessionFor(state: DemoState, user: StoredUser): Session {
  const token = crypto.randomUUID()
  state.sessions.push({ token, userId: user.id })
  return { token, user: publicUser(user) }
}

async function digest(password: string, salt: string) {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${password}`))
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('')
}

function checkEmail(state: DemoState, email: string, except?: string) {
  if (state.users.some((user) => user.email === email && user.id !== except)) {
    throw new DomainError(409, 'EMAIL_EXISTS', 'Этот адрес уже используется.', { email: 'Укажите другой демо-адрес.' })
  }
}

function history(state: DemoState, studentId: string, now: Date): RegistrationView[] {
  const events = new Map(state.events.filter((event) => event.published).map((event) => [event.id, event]))
  return state.registrations
    .filter((item) => item.userId === studentId && events.has(item.eventId))
    .map((item) => ({
      ...item, event: eventDto(events.get(item.eventId)!, now),
      attendance: state.attendance.find((visit) => visit.registrationId === item.id),
    }))
    .sort((a, b) => Date.parse(a.event.startsAt) - Date.parse(b.event.startsAt))
}

function studentList(state: DemoState, groupId?: string) {
  return state.users.filter((user) => user.role === 'student' && (!groupId || user.groupId === groupId))
}

function studentSummary({ id, fullName, groupId }: User) {
  return { id, fullName, groupId }
}

function stateConflict(message: string): never {
  throw new DomainError(409, 'EVENT_STATE', message)
}

function checkScheduleChange(state: DemoState, event: StoredEvent, working: EventData) {
  const published = event.published
  if (published && (published.startsAt !== working.startsAt || published.endsAt !== working.endsAt)) {
    const registrationIds = new Set(state.registrations.filter((item) => item.eventId === event.id).map((item) => item.id))
    if (state.attendance.some((visit) => registrationIds.has(visit.registrationId))) {
      stateConflict('Дата и время события с подтверждённым посещением уже зафиксированы.')
    }
  }
}

export function createService(repository: Repository, now = () => new Date()) {
  async function overview(token: string, groupId: string, period: Period): Promise<GroupAnalytics> {
    const state = await repository.read()
    const group = groupScope(state, token, groupId)
    return { group, ...calculateAnalytics(state, studentList(state, groupId), period, now()) }
  }

  return {
    async me(token: string) {
      const state = await repository.read()
      const user = currentUser(state, token)
      return user ? publicUser(user) : null
    },
    async groups() {
      return (await repository.read()).groups
    },
    async login(token: string, input: unknown) {
      const { email, password } = loginInput(input)
      const snapshot = await repository.read()
      const candidate = snapshot.users.find((user) => user.email === email)
      const valid = candidate && (candidate.credential
        ? await digest(password, candidate.credential.salt) === candidate.credential.digest
        : password === demoPassword)
      if (!valid) throw new DomainError(401, 'INVALID_CREDENTIALS', 'Адрес или пароль не подошёл.')
      return repository.change((state) => {
        const user = state.users.find((item) => item.id === candidate.id && item.email === email)
        if (!user) throw new DomainError(401, 'INVALID_CREDENTIALS', 'Войдите снова.')
        state.sessions = state.sessions.filter((item) => item.token !== token)
        return sessionFor(state, user)
      })
    },
    async register(token: string, input: unknown) {
      const { fullName, email, groupId, password } = registerInput(input)
      const id = crypto.randomUUID()
      const salt = crypto.randomUUID()
      const credential = { salt, digest: await digest(password, salt) }
      return repository.change((state) => {
        checkEmail(state, email)
        if (!state.groups.some((group) => group.id === groupId)) {
          throw new DomainError(400, 'GROUP_NOT_FOUND', 'Выберите группу из списка.', { groupId: 'Группа недоступна.' })
        }
        const user: StoredUser = { id, role: 'student', fullName, email, groupId, credential }
        state.users.push(user)
        state.sessions = state.sessions.filter((item) => item.token !== token)
        return sessionFor(state, user)
      })
    },
    logout(token: string) {
      return repository.change((state) => {
        state.sessions = state.sessions.filter((item) => item.token !== token)
        return { ok: true }
      })
    },
    updateProfile(token: string, input: unknown) {
      const profile = profileInput(input)
      return repository.change((state) => {
        const user = authorize(state, token, 'student')
        checkEmail(state, profile.email, user.id)
        Object.assign(user, profile)
        return publicUser(user)
      })
    },
    async events(filters: EventFilters): Promise<EventPage> {
      const state = await repository.read()
      const instant = now()
      const pageSize = filters.pageSize ?? 9
      if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) {
        throw new DomainError(400, 'INVALID_PAGE_SIZE', 'Укажите от 1 до 100 событий на странице.')
      }
      const query = filters.q?.trim().toLocaleLowerCase('ru-RU')
      if ((filters.from && !isDay(filters.from)) || (filters.to && !isDay(filters.to))
        || (filters.from && filters.to && filters.from > filters.to)) {
        throw new DomainError(400, 'INVALID_PERIOD', 'Укажите корректные даты фильтра.')
      }
      const items = state.events.filter((event) => event.published).map((event) => eventDto(event, instant))
        .filter((event) => {
          const date = localDay(event.startsAt)
          return (!filters.category || event.category === filters.category)
            && (!filters.from || date >= filters.from)
            && (!filters.to || date <= filters.to)
            && (filters.scope !== 'upcoming' || event.registrationOpen)
            && (filters.scope !== 'past' || Date.parse(endTime(event)) <= instant.getTime())
            && (!query || [event.title, event.description, event.location].some((text) => text.toLocaleLowerCase('ru-RU').includes(query)))
        })
        .sort((a, b) => (Date.parse(a.startsAt) - Date.parse(b.startsAt)) * (filters.sort === 'latest' ? -1 : 1))
      const page = Math.min(Math.max(1, Math.ceil(items.length / pageSize)), Math.max(1, Math.trunc(filters.page || 1)))
      return { items: items.slice((page - 1) * pageSize, page * pageSize), total: items.length, page, pageSize }
    },
    async event(id: string) {
      return eventDto(findEvent(await repository.read(), id), now())
    },
    async registrations(token: string, attendanceOnly = false) {
      const state = await repository.read()
      const user = authorize(state, token, 'student')
      const items = history(state, user.id, now())
      return attendanceOnly ? items.filter((item) => item.attendance) : items
    },
    join(token: string, eventId: string) {
      return repository.change((state) => {
        const user = authorize(state, token, 'student')
        const instant = now()
        const event = eventDto(findEvent(state, eventId), instant)
        if (!event.registrationOpen) {
          throw new DomainError(409, 'REGISTRATION_CLOSED', 'Запись на это событие закрыта.')
        }
        if (state.registrations.some((item) => item.userId === user.id && item.eventId === eventId && item.status === 'active')) {
          throw new DomainError(409, 'ALREADY_REGISTERED', 'Вы уже записаны на это событие.')
        }
        const item: Registration = {
          id: crypto.randomUUID(), userId: user.id, eventId, createdAt: instant.toISOString(), status: 'active',
        }
        state.registrations.push(item)
        return item
      })
    },
    cancel(token: string, registrationId: string) {
      return repository.change((state) => {
        const user = authorize(state, token, 'student')
        const item = state.registrations.find((entry) => entry.id === registrationId && entry.userId === user.id)
        if (!item) throw new DomainError(404, 'REGISTRATION_NOT_FOUND', 'Запись не найдена.')
        if (item.status === 'cancelled') return item
        if (!eventDto(findEvent(state, item.eventId), now()).registrationOpen) {
          throw new DomainError(409, 'REGISTRATION_CLOSED', 'Отмена недоступна после начала события.')
        }
        item.status = 'cancelled'
        return item
      })
    },
    overview,
    async roster(token: string, groupId: string) {
      const state = await repository.read()
      groupScope(state, token, groupId)
      return studentList(state, groupId).map(studentSummary)
    },
    async student(token: string, groupId: string, studentId: string, period: Period): Promise<StudentDetail> {
      const state = await repository.read()
      const group = groupScope(state, token, groupId)
      const student = studentList(state, groupId).find((item) => item.id === studentId)
      if (!student) {
        if (state.users.some((item) => item.id === studentId && item.role === 'student')) {
          throw new DomainError(403, 'GROUP_SCOPE', 'Студент относится к другой группе.')
        }
        throw new DomainError(404, 'STUDENT_NOT_FOUND', 'Студент не найден.')
      }
      const instant = now()
      return { student: studentSummary(student), group, activity: calculateAnalytics(state, [student], period, instant), history: history(state, studentId, instant) }
    },
    async adminGroups(token: string) {
      const state = await repository.read()
      authorize(state, token, 'admin')
      return state.groups
    },
    async college(token: string, period: Period): Promise<CollegeAnalytics> {
      const state = await repository.read()
      authorize(state, token, 'admin')
      const instant = now()
      return {
        ...calculateAnalytics(state, studentList(state), period, instant),
        groups: state.groups.map((group) => ({ group, metrics: calculateAnalytics(state, studentList(state, group.id), period, instant).metrics })),
      }
    },
    async managedEvents(token: string, pendingOnly = false) {
      const state = await repository.read()
      authorize(state, token, 'admin')
      return state.events
        .filter((event) => !pendingOnly || event.status === 'pending')
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    },
    async managedEvent(token: string, id: string) {
      const state = await repository.read()
      authorize(state, token, 'admin')
      return findEvent(state, id)
    },
    saveEvent(token: string, input: unknown, id?: string) {
      const working = eventInput(input)
      return repository.change((state) => {
        const user = authorize(state, token, 'admin')
        const updatedAt = now().toISOString()
        if (!id) {
          const event: StoredEvent = {
            id: crypto.randomUUID(), status: 'draft', working, createdBy: user.id, featured: false, updatedAt, history: [],
          }
          state.events.push(event)
          return event
        }
        const event = findEvent(state, id)
        if (event.status === 'pending') stateConflict('Дождитесь решения по текущей редакции.')
        checkScheduleChange(state, event, working)
        Object.assign(event, { working, updatedAt, status: 'draft' })
        return event
      })
    },
    review(token: string, id: string, action: 'submit' | 'approve' | 'reject', input: unknown) {
      return repository.change((state) => {
        const actor = authorize(state, token, 'admin')
        const event = findEvent(state, id)
        const updatedAt = now().toISOString()
        if (action === 'submit') {
          if (event.status !== 'draft' && event.status !== 'rejected') stateConflict('Отправить можно черновик или отклонённую редакцию.')
          eventInput(event.working)
          event.status = 'pending'
        } else {
          if (event.status !== 'pending') stateConflict('Решение доступно только для редакции на модерации.')
          const rawReason = action === 'reject' ? record(input).reason : undefined
          const reason = typeof rawReason === 'string' ? rawReason.trim() : undefined
          if (action === 'reject' && (!reason || reason.length > 500)) {
            throw new DomainError(400, 'VALIDATION', 'Укажите причину отклонения до 500 символов.', { reason: 'Укажите причину отклонения.' })
          }
          if (action === 'approve') {
            checkScheduleChange(state, event, event.working)
            event.published = { ...event.working }
          }
          event.status = action === 'approve' ? 'approved' : 'rejected'
          event.history.unshift({ id: crypto.randomUUID(), decision: event.status, reason, createdAt: updatedAt, actorName: actor.fullName })
        }
        event.updatedAt = updatedAt
        return event
      })
    },
    async participants(token: string, id: string): Promise<ParticipantList> {
      const state = await repository.read()
      authorize(state, token, 'admin')
      const event = findEvent(state, id)
      return {
        event,
        attendanceOpen: attendanceOpen(event.published, now()),
        items: state.registrations.filter((item) => item.eventId === id).map((item) => {
          const user = state.users.find((entry) => entry.id === item.userId)
          return {
            ...item, fullName: user?.fullName ?? 'Участник',
            groupName: state.groups.find((group) => group.id === user?.groupId)?.name ?? 'Без группы',
            attendance: state.attendance.find((visit) => visit.registrationId === item.id),
          }
        }),
      }
    },
    markAttendance(token: string, id: string, registrationId: string, input: unknown) {
      const present = record(input).present
      if (typeof present !== 'boolean') throw new DomainError(400, 'VALIDATION', 'Укажите отметку посещения.')
      return repository.change((state) => {
        const admin = authorize(state, token, 'admin')
        const event = findEvent(state, id)
        const instant = now()
        if (!attendanceOpen(event.published, instant)) {
          throw new DomainError(409, 'ATTENDANCE_NOT_OPEN', 'Отметки доступны после окончания события.')
        }
        const item = state.registrations.find((entry) => entry.id === registrationId && entry.eventId === id)
        if (!item || item.status !== 'active') throw new DomainError(404, 'REGISTRATION_NOT_FOUND', 'Активная запись не найдена.')
        const existing = state.attendance.find((visit) => visit.registrationId === registrationId)
        if (!present) {
          state.attendance = state.attendance.filter((visit) => visit.registrationId !== registrationId)
          return null
        }
        if (existing) return existing
        const attendance = { registrationId, checkedAt: instant.toISOString(), checkedBy: admin.id }
        state.attendance.push(attendance)
        return attendance
      })
    },
    async ai(token: string, period: Period, groupId?: string) {
      const state = await repository.read()
      authorize(state, token, 'admin')
      const group = groupId ? groupScope(state, token, groupId) : undefined
      const instant = now()
      return recommendations(calculateAnalytics(state, studentList(state, groupId), period, instant), group?.name ?? 'Весь колледж', instant)
    },
    async reset(token: string) {
      return repository.change((state) => {
        authorize(state, token, 'admin')
        Object.assign(state, createSeed(now()))
        return { ok: true }
      })
    },
    recent: () => recentPeriod(now()),
  }
}
