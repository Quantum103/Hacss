import { addDays, dayCount, endTime, formatDate, inPeriod, localDay } from '../domain/dates'
import {
  categories,
  categoryKeys,
  type ActivityBucket,
  type AiEvidence,
  type AiReport,
  type Analytics,
  type Period,
  type User,
} from '../domain/model'
import type { DemoState } from './seed'

function percentage(numerator: number, denominator: number) {
  return denominator ? Math.round((numerator / denominator) * 100) : null
}

export function calculateAnalytics(state: DemoState, students: User[], period: Period, now: Date): Analytics {
  const studentIds = new Set(students.map((student) => student.id))
  const events = new Map(state.events.map((event) => [event.id, event.published]))
  const marked = new Set(state.attendance.map((item) => item.registrationId))
  const byStudent = new Map(students.map((student) => [
    student.id, { id: student.id, fullName: student.fullName, registrations: 0, visits: 0 },
  ]))
  const byCategory = categoryKeys.map((category) => ({
    category, label: categories[category].plural, registrations: 0, visits: 0,
  }))
  const days = dayCount(period.from, period.to)
  const size = Math.max(1, Math.ceil(days / 7))
  const trend: ActivityBucket[] = Array.from({ length: Math.ceil(days / size) }, (_, index) => {
    const start = addDays(period.from, index * size)
    const end = addDays(period.from, Math.min(days, (index + 1) * size) - 1)
    const startLabel = formatDate(`${start}T12:00:00Z`, 'shortDate')
    const endLabel = formatDate(`${end}T12:00:00Z`, 'shortDate')
    return { label: start === end ? startLabel : `${startLabel} – ${endLabel}`, registrations: 0, visits: 0 }
  })
  const bucket = (date: string) => trend[Math.floor((dayCount(period.from, localDay(date)) - 1) / size)]

  const registered = new Set<string>()
  const engaged = new Set<string>()
  let registrations = 0
  let visits = 0
  let eligible = 0
  for (const item of state.registrations) {
    if (item.status !== 'active' || !studentIds.has(item.userId)) continue
    const event = events.get(item.eventId)
    if (!event || (period.category && event.category !== period.category)) continue
    const student = byStudent.get(item.userId)!
    const category = byCategory.find((entry) => entry.category === event.category)!
    if (inPeriod(item.createdAt, period)) {
      registrations++
      registered.add(item.userId)
      engaged.add(item.userId)
      student.registrations = (student.registrations ?? 0) + 1
      category.registrations++
      bucket(item.createdAt).registrations++
    }
    if (Date.parse(endTime(event)) > now.getTime() || !inPeriod(event.startsAt, period)) continue
    eligible++
    if (marked.has(item.id)) {
      visits++
      engaged.add(item.userId)
      student.visits = (student.visits ?? 0) + 1
      category.visits++
      bucket(event.startsAt).visits++
    }
  }

  return {
    period, trend, categories: byCategory, students: [...byStudent.values()],
    metrics: {
      studentCount: students.length,
      uniqueRegistered: registered.size,
      registrations,
      visits,
      engagement: percentage(engaged.size, students.length),
      attendanceRate: percentage(visits, eligible),
    },
  }
}

export function recommendations(analytics: Analytics, group: string, now: Date): AiReport {
  const { metrics, period } = analytics
  const result: AiReport = {
    mode: 'mock',
    model: 'CampusFlow Demo',
    generatedAt: now.toISOString(),
    summary: '',
    findings: [],
    recommendations: [],
    limitations: ['Использованы вымышленные данные. Причины посещения и пропуска мероприятий по этим показателям определить нельзя.'],
  }
  if (!metrics.registrations && !metrics.visits && metrics.attendanceRate === null) {
    result.summary = 'За выбранный период данных для анализа нет.'
    result.recommendations.push({
      action: 'Выберите более широкий период или другую группу.',
      reason: 'В текущей выборке нет активности, которую можно сравнить.',
    })
    return result
  }

  const evidence = (metric: string, value: number, unit?: '%'): AiEvidence => ({ metric, value, unit, period, group })
  result.summary = `За период учтено записей: ${metrics.registrations}, подтверждённых посещений: ${metrics.visits}.`
  result.findings.push({
    text: 'Записи и фактические посещения учитываются как отдельные показатели.',
    evidence: [evidence('Записи', metrics.registrations), evidence('Посещения', metrics.visits)],
  })
  if (metrics.attendanceRate !== null) {
    result.findings.push({
      text: 'Доля подтверждённых посещений рассчитана по записям на завершившиеся события.',
      evidence: [evidence('Посещаемость', metrics.attendanceRate, '%')],
    })
    result.recommendations.push(metrics.attendanceRate < 65
      ? { action: 'Сверьте отметки посещения и сравните результаты по датам и категориям.', reason: 'Подтверждено менее 65% записей на завершившиеся события.' }
      : { action: 'Сравните этот результат со следующим периодом той же длительности.', reason: 'Текущая доля подтверждённых посещений составляет 65% или более.' })
  }
  const leading = [...analytics.categories].sort((a, b) => b.registrations - a.registrations)[0]
  if (leading.registrations > 0) {
    result.findings.push({
      text: `По числу записей среди лидеров категория «${leading.label}».`,
      evidence: [evidence(`Записи в категории «${leading.label}»`, leading.registrations)],
    })
    result.recommendations.push({
      action: 'Проверьте, повторяется ли интерес к этой категории в соседних периодах.',
      reason: 'Число записей за один период помогает выбрать направление для сравнения.',
    })
  }
  return result
}
