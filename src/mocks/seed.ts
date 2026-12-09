import { addDays, inputToIso, today } from '../domain/dates'
import {
  categoryKeys,
  demoAccounts,
  type Attendance,
  type Cover,
  type EventData,
  type Group,
  type ManagedEvent,
  type Registration,
  type User,
} from '../domain/model'

export interface StoredUser extends User {
  credential?: { salt: string; digest: string }
}

export interface StoredEvent extends ManagedEvent {
  featured: boolean
}

export interface DemoState {
  users: StoredUser[]
  groups: Group[]
  events: StoredEvent[]
  registrations: Registration[]
  attendance: Attendance[]
  sessions: { token: string; userId: string }[]
}

const groups: Group[] = [
  { id: 'is-24', name: 'ИС-24', program: 'Информационные системы' },
  { id: 'dz-23', name: 'ДЗ-23', program: 'Дизайн' },
  { id: 'lg-25', name: 'ЛГ-25', program: 'Логистика' },
  { id: 'ar-26', name: 'АР-26', program: 'Архитектура' },
]

const names = [
  ['Алина Соколова', 'Михаил Ким', 'Софья Лебедева', 'Никита Орлов', 'Яна Миронова', 'Роман Беляев', 'Валерия Исаева', 'Егор Лазарев', 'Лидия Морозова', 'Арсений Волков'],
  ['Анастасия Фомина', 'Тимур Корнеев', 'Елизавета Павлова', 'Артём Юдин', 'Полина Козлова', 'Дмитрий Аксёнов', 'Ульяна Рыбакова', 'Степан Медведев'],
  ['Вероника Зайцева', 'Алексей Новиков', 'Мария Титова', 'Глеб Рожков', 'Таисия Егорова', 'Илья Фёдоров', 'Арина Селезнёва'],
]

const upcoming: {
  id: string
  offset: number
  hours: [string, string]
  category: EventData['category']
  cover: Cover
  title: string
  location: string
  organizerName: string
  description: string
}[] = [
  {
    id: 'cinema', offset: 1, hours: ['17:30', '19:00'], category: 'culture', cover: 'cinema',
    title: 'Кино после пар', location: 'Актовый зал', organizerName: 'Киноклуб колледжа',
    description: 'Вечер студенческих короткометражек. Смотрим четыре фильма и обсуждаем с авторами, как меняется история от идеи до монтажа. Можно прийти на весь показ или присоединиться к обсуждению после сеанса.',
  },
  {
    id: 'lab', offset: 3, hours: ['15:10', '16:40'], category: 'study', cover: 'lab',
    title: 'Открытая лаборатория', location: 'Кабинет 304', organizerName: 'Лаборатория электроники',
    description: 'Соберём простую схему с датчиком света и посмотрим, как микроконтроллер реагирует на изменения освещённости. Всё необходимое будет на месте, опыт работы с электроникой необязателен.',
  },
  {
    id: 'basketball', offset: 4, hours: ['16:00', '18:30'], category: 'sports', cover: 'court',
    title: 'Кубок колледжа 3×3', location: 'Спортивный зал', organizerName: 'Спортивный клуб',
    description: 'Короткие матчи по правилам баскетбола 3×3. Приходите поддержать свою группу на трибунах или сыграть в составе сборной. Сбор участников за 15 минут до начала.',
  },
  {
    id: 'resume', offset: 6, hours: ['14:30', '16:00'], category: 'career', cover: 'career',
    title: 'Разбор первого резюме', location: 'Медиатека', organizerName: 'Центр карьеры',
    description: 'Подберём понятную структуру для первого резюме и разберём, как описать учебные проекты, практику и командную работу. При желании захватите черновик резюме.',
  },
  {
    id: 'photo-walk', offset: 8, hours: ['13:00', '14:30'], category: 'culture', cover: 'photo',
    title: 'Фотопрогулка по кампусу', location: 'Главный вход', organizerName: 'Творческая мастерская',
    description: 'Упражнения на композицию, свет и работу с отражениями. Для участия подойдёт камера телефона. В конце прогулки разберём удачные кадры в небольшой группе.',
  },
  {
    id: 'sensor', offset: 10, hours: ['16:20', '17:50'], category: 'study', cover: 'sensor',
    title: 'Датчики и городская среда', location: 'Кабинет 304', organizerName: 'Лаборатория электроники',
    description: 'Опыт с измерением шума и температуры. Попробуем собрать простой набор измерений, представить их на графике и сформулировать выводы по каждому месту.',
  },
  {
    id: 'portfolio', offset: 12, hours: ['15:30', '17:00'], category: 'career', cover: 'portfolio',
    title: 'Портфолио из учебных проектов', location: 'Медиатека', organizerName: 'Центр карьеры',
    description: 'Разбираемся, какие учебные работы стоит показать на собеседовании и как описать свою роль в командном проекте. Можно принести один проект для обсуждения.',
  },
]

