import { formatDate, formatTime } from '../domain/dates'
import type { Participant } from '../domain/model'
import { downloadBlob } from './download'

export function csvCell(value: string) {
  const safe = /^[\s\uFEFF]*[=+@-]|^[\t\r\n]/.test(value) ? `'${value}` : value
  return `"${safe.replaceAll('"', '""')}"`
}

export function participantCsv(participants: Participant[], title: string) {
  const rows = [
    ['ФИО', 'Группа', 'Мероприятие', 'Дата регистрации', 'Статус', 'Посещение'],
    ...participants.map((item) => [
      item.fullName, item.groupName, title,
      `${formatDate(item.createdAt, 'fullDate')} ${formatTime(item.createdAt)}`,
      item.status === 'active' ? 'Активна' : 'Отменена',
      item.attendance ? 'Подтверждено' : 'Без отметки',
    ]),
  ]
  return `\uFEFF${rows.map((row) => row.map(csvCell).join(';')).join('\r\n')}\r\n`
}

export function downloadParticipants(participants: Participant[], title: string, eventId: string) {
  const blob = new Blob([participantCsv(participants, title)], { type: 'text/csv;charset=utf-8' })
  downloadBlob(blob, `campusflow-uchastniki-${eventId.replace(/[^a-z0-9-]/gi, '') || 'event'}.csv`)
}
