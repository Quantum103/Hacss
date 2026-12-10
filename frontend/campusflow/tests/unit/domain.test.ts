import { describe, expect, it } from 'vitest'
import { addDays, inputToIso, isDay, localDay, localInput, recentPeriod, weekRange } from '../../src/domain/dates'
import { eventInput, periodInput } from '../../src/domain/validation'
import { csvCell, participantCsv } from '../../src/lib/csv'
import { calculateAnalytics, recommendations } from '../../src/mocks/analytics'
import { createSeed } from '../../src/mocks/seed'

const now = new Date('2026-12-09T15:00:00Z')

describe('Календарные границы', () => {
  it('использует московский день, в том числе рядом с полуночью', () => {
    expect(localDay('2026-12-08T22:05:00Z')).toBe('2026-12-09')
    expect(localInput('2026-12-08T22:05:00Z')).toBe('2026-12-09T01:05')
    expect(inputToIso('2026-12-09T01:05')).toBe('2026-12-08T22:05:00.000Z')
    expect(weekRange('2026-12-13')).toEqual({ from: '2026-12-07', to: '2026-12-13' })
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
  })

  it('отклоняет несуществующие даты и слишком широкие периоды', () => {
    expect(isDay('2026-02-29')).toBe(false)
    expect(inputToIso('2026-01-31T24:09')).toBeUndefined()
    expect(() => periodInput({ from: '2026-01-01', to: '2024-12-31' })).toThrow()
    expect(() => periodInput({ from: '2024-01-01', to: '2026-01-01' })).toThrow()
    expect(() => eventInput({
      ...createSeed(now).events[0].working,
      endsAt: '2026-01-01T10:00:00.000Z',
    })).toThrow()
  })
})

describe('Общие метрики', () => {
  it('суммирует группы, считает посещения отдельно и сохраняет знаменатель', () => {
    const state = createSeed(now)
    const students = state.users.filter((user) => user.role === 'student')
    const period = recentPeriod(now)
    const college = calculateAnalytics(state, students, period, now)
    const groupResults = state.groups.map((group) =>
      calculateAnalytics(state, students.filter((user) => user.groupId === group.id), period, now))
    expect(college.metrics.visits).toBeGreaterThan(0)
    expect(college.metrics.visits).toBeLessThan(college.metrics.registrations)
    expect(college.metrics.registrations).toBe(groupResults.reduce((total, group) => total + group.metrics.registrations, 0))
    expect(college.trend.reduce((total, bucket) => total + bucket.visits, 0)).toBe(college.metrics.visits)
    expect(college.categories.reduce((total, bucket) => total + bucket.registrations, 0)).toBe(college.metrics.registrations)
    expect(groupResults.at(-1)?.metrics.attendanceRate).toBeNull()
    expect(groupResults.at(-1)?.metrics.engagement).toBeNull()
  })

  it('связывает выводы AI с выбранным периодом, группой и вычисленными значениями', () => {
    const state = createSeed(now)
    const period = recentPeriod(now)
    const students = state.users.filter((user) => user.role === 'student' && user.groupId === 'is-24')
    const analytics = calculateAnalytics(state, students, period, now)
    const result = recommendations(analytics, 'ИС-24', now)
    expect(result.mode).toBe('mock')
    expect(result.findings[0].evidence[0]).toMatchObject({
      metric: 'Записи', value: analytics.metrics.registrations, period, group: 'ИС-24',
    })
    expect(recommendations(calculateAnalytics(state, [], period, now), 'АР-26', now).findings).toEqual([])
  })
})

describe('CSV участников', () => {
  it('экранирует поля, сохраняет кириллицу и нейтрализует формульные значения', () => {
    expect(csvCell('  =1+1')).toBe('"\'  =1+1"')
    expect(csvCell('Ира; "Ким"\nПродолжение')).toBe('"Ира; ""Ким""\nПродолжение"')
    const csv = participantCsv([{
      id: 'record', userId: 'student', eventId: 'event', createdAt: now.toISOString(), status: 'active',
      fullName: 'Алина Соколова', groupName: 'ИС-24',
    }], 'Кино')
    expect(csv.startsWith('\uFEFF"ФИО";"Группа";"Мероприятие"')).toBe(true)
    expect(csv).toContain('"Алина Соколова";"ИС-24";"Кино"')
    expect(csv.endsWith('\r\n')).toBe(true)
  })
})
