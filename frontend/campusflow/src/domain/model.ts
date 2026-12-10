export const categories = {
  study: { label: 'Учебное', plural: 'Учебные', color: 'green' },
  sports: { label: 'Спортивное', plural: 'Спортивные', color: 'orange' },
  culture: { label: 'Культурное', plural: 'Культурные', color: 'blue' },
  career: { label: 'Карьерное', plural: 'Карьерные', color: 'violet' },
  other: { label: 'Другое', plural: 'Другие', color: 'neutral' },
} as const

export type Category = keyof typeof categories
export const categoryKeys: Category[] = ['study', 'sports', 'culture', 'career']

export const coverLabels = {
  cinema: 'Кинопроектор',
  lab: 'Электроника',
  court: 'Баскетбол',
  career: 'Мастерская',
  photo: 'Фотокамера',
  sensor: 'Городской датчик',
  portfolio: 'Папки с работами',
  'podcast': 'Микрофон',
  'chess': 'Шахматы',
  'garden': 'Росток',
  'night-photo': 'Объектив',
  'game-jam': 'Геймпад',
  'fencing': 'Маска фехтовальщика',
  'print': 'Ризография',
  'ux': 'Интерфейс',
  'language': 'Глобус',
  'synth': 'Синтезатор',
} as const
export type Cover = keyof typeof coverLabels

export type Role = 'student' | 'curator' | 'organizer' | 'admin'
export const roleLabels: Record<Role, string> = {
  student: 'Студент',
  curator: 'Куратор',
  organizer: 'Организатор',
  admin: 'Администратор',
}

export const demoAccounts = {
  student: 'student@campusflow.test',
  curator: 'curator@campusflow.test',
  admin: 'admin@campusflow.test',
} satisfies Record<Exclude<Role, 'organizer'>, string>
export const demoPassword = 'Demo2026!'

export interface User {
  id: string
  role: Role
  fullName: string
  email: string
  groupId?: string | null
  group?: string | null
  organizationId?: string | null
  createdAt?: string
}

export interface Group {
  id: string
  name: string
  program: string
}

export interface LoginInput {
  email: string
  password: string
}

export interface RegisterInput extends LoginInput {
  fullName: string
  groupId: string
  confirmation: string
}

export interface ProfileInput {
  fullName: string
  email: string
}

export interface Session {
  user: User
  token: string
}

export interface EventData {
  title: string
  description: string
  startsAt: string
  endsAt?: string
  location: string
  category: Category
  cover: Cover
  organizerName: string
}

export interface PublicEvent extends EventData {
  id: string
  featured: boolean
  registrationOpen: boolean
  completed?: boolean
}

export type EventStatus = 'draft' | 'pending' | 'approved' | 'rejected'
export const statusLabels: Record<EventStatus, string> = {
  draft: 'Черновик',
  pending: 'На модерации',
  approved: 'Одобрено',
  rejected: 'Отклонено',
}

export interface ModerationRecord {
  id: string
  decision: 'approved' | 'rejected'
  reason?: string
  createdAt: string
  actorName: string
}

export interface ManagedEvent {
  id: string
  status: EventStatus
  working: EventData
  published?: EventData
  createdBy: string
  updatedAt: string
  history: ModerationRecord[]
}

export interface EventFilters {
  category?: Category
  q?: string
  from?: string
  to?: string
  scope?: 'upcoming' | 'past'
  sort?: 'soon' | 'latest'
  page?: number
  pageSize?: number
}

export interface EventPage {
  items: PublicEvent[]
  total: number
  page: number
  pageSize: number
}

export interface Registration {
  id: string
  userId: string
  eventId: string
  createdAt: string
  status: 'active' | 'cancelled'
}

export interface Attendance {
  registrationId: string
  checkedAt?: string
  checkedBy?: string
}

export interface RegistrationView extends Registration {
  event: PublicEvent
  attendance?: Attendance
  qrAttendedAt?: string
}

export interface Participant extends Registration {
  fullName: string
  groupName: string
  attendance?: Attendance
}

export interface ParticipantList {
  event: ManagedEvent
  items: Participant[]
  attendanceOpen: boolean
}

export interface Period {
  from: string
  to: string
  category?: Category
  groupId?: string
}

export interface Metrics {
  studentCount: number
  uniqueRegistered: number | null
  registrations: number
  visits: number
  engagement: number | null
  attendanceRate: number | null
}

export interface ActivityBucket {
  label: string
  registrations: number
  visits: number
}

export interface StudentActivity {
  id: string
  fullName: string
  groupName?: string
  groupId?: string
  registrations: number | null
  visits: number | null
}

export interface Analytics {
  period: Period
  metrics: Metrics
  trend: ActivityBucket[]
  categories: (ActivityBucket & { category: Category })[]
  students: StudentActivity[]
}

export interface GroupAnalytics extends Analytics {
  group: Group
  groups?: { group: Group; metrics: Metrics }[]
}

export interface CollegeAnalytics extends Analytics {
  groups: { group: Group; metrics: Metrics }[]
}

export interface StudentDetail {
  student: Pick<User, 'id' | 'fullName' | 'groupId'>
  group: Group
  activity: Analytics
  history: RegistrationView[]
}

export interface AiEvidence {
  metric: string
  value: number
  unit?: '%'
  period: Period
  group: string
}

export interface AiReport {
  mode: 'mock'
  model: string
  generatedAt: string
  summary: string
  findings: { text: string; evidence: AiEvidence[] }[]
  recommendations: { action: string; reason: string }[]
  limitations: string[]
}

export interface ApiProblem {
  code: string
  message: string
  fieldErrors?: Record<string, string>
}

export class DomainError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly fieldErrors?: Record<string, string>,
  ) {
    super(message)
  }
}
