import type { Participant } from '../domain/model'

export type BackendParticipant = {
  id: string
  status: 'active' | 'cancelled'
  createdAt: string
  cancelledAt: string | null
  attended: boolean
  student: { id: string; fullName: string; group: string | null; email: string }
}

export function mapParticipant(item: BackendParticipant, eventID: string): Participant {
  return {
    id: item.id,
    userId: '',
    eventId: eventID,
    createdAt: item.createdAt,
    status: item.status,
    fullName: item.student.fullName,
    groupName: item.student.group ?? 'Без группы',
    attendance: item.attended ? { registrationId: item.id } : undefined,
  }
}
