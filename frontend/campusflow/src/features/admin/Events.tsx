import { useMutation, useQuery } from '@tanstack/react-query'
import { useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { invalidateEvents, privateKey, queryClient, useSession } from '../../app/data'
import { submissionFollowUp } from '../../app/paths'
import { Button, CategoryBadge, EmptyState, ErrorState, EventMeta, Field, Loading, Notice, PageHeading, fieldAria, focusInvalid, usePageTitle } from '../../components/ui'
import { formatDate, formatTime, inputToIso, localInput } from '../../domain/dates'
import {
  categories, categoryKeys, coverLabels, statusLabels,
  type Category, type Cover, type EventData, type EventStatus, type ManagedEvent,
} from '../../domain/model'
import { api, fieldsOf, messageOf } from '../../lib/api'
import { Poster } from '../events/Poster'
import { mockMode } from '../../lib/config'
import styles from './admin.module.css'

export function EventStatusTag({ status }: { status: EventStatus }) {
  const tone = { draft: '', pending: 'badge--orange', approved: 'badge--green', rejected: 'badge--danger' }
  return <span className={`badge ${tone[status]}`}>{statusLabels[status]}</span>
}

export function managedKey(userId: string | undefined, id: string) {
  return [...privateKey, userId, 'managed-event', id]
}

const pageSize = 10

export function AdminEvents() {
  usePageTitle('Управление событиями', true)
  const { data: user } = useSession()
  const query = useQuery({ queryKey: [...privateKey, user?.id, 'managed-events'], queryFn: ({ signal }) => api.managedEvents(signal) })
  const organizer = user?.role === 'organizer'
  const basePath = organizer ? '/organizer' : '/admin'
  const [text, setText] = useState('')
  const [status, setStatus] = useState('')
  const [mine, setMine] = useState(false)
  const [sort, setSort] = useState('recent')
  const [page, setPage] = useState(1)
  const search = text.trim().toLocaleLowerCase('ru-RU')
  const filtered = (query.data ?? []).filter((event) => (!status || event.status === status)
    && (!organizer || !mine || event.createdBy === user?.id)
    && (!search || event.working.title.toLocaleLowerCase('ru-RU').includes(search)))
  if (sort === 'date') filtered.sort((a, b) => a.working.startsAt.localeCompare(b.working.startsAt))
  const maxPage = Math.max(1, Math.ceil(filtered.length / pageSize))
  const activePage = Math.min(page, maxPage)
  const items = filtered.slice((activePage - 1) * pageSize, activePage * pageSize)

  return <>
    <PageHeading title="События" subtitle="Черновики, опубликованные анонсы и списки участников."
      action={<Link className="button button--primary" to={`${basePath}/events/new`}>Создать событие</Link>} />
    <div className="stack-compact">
      <div className="table-tools">
        <label className="field"><span>Поиск по названию</span>
          <input className="control" type="search" value={text} onChange={(event) => { setText(event.target.value); setPage(1) }} />
        </label>
        <label className="field"><span>Статус редакции</span>
          <select className="control" value={status} onChange={(event) => { setStatus(event.target.value); setPage(1) }}>
            <option value="">Все статусы</option>
            {Object.entries(statusLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
          </select>
        </label>
        <label className="field"><span>Сортировка событий</span>
          <select className="control" value={sort} onChange={(event) => { setSort(event.target.value); setPage(1) }}>
            <option value="recent">По изменению</option><option value="date">По дате события</option>
          </select>
        </label>
        {organizer && <label className={styles.check}><input type="checkbox" checked={mine} onChange={(event) => { setMine(event.target.checked); setPage(1) }} />Мои события</label>}
      </div>
      {query.isPending ? <Loading /> : query.isError ? <ErrorState error={query.error} retry={() => void query.refetch()} />
        : items.length ? <>
          <p className="muted small" role="status">Найдено: {filtered.length}</p>
          <div className="table-wrap" role="region" aria-label="Список событий" tabIndex={0}>
            <table className={`table ${styles.eventsTable}`}>
              <thead><tr><th scope="col">Событие</th><th scope="col">Дата</th><th scope="col">Статус редакции</th><th scope="col">Действия</th></tr></thead>
              <tbody>{items.map((item) => <tr key={item.id}>
                <th scope="row">{organizer || mockMode ? <Link to={`${basePath}/events/${item.id}/edit`}>{item.working.title}</Link> : item.working.title}
                  {item.published && <span className="muted small">Есть публикация</span>}</th>
                <td className="cell-date"><time dateTime={item.working.startsAt}>{formatDate(item.working.startsAt)}, {formatTime(item.working.startsAt)}</time></td>
                <td><EventStatusTag status={item.status} /></td>
                <td><div className={styles.tableActions}>
                  <Link to={`${basePath}/events/${item.id}/participants`} aria-label={`Участники события «${item.working.title}»`}>Участники</Link>
                  {!organizer && item.status === 'pending' && <Link to={`/admin/moderation/${item.id}`} aria-label={`Проверить событие «${item.working.title}»`}>Проверить</Link>}
                </div></td>
              </tr>)}</tbody>
            </table>
          </div>
          {maxPage > 1 && <div className="form-actions">
            <Button variant="secondary" disabled={activePage <= 1} onClick={() => setPage(activePage - 1)}>Назад</Button>
            <span className="small">Страница {activePage} из {maxPage}</span>
            <Button variant="secondary" disabled={activePage >= maxPage} onClick={() => setPage(activePage + 1)}>Дальше</Button>
          </div>}
        </> : <EmptyState title="Событий не найдено"><p>Попробуйте изменить фильтры.</p></EmptyState>}
    </div>
  </>
}

function formValues(event?: EventData) {
  return {
    title: event?.title ?? '',
    description: event?.description ?? '',
    startsAt: event ? localInput(event.startsAt) : '',
    endsAt: event?.endsAt ? localInput(event.endsAt) : '',
    location: event?.location ?? '',
    organizerName: event?.organizerName ?? '',
    category: event?.category ?? 'study',
    cover: event?.cover ?? 'lab',
  }
}

function Editor({ current }: { current?: ManagedEvent }) {
  const { data: user } = useSession()
  const navigate = useNavigate()
  const location = useLocation()
  const form = useRef<HTMLFormElement>(null)
  const publishesDirectly = user?.role === 'admin' && !mockMode
  const [values, setValues] = useState(() => formValues(current?.working))
  const [dirty, setDirty] = useState(false)
  const [saved, setSaved] = useState(Boolean((location.state as { saved?: boolean } | null)?.saved))
  const pending = current?.status === 'pending'
  const submissionTarget = current ? submissionFollowUp(user?.role, current.id) : undefined
  const save = useMutation({
    mutationFn: (data: EventData) => api.saveEvent(data, current?.id),
    onSuccess: async (event) => {
      queryClient.setQueryData(managedKey(user?.id, event.id), event)
      setDirty(false)
      setSaved(true)
      await invalidateEvents()
      if (publishesDirectly) {
        void navigate(`/events/${event.id}`, { replace: true })
        return
      }
      if (!current) void navigate((user?.role === 'organizer' ? '/organizer' : '/admin') + `/events/${event.id}/edit`, { replace: true, state: { saved: true } })
    },
    onError: () => focusInvalid(form.current),
  })
  const submitReview = useMutation({
    mutationFn: (id: string) => api.review(id, 'submit'),
    onSuccess: async (event) => {
      queryClient.setQueryData(managedKey(user?.id, event.id), event)
      setSaved(false)
      await invalidateEvents()
    },
  })
  const errors = fieldsOf(save.error)

  function update<K extends keyof typeof values>(key: K, value: (typeof values)[K]) {
    setValues((previous) => ({ ...previous, [key]: value }))
    setDirty(true)
    setSaved(false)
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || save.isPending) return
    save.mutate({
      ...values, startsAt: inputToIso(values.startsAt) ?? values.startsAt,
      endsAt: values.endsAt ? inputToIso(values.endsAt) ?? values.endsAt : undefined,
    })
  }

  const formStart = inputToIso(values.startsAt)
  const lastRejection = current?.history.find((item) => item.decision === 'rejected')
  return <div className={styles.editorGrid}>
    <div className="stack">
      {current?.published && <Notice>
        Публичная афиша показывает одобренную версию. Новые поля появятся после модерации.
        {' '}<Link to={`/events/${current.id}`}>Открыть публикацию</Link>
      </Notice>}
      {current?.status === 'rejected' && lastRejection?.reason && <Notice tone="danger">{lastRejection.reason}</Notice>}
      {saved && <Notice tone="success">Черновик сохранён.</Notice>}
      {pending && submissionTarget && <Notice tone="success">Мероприятие отправлено на модерацию. <Link to={submissionTarget.to}>{submissionTarget.label}</Link></Notice>}
      <form className="card form" ref={form} onSubmit={submit} noValidate>
        <fieldset className={`form-grid ${styles.fieldset}`} disabled={pending || save.isPending}>
          <legend className="sr-only">Данные события</legend>
          <div className="form-span">
            <Field id="event-title" label="Название" error={errors.title}>
              <input id="event-title" className="control" maxLength={100} required value={values.title}
                onChange={(event) => update('title', event.target.value)} {...fieldAria('event-title', errors.title)} />
            </Field>
          </div>
          <Field id="event-start" label="Начало, МСК" error={errors.startsAt}>
            <input id="event-start" type="datetime-local" className="control" required value={values.startsAt}
              onChange={(event) => update('startsAt', event.target.value)} {...fieldAria('event-start', errors.startsAt)} />
          </Field>
          <Field id="event-end" label="Окончание, МСК" error={errors.endsAt}>
            <input id="event-end" type="datetime-local" className="control" required={!mockMode} value={values.endsAt}
              onChange={(event) => update('endsAt', event.target.value)} {...fieldAria('event-end', errors.endsAt)} />
          </Field>
          <Field id="event-place" label="Место" error={errors.location}>
            <input id="event-place" className="control" maxLength={100} required value={values.location}
              onChange={(event) => update('location', event.target.value)} {...fieldAria('event-place', errors.location)} />
          </Field>
          {mockMode && <Field id="event-organizer" label="Организатор" error={errors.organizerName}>
            <input id="event-organizer" className="control" maxLength={100} required value={values.organizerName}
              onChange={(event) => update('organizerName', event.target.value)} {...fieldAria('event-organizer', errors.organizerName)} />
          </Field>}
          <Field id="event-category" label="Категория" error={errors.category}>
            <select id="event-category" className="control" value={values.category}
              onChange={(event) => update('category', event.target.value as Category)} {...fieldAria('event-category', errors.category)}>
              {categoryKeys.map((key) => <option key={key} value={key}>{categories[key].label}</option>)}
            </select>
          </Field>
          <Field id="event-cover" label="Постер" error={errors.cover}>
            <select id="event-cover" className="control" value={values.cover}
              onChange={(event) => update('cover', event.target.value as Cover)} {...fieldAria('event-cover', errors.cover)}>
              {Object.entries(coverLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </Field>
          <div className="form-span">
            <Field id="event-description" label="Описание" error={errors.description}>
              <textarea id="event-description" className="control" maxLength={1800} required value={values.description}
                onChange={(event) => update('description', event.target.value)} {...fieldAria('event-description', errors.description)} />
            </Field>
          </div>
        </fieldset>
        {save.isError && <Notice tone="danger">{messageOf(save.error)}</Notice>}
        {!pending && <div className="form-actions">
          <Button type="submit" disabled={save.isPending || submitReview.isPending}>{save.isPending ? 'Сохраняем…' : publishesDirectly ? 'Опубликовать' : 'Сохранить черновик'}</Button>
          {current && (current.status === 'draft' || current.status === 'rejected') && <Button
            variant="secondary" disabled={dirty || save.isPending || submitReview.isPending}
            onClick={() => submitReview.mutate(current.id)}>
            {submitReview.isPending ? 'Отправляем…' : 'Отправить на модерацию'}
          </Button>}
          {dirty && current && <span className="muted small">Сохраните изменения перед отправкой.</span>}
        </div>}
        {submitReview.isError && <Notice tone="danger">{messageOf(submitReview.error)}</Notice>}
      </form>
    </div>
    <aside className={`card ${styles.editorPreview}`}>
      <h2>Предпросмотр</h2>
      <Poster cover={values.cover} className={styles.previewPoster} sizes="(max-width: 850px) 90vw, 320px" />
      <div className="row"><CategoryBadge category={values.category} />{current && <EventStatusTag status={current.status} />}</div>
      <h3>{values.title || 'Название события'}</h3>
      {formStart && <EventMeta date={formStart} location={values.location || 'Место проведения'} />}
      {values.description && <p className={`small muted ${styles.eventDescription}`}>{values.description}</p>}
    </aside>
  </div>
}

export function AdminEditor() {
  const { id } = useParams()
  const { data: user } = useSession()
  const query = useQuery({
    queryKey: managedKey(user?.id, id ?? ''), queryFn: ({ signal }) => api.managedEvent(id ?? '', signal), enabled: Boolean(id),
  })
  const title = id ? 'Редактировать событие' : 'Новое событие'
  usePageTitle(title, true)
  return <>
    <Link className={styles.back} to={user?.role === 'organizer' ? '/organizer/events' : '/admin/events'}>К событиям</Link>
    <PageHeading title={title} subtitle={query.data?.working.title} />
    {id && query.isPending ? <Loading /> : id && query.isError
      ? <ErrorState error={query.error} retry={() => void query.refetch()} />
      : <Editor key={query.data?.id ?? 'new'} current={query.data} />}
  </>
}
