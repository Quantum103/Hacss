import { useMutation, useQuery } from '@tanstack/react-query'
import { useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { boardPath } from '../../app/paths'
import { invalidateActivity, privateKey, publicKey, queryClient, sessionKey, useRegistrations, useSession } from '../../app/data'
import { Button, CategoryBadge, ConfirmDialog, EmptyState, ErrorState, EventMeta, Field, Loading, Notice, PageHeading, fieldAria, focusInvalid, usePageTitle } from '../../components/ui'
import { formatDate } from '../../domain/dates'
import type { RegistrationView, User } from '../../domain/model'
import { api, fieldsOf, messageOf } from '../../lib/api'
import { Poster } from '../events/Poster'
import styles from './student.module.css'

function RegistrationRow({ item, cancel }: { item: RegistrationView; cancel?: () => void }) {
  return <li className={styles.registration}>
    <div className={styles.rowCopy}>
      <div className="row">
        <CategoryBadge category={item.event.category} />
        <span className={`badge ${item.attendance ? 'badge--green' : ''}`}>
          {item.status === 'cancelled' ? 'Отменена' : item.attendance ? 'Посещение подтверждено' : item.event.registrationOpen ? 'Вы записаны' : 'Без отметки'}
        </span>
      </div>
      <h3><Link to={`/events/${item.eventId}`}>{item.event.title}</Link></h3>
      <EventMeta date={item.event.startsAt} location={item.event.location} />
      {item.attendance && <p className="small muted">Отмечено {formatDate(item.attendance.checkedAt, 'fullDate')}</p>}
    </div>
    {cancel && <Button variant="secondary" onClick={cancel}>Отменить запись</Button>}
  </li>
}

export function StudentHome() {
  usePageTitle('Кабинет студента', true)
  const { data: user } = useSession()
  const registrations = useRegistrations(user?.id)
  const active = registrations.data?.filter((item) => item.status === 'active') ?? []
  const upcoming = active.filter((item) => item.event.registrationOpen)
  const next = upcoming[0]
  return <>
    <PageHeading title="Кабинет студента" subtitle={user?.fullName} />
    {registrations.isPending ? <Loading /> : registrations.isError
      ? <ErrorState error={registrations.error} retry={() => void registrations.refetch()} />
      : <div className="stack">
        <dl className={styles.studentStats}>
          <div><dt>Предстоящие записи</dt><dd>{upcoming.length}</dd></div>
          <div><dt>Подтверждённые посещения</dt><dd>{active.filter((item) => item.attendance).length}</dd></div>
          <div><dt>Всего активных записей</dt><dd>{active.length}</dd></div>
        </dl>
        <section className="stack-compact" aria-labelledby="next-event">
          <h2 id="next-event">Ближайшее событие</h2>
          {next ? <article className={styles.nextEvent}>
            <Poster cover={next.event.cover} sizes="(max-width: 580px) 90vw, 290px" />
            <div className="stack-compact">
              <CategoryBadge category={next.event.category} />
              <h3>{next.event.title}</h3>
              <EventMeta date={next.event.startsAt} location={next.event.location} />
              <Link className="text-link" to={`/events/${next.eventId}`}>О событии</Link>
            </div>
          </article> : <EmptyState title="Предстоящих записей нет"
            action={<Link className="button button--primary" to={boardPath}>Открыть афишу</Link>} />}
        </section>
        <div className="form-actions"><Link className="button button--secondary" to="/student/registrations">Мои записи и посещения</Link></div>
      </div>}
  </>
}

const tabs = [
  { id: 'upcoming', label: 'Предстоящие' },
  { id: 'past', label: 'История записей' },
  { id: 'attendance', label: 'Посещения' },
  { id: 'cancelled', label: 'Отменённые' },
] as const

export function StudentRegistrations() {
  usePageTitle('Мои события', true)
  const [params, setParams] = useSearchParams()
  const view = tabs.find((tab) => tab.id === params.get('view'))?.id ?? 'upcoming'
  const { data: user } = useSession()
  const [chosen, setChosen] = useState<RegistrationView>()
  const [notice, setNotice] = useState('')
  const registrations = useRegistrations(user?.id)
  const attendance = useQuery({
    queryKey: [...privateKey, user?.id, 'attendance'],
    queryFn: ({ signal }) => api.attendance(signal),
    enabled: view === 'attendance' && Boolean(user),
  })
  const cancellation = useMutation({
    mutationFn: (id: string) => api.cancel(id),
    onSuccess: async () => {
      setChosen(undefined)
      setNotice('Запись отменена.')
      await invalidateActivity()
    },
  })
  const result = view === 'attendance' ? attendance : registrations
  const items = (result.data ?? []).filter((item) => {
    if (view === 'attendance') return Boolean(item.attendance)
    if (view === 'cancelled') return item.status === 'cancelled'
    return item.status === 'active' && item.event.registrationOpen === (view === 'upcoming')
  })
  if (view !== 'upcoming') items.reverse()

  return <>
    <PageHeading title="Мои события" subtitle="Записи на мероприятия и подтверждённые посещения." />
    <div className="stack">
      <div className={styles.tabs} role="group" aria-label="Список моих событий">
        {tabs.map((tab) => <Button key={tab.id} variant={view === tab.id ? 'primary' : 'secondary'}
          aria-pressed={view === tab.id} onClick={() => setParams(tab.id === 'upcoming' ? {} : { view: tab.id }, { preventScrollReset: true })}>
          {tab.label}
        </Button>)}
      </div>
      {notice && <Notice tone="success">{notice}</Notice>}
      {result.isError ? <ErrorState error={result.error} retry={() => void result.refetch()} />
        : result.isPending ? <Loading />
          : items.length ? <ul className={styles.registrationList}>
            {items.map((item) => <RegistrationRow key={item.id} item={item}
              cancel={view === 'upcoming' ? () => { cancellation.reset(); setNotice(''); setChosen(item) } : undefined} />)}
          </ul> : <EmptyState title={view === 'attendance' ? 'Подтверждённых посещений нет' : 'В этом списке пока нет записей'}
            action={<Link className="button button--secondary" to={boardPath}>К афише</Link>} />}
    </div>
    {chosen && <ConfirmDialog title="Отменить запись?" onCancel={() => { if (!cancellation.isPending) setChosen(undefined) }}
      actions={<>
        <Button variant="secondary" disabled={cancellation.isPending} onClick={() => setChosen(undefined)}>Оставить запись</Button>
        <Button variant="danger" disabled={cancellation.isPending} onClick={() => cancellation.mutate(chosen.id)}>
          {cancellation.isPending ? 'Отменяем…' : 'Отменить запись'}
        </Button>
      </>}>
      <div className="stack-compact">
        <p>{chosen.event.title}</p>
        {cancellation.isError && <Notice tone="danger">{messageOf(cancellation.error)}</Notice>}
      </div>
    </ConfirmDialog>}
  </>
}

function ProfileForm({ user }: { user: User }) {
  const form = useRef<HTMLFormElement>(null)
  const groups = useQuery({ queryKey: [...publicKey, 'groups'], queryFn: ({ signal }) => api.groups(signal) })
  const group = groups.data?.find((item) => item.id === user.groupId)
  const update = useMutation({
    mutationFn: api.profile,
    onSuccess: (next) => queryClient.setQueryData(sessionKey, next),
    onError: () => focusInvalid(form.current),
  })
  const errors = fieldsOf(update.error)
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (update.isPending) return
    const data = new FormData(event.currentTarget)
    update.mutate({ fullName: String(data.get('fullName') ?? ''), email: String(data.get('email') ?? '') })
  }
  return <form className={`card form ${styles.profile}`} onSubmit={save} ref={form} noValidate>
    {group && <dl className={styles.profileGroup}><dt>Группа</dt><dd>{group.name} — {group.program}</dd></dl>}
    <Field id="profile-name" label="Имя и фамилия" error={errors.fullName}>
      <input id="profile-name" className="control" name="fullName" defaultValue={user.fullName} maxLength={100}
        required {...fieldAria('profile-name', errors.fullName)} />
    </Field>
    <Field id="profile-email" label="Электронная почта" error={errors.email}>
      <input id="profile-email" name="email" type="email" className="control" defaultValue={user.email} maxLength={150}
        required {...fieldAria('profile-email', errors.email)} />
    </Field>
    {update.isError && <Notice tone="danger">{messageOf(update.error)}</Notice>}
    {update.isSuccess && <Notice tone="success">Профиль обновлён.</Notice>}
    <div className="form-actions"><Button type="submit" disabled={update.isPending}>{update.isPending ? 'Сохраняем…' : 'Сохранить профиль'}</Button></div>
  </form>
}

export function StudentProfile() {
  usePageTitle('Профиль', true)
  const { data: user } = useSession()
  return <>
    <PageHeading title="Профиль" subtitle="Данные вашего демонстрационного аккаунта." />
    {user ? <ProfileForm key={user.id} user={user} /> : <Loading />}
  </>
}
