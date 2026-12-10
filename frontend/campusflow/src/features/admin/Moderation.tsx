import { useMutation, useQuery } from '@tanstack/react-query'
import { useRef, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { invalidateEvents, privateKey, queryClient, useSession } from '../../app/data'
import { adminEventsPath } from '../../app/paths'
import { Button, CategoryBadge, ConfirmDialog, EmptyState, ErrorState, EventMeta, Field, Loading, Notice, PageHeading, fieldAria, focusInvalid, usePageTitle } from '../../components/ui'
import { formatDate, formatTime } from '../../domain/dates'
import { api, fieldsOf, messageOf } from '../../lib/api'
import { Poster } from '../events/Poster'
import { EventStatusTag, managedKey } from './Events'
import styles from './admin.module.css'

export function ModerationQueue() {
  usePageTitle('Модерация', true)
  const { data: user } = useSession()
  const query = useQuery({ queryKey: [...privateKey, user?.id, 'pending'], queryFn: ({ signal }) => api.pending(signal) })
  return <>
    <PageHeading title="Модерация" subtitle="Редакции, ожидающие проверки и решения." />
    {query.isPending ? <Loading /> : query.isError ? <ErrorState error={query.error} retry={() => void query.refetch()} />
      : query.data.length ? <ul className={styles.reviewList}>
        {query.data.map((event) => <li className="card" key={event.id}>
          <div className="stack-compact">
            <div className="row"><CategoryBadge category={event.working.category} />
              {event.published && <span className="badge">Правки публикации</span>}</div>
            <h2><Link to={`/admin/moderation/${event.id}`}>{event.working.title}</Link></h2>
            <EventMeta date={event.working.startsAt} location={event.working.location} />
          </div>
          <Link className="button button--secondary" to={`/admin/moderation/${event.id}`}
            aria-label={`Проверить событие «${event.working.title}»`}>Проверить</Link>
        </li>)}
      </ul> : <EmptyState title="Очередь пуста" action={<Link className="button button--secondary" to="/admin/events">К событиям</Link>}>
        <p>Новые редакции появятся здесь после отправки.</p>
      </EmptyState>}
  </>
}

export function ModerationDetail() {
  const { id = '' } = useParams()
  const { data: user } = useSession()
  const [decision, setDecision] = useState<'approve' | 'reject'>()
  const [notice, setNotice] = useState('')
  const form = useRef<HTMLFormElement>(null)
  const query = useQuery({ queryKey: managedKey(user?.id, id), queryFn: ({ signal }) => api.managedEvent(id, signal) })
  const review = useMutation({
    mutationFn: ({ action, reason }: { action: 'approve' | 'reject'; reason?: string }) => api.review(id, action, reason),
    onSuccess: async (event) => {
      setNotice(event.status === 'approved' ? 'Редакция одобрена и опубликована.' : 'Редакция отклонена.')
      queryClient.setQueryData(managedKey(user?.id, id), event)
      await invalidateEvents()
    },
    onError: () => focusInvalid(form.current),
  })
  usePageTitle('Проверка события', true)
  function submit(event?: FormEvent<HTMLFormElement>) {
    event?.preventDefault()
    if (!decision || review.isPending) return
    const reason = event ? String(new FormData(event.currentTarget).get('reason') ?? '') : undefined
    review.mutate({ action: decision, reason })
  }

  return <>
    <Link className={styles.back} to="/admin/moderation">К очереди модерации</Link>
    <PageHeading title={query.data?.working.title ?? 'Проверка события'} subtitle="Редакция на проверке администратора" />
    {query.isPending ? <Loading /> : query.isError ? <ErrorState error={query.error} retry={() => void query.refetch()} />
      : <div className="stack">
        {notice && <Notice tone="success">{notice}</Notice>}
        <article className={`card ${styles.reviewCard}`}>
          <Poster cover={query.data.working.cover} className={styles.reviewPoster} sizes="(max-width: 700px) 90vw, 350px" />
          <div className="stack-compact">
            <div className="row"><EventStatusTag status={query.data.status} /><CategoryBadge category={query.data.working.category} /></div>
            <EventMeta date={query.data.working.startsAt} end={query.data.working.endsAt} location={query.data.working.location} full />
            <p><strong>Организатор</strong> {query.data.working.organizerName}</p>
            <p className={styles.eventDescription}>{query.data.working.description}</p>
            {query.data.published && <Link to={`/events/${id}`}>Текущая публикация</Link>}
          </div>
        </article>
        {query.data.status === 'pending' ? <div className="form-actions">
          <Button onClick={() => { review.reset(); setDecision('approve') }}>Одобрить и опубликовать</Button>
          <Button variant="secondary" onClick={() => { review.reset(); setDecision('reject') }}>Отклонить</Button>
        </div> : <div className="form-actions"><Link className="button button--secondary" to={adminEventsPath}>К списку событий</Link></div>}
        {query.data.history.length > 0 && <section className="stack-compact">
          <h2>История решений</h2>
          <ul className={styles.history}>{query.data.history.map((item) => <li className="card" key={item.id}>
            <div className="row"><EventStatusTag status={item.decision} />
              <span className="small muted">{formatDate(item.createdAt, 'fullDate')}, {formatTime(item.createdAt)} · {item.actorName}</span></div>
            {item.reason && <p>{item.reason}</p>}
          </li>)}</ul>
        </section>}
      </div>}
    {decision && <ConfirmDialog
      title={decision === 'approve' ? 'Опубликовать редакцию?' : 'Отклонить редакцию?'}
      onCancel={() => setDecision(undefined)} busy={review.isPending} closing={review.isSuccess}
      actions={(close) => <>
        <Button variant="secondary" disabled={review.isPending} onClick={close}>Отмена</Button>
        {decision === 'approve'
          ? <Button disabled={review.isPending} onClick={() => submit()}>{review.isPending ? 'Публикуем…' : 'Опубликовать'}</Button>
          : <Button type="submit" form="reject-event" variant="danger" disabled={review.isPending}>
            {review.isPending ? 'Сохраняем…' : 'Отклонить редакцию'}
          </Button>}
      </>}>
      <div className="stack-compact">
        {decision === 'approve' ? <p>Проверьте дату, время, место и описание. После одобрения анонс появится в публичной афише.</p>
          : <form id="reject-event" ref={form} onSubmit={submit} noValidate>
            <Field id="reject-reason" label="Причина отклонения" error={fieldsOf(review.error).reason}>
              <textarea id="reject-reason" className="control" name="reason" maxLength={500} required
                {...fieldAria('reject-reason', fieldsOf(review.error).reason)} />
            </Field>
          </form>}
        {review.isError && <Notice tone="danger">{messageOf(review.error)}</Notice>}
      </div>
    </ConfirmDialog>}
  </>
}
