import { describe, expect, it } from 'vitest'
import {
  canConfirmAttendance,
  eventPhase,
  registrationMatchesView,
} from '../../src/domain/event-phase'

const startsAt = '2026-12-10T10:00:00.000Z'
const endsAt = '2026-12-10T11:00:00.000Z'
const event = { startsAt, endsAt }
const active = { status: 'active' as const, event }

describe('Состояние мероприятия по времени начала и окончания', () => {
  it('считает мероприятие до startsAt предстоящим', () => {
    const now = Date.parse('2026-12-10T09:59:59.999Z')
    expect(eventPhase(event, now)).toBe('upcoming')
    expect(registrationMatchesView(active, 'upcoming', now)).toBe(true)
  })

  it('считает начавшееся мероприятие текущим, а не завершённым', () => {
    const now = Date.parse('2026-12-10T10:30:00.000Z')
    expect(eventPhase(event, now)).toBe('current')
    expect(eventPhase(event, now)).not.toBe('completed')
  })

  it('не включает текущее мероприятие в историю', () => {
    const now = Date.parse('2026-12-10T10:30:00.000Z')
    expect(registrationMatchesView(active, 'past', now)).toBe(false)
    expect(registrationMatchesView(active, 'current', now)).toBe(true)
  })

  it('включает мероприятие в историю только после endsAt', () => {
    const now = Date.parse('2026-12-10T11:00:00.001Z')
    expect(eventPhase(event, now)).toBe('completed')
    expect(registrationMatchesView(active, 'past', now)).toBe(true)
  })

  it('считает точное совпадение now и startsAt текущим мероприятием', () => {
    const now = Date.parse(startsAt)
    expect(eventPhase(event, now)).toBe('current')
    expect(registrationMatchesView(active, 'upcoming', now)).toBe(false)
    expect(registrationMatchesView(active, 'current', now)).toBe(true)
  })

  it('считает точное совпадение now и endsAt завершением мероприятия', () => {
    const now = Date.parse(endsAt)
    expect(eventPhase(event, now)).toBe('completed')
    expect(registrationMatchesView(active, 'past', now)).toBe(true)
  })

  it('не разрешает подтверждать посещение до endsAt и разрешает после него', () => {
    expect(canConfirmAttendance(event, Date.parse('2026-12-10T10:59:59.999Z'))).toBe(false)
    expect(canConfirmAttendance(event, Date.parse(endsAt))).toBe(true)
  })

  it('сравнивает ISO 8601 timestamps с часовыми поясами как абсолютные моменты времени', () => {
    const offsetEvent = {
      startsAt: '2026-12-10T13:00:00+03:00',
      endsAt: '2026-12-10T14:00:00+03:00',
    }
    expect(eventPhase(offsetEvent, Date.parse('2026-12-10T10:30:00Z'))).toBe('current')
    expect(eventPhase(offsetEvent, Date.parse('2026-12-10T11:00:00Z'))).toBe('completed')
  })

  it('не считает событие завершённым, когда endsAt отсутствует или некорректен', () => {
    expect(eventPhase({ startsAt, endsAt: undefined }, Date.parse(endsAt))).toBe('current')
    expect(eventPhase({ startsAt, endsAt: 'not-an-iso-date' }, Date.parse(endsAt))).toBe('current')
  })

  it('сохраняет отменённые регистрации в отдельном списке независимо от дат события', () => {
    const cancelled = { status: 'cancelled' as const, event }
    const now = Date.parse('2026-12-10T10:30:00.000Z')
    expect(registrationMatchesView(cancelled, 'cancelled', now)).toBe(true)
    expect(registrationMatchesView(cancelled, 'current', now)).toBe(false)
    expect(registrationMatchesView(cancelled, 'past', now)).toBe(false)
  })
})
