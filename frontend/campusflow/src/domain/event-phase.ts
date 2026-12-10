import type { EventData } from './model'

export type EventPhase = 'upcoming' | 'current' | 'completed'
export type RegistrationTimeView = EventPhase | 'past' | 'cancelled'

type EventTime = Pick<EventData, 'startsAt' | 'endsAt'>
type TimedRegistration = {
  status: 'active' | 'cancelled'
  event: EventTime
}

function parseIsoTimestamp(value?: string): number | undefined {
  if (!value) return undefined
  const timestamp = Date.parse(value)
  return Number.isFinite(timestamp) ? timestamp : undefined
}

/**
 * Classifies an event from its ISO 8601 start and end timestamps.
 * Missing or invalid dates fail closed: an event is never marked completed
 * unless a valid endsAt timestamp has actually passed.
 */
export function eventPhase(event: EventTime, now = Date.now()): EventPhase {
  const startsAt = parseIsoTimestamp(event.startsAt)
  if (startsAt === undefined || now < startsAt) return 'upcoming'

  const endsAt = parseIsoTimestamp(event.endsAt)
  if (endsAt === undefined) return 'current'

  return now < endsAt ? 'current' : 'completed'
}

export function canConfirmAttendance(event: EventTime, now = Date.now()): boolean {
  return eventPhase(event, now) === 'completed'
}

/**
 * Keeps cancelled registrations in their dedicated list regardless of event
 * dates; active registrations are grouped by their event's time phase.
 */
export function registrationMatchesView(
  registration: TimedRegistration,
  view: RegistrationTimeView,
  now = Date.now(),
): boolean {
  if (view === 'cancelled') return registration.status === 'cancelled'
  if (registration.status !== 'active') return false

  const phase = eventPhase(registration.event, now)
  if (view === 'past') return phase === 'completed'
  return phase === view
}
