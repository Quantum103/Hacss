import type { Period } from './model'

export const timeZone = 'Europe/Moscow'

const clockFormatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
})

const formatters = {
  date: new Intl.DateTimeFormat('ru-RU', { timeZone, day: 'numeric', month: 'long' }),
  shortDate: new Intl.DateTimeFormat('ru-RU', { timeZone, day: 'numeric', month: 'short' }),
  fullDate: new Intl.DateTimeFormat('ru-RU', { timeZone, day: 'numeric', month: 'long', year: 'numeric' }),
  weekday: new Intl.DateTimeFormat('ru-RU', { timeZone, weekday: 'long' }),
  time: new Intl.DateTimeFormat('ru-RU', { timeZone, hour: '2-digit', minute: '2-digit' }),
}

export function formatDate(value: string | Date, format: keyof typeof formatters = 'date') {
  return formatters[format].format(new Date(value))
}

export function formatTime(value: string | Date) {
  return formatDate(value, 'time')
}

export function localInput(value: string | Date) {
  return clockFormatter.format(new Date(value)).replace(' ', 'T').slice(0, 16)
}

export function localDay(value: string | Date) {
  return localInput(value).slice(0, 10)
}

export function isDay(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const parsed = Date.parse(`${value}T00:00:00Z`)
  return Number.isFinite(parsed) && new Date(parsed).toISOString().slice(0, 10) === value
}

export function inputToIso(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value) || !isDay(value.slice(0, 10))) return undefined
  const wallTime = Date.parse(`${value}:00Z`)
  if (!Number.isFinite(wallTime)) return undefined

  const shown = clockFormatter.format(new Date(wallTime)).replace(' ', 'T')
  const zoneOffset = Date.parse(`${shown}Z`) - wallTime
  const utc = new Date(wallTime - zoneOffset).toISOString()
  return localInput(utc) === value ? utc : undefined
}

export function addDays(day: string, offset: number) {
  const value = new Date(`${day}T00:00:00Z`)
  value.setUTCDate(value.getUTCDate() + offset)
  return value.toISOString().slice(0, 10)
}

export function today(now = new Date()) {
  return localDay(now)
}

export function weekRange(day = today()) {
  const weekDay = new Date(`${day}T00:00:00Z`).getUTCDay()
  const monday = addDays(day, -(weekDay + 6) % 7)
  return { from: monday, to: addDays(monday, 6) }
}

export function recentPeriod(now = new Date()): Period {
  const to = today(now)
  return { from: addDays(to, -29), to }
}

export function inPeriod(iso: string, period: Pick<Period, 'from' | 'to'>) {
  const day = localDay(iso)
  return day >= period.from && day <= period.to
}

export function dayCount(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1
}

export function endTime(event: { startsAt: string; endsAt?: string }) {
  return event.endsAt || event.startsAt
}
