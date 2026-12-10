import { describe, expect, it } from 'vitest'
import { mapParticipant, type BackendParticipant } from '../../src/lib/participant-mapper'

const baseParticipant: BackendParticipant = {
  id: 'registration-1',
  status: 'active',
  createdAt: '2026-12-10T09:00:00Z',
  cancelledAt: null,
  attended: false,
  student: {
    id: 'student-1',
    fullName: 'Иван Иванов',
    group: 'ИС-21',
    email: 'ivan@example.test',
  },
}

describe('Маппинг посещаемости участников', () => {
  it('передаёт подтверждённое посещение из backend в модель интерфейса', () => {
    const participant = mapParticipant({ ...baseParticipant, attended: true }, 'event-1')

    expect(participant.attendance).toEqual({ registrationId: 'registration-1' })
  })

  it('сохраняет отсутствие отметки, когда backend возвращает attended=false', () => {
    const participant = mapParticipant({ ...baseParticipant, attended: false }, 'event-1')

    expect(participant.attendance).toBeUndefined()
  })
})