const pastTitles = ['Монтаж коротких форм', 'Практикум по микроконтроллерам', 'Открытая тренировка', 'День стажировок', 'Вечер документального кино', 'Лаборатория городской среды', 'Первый тур лиги', 'Встреча с выпускниками']
const pastCovers: Cover[] = ['cinema', 'lab', 'court', 'career']
const pastCategories = ['culture', 'study', 'sports', 'career'] as const

export function createSeed(now: Date): DemoState {
  const day = today(now)
  const at = (offset: number, time: string) => {
    const iso = inputToIso(`${addDays(day, offset)}T${time}`)
    if (!iso) throw new Error('Некорректная дата демоданных.')
    return iso
  }
  const users: StoredUser[] = [
    { id: 'demo-admin', fullName: 'Ольга Громова', email: demoAccounts.admin, role: 'admin' },
    { id: 'demo-curator', fullName: 'Ирина Лазарева', email: demoAccounts.curator, role: 'curator', groupId: 'is-24' },
    ...names.flatMap((list, groupIndex) => list.map((fullName, studentIndex): StoredUser => {
      const groupId = groups[groupIndex].id
      const id = `${groupId}-${studentIndex + 1}`
      return {
        id, fullName, groupId, role: 'student',
        email: groupIndex === 0 && studentIndex === 0 ? demoAccounts.student : `${id}@campusflow.test`,
      }
    })),
  ]

  const makeEvent = (id: string, working: EventData, status: StoredEvent['status'], featured = false): StoredEvent => ({
    id, working, status, featured, createdBy: 'demo-admin', updatedAt: at(-2, '12:00'),
    published: status === 'approved' ? { ...working } : undefined,
    history: status === 'approved' || status === 'rejected' ? [{
      id: `review-${id}`, decision: status, createdAt: at(-2, '12:00'), actorName: 'Ольга Громова',
      reason: status === 'rejected' ? 'Уточните место проведения и формат встречи.' : undefined,
    }] : [],
  })

  const future = upcoming.map(({ id, offset, hours, ...data }) =>
    makeEvent(id, { ...data, startsAt: at(offset, hours[0]), endsAt: at(offset, hours[1]) }, 'approved', id === 'cinema'))
  const past = pastTitles.map((title, index) => {
    const offset = -2 - index * 4
    return makeEvent(`past-${index + 1}`, {
      title, startsAt: at(offset, '15:30'), endsAt: at(offset, '17:00'),
      category: pastCategories[index % categoryKeys.length], cover: pastCovers[index % pastCovers.length],
      organizerName: 'Студенческий клуб', location: ['Актовый зал', 'Кабинет 304', 'Спортивный зал', 'Медиатека'][index % 4],
      description: 'Встреча студентов разных групп. Участники познакомились с форматом занятия, попробовали выполнить практическое задание и обсудили результаты.',
    }, 'approved')
  })

  const draftDetails = future[3].working
  const management = [
    makeEvent('draft-day', { ...draftDetails, title: 'День открытых мастерских' }, 'draft'),
    makeEvent('pending-studio', { ...draftDetails, title: 'Открытая студия', startsAt: at(9, '13:00'), endsAt: at(9, '15:00') }, 'pending'),
    makeEvent('rejected-talk', { ...draftDetails, title: 'Встреча со стажёрами', startsAt: at(11, '15:00'), endsAt: at(11, '17:00') }, 'rejected'),
  ]

  const registrations: Registration[] = []
  const attendance: Attendance[] = []
  past.forEach((event, eventIndex) => {
    users.filter((user) => user.role === 'student').forEach((user, userIndex) => {
      if (userIndex % 11 === 8 || (user.groupId === 'lg-25' && userIndex % 4 === 3)) return
      if ((userIndex * 3 + eventIndex) % 7 > 2) return
      const id = `r-${event.id}-${user.id}`
      registrations.push({
        id, userId: user.id, eventId: event.id, status: 'active', createdAt: at(-3 - eventIndex * 4, '13:00'),
      })
      if ((userIndex + eventIndex * 2) % 5 < (user.groupId === 'lg-25' ? 2 : 4)) {
        attendance.push({ registrationId: id, checkedAt: at(-2 - eventIndex * 4, '17:10'), checkedBy: 'demo-admin' })
      }
    })
  })
  registrations.push(
    { id: 'r-demo-lab', userId: 'is-24-1', eventId: 'lab', status: 'active', createdAt: at(-1, '12:00') },
    { id: 'r-demo-film', userId: 'is-24-3', eventId: 'cinema', status: 'active', createdAt: at(-1, '15:10') },
    { id: 'r-demo-court', userId: 'lg-25-2', eventId: 'basketball', status: 'cancelled', createdAt: at(-1, '14:00') },
  )

  return { users, groups: structuredClone(groups), events: [...future, ...past, ...management], registrations, attendance, sessions: [] }
}
