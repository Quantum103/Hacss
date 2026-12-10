import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { useState } from 'react'
import { invalidateActivity, publicKey, useRegistrations, useSession } from '../../app/data'
import { eventBackPath } from '../../app/paths'
import { Button, CategoryBadge, ConfirmDialog, ErrorState, EventMeta, Loading, Notice, usePageTitle } from '../../components/ui'
import { PixelTiles } from '../../components/PixelTiles'
import { api, ApiError, messageOf } from '../../lib/api'
import { mockMode } from '../../lib/config'
import { EventReview } from './EventReview'
import { Poster } from './Poster'
import styles from './events.module.css'

export function EventDetails() {
  const { id = '' } = useParams()
  const location = useLocation()
  const [params, setParams] = useSearchParams()
  const [prompt, setPrompt] = useState(false)
  const [saved, setSaved] = useState(false)
  const session = useSession()
  const student = session.data?.role === 'student' ? session.data : undefined
  const registrations = useRegistrations(student?.id)
  const event = useQuery({ queryKey: [...publicKey, 'event', id], queryFn: ({ signal }) => api.event(id, signal) })
  const back = eventBackPath((location.state as { back?: unknown } | null)?.back)
  const current = registrations.data?.find((item) => item.eventId === id && item.status === 'active')
  const intent = params.get('intent') === 'register'
  const intentUrl = `/events/${encodeURIComponent(id)}?intent=register`
  usePageTitle(event.data?.title ?? 'Событие', event.isError)

  function closePrompt() {
    setPrompt(false)
    if (intent) {
      const next = new URLSearchParams(params)
      next.delete('intent')
      setParams(next, { replace: true, preventScrollReset: true, state: { back } })
    }
  }

  const join = useMutation({
    mutationFn: () => api.join(id),
    onSuccess: async () => {
      setSaved(true)
      await invalidateActivity()
    },
    onError: (error) => {
      if (error instanceof ApiError && error.problem.code === 'ALREADY_REGISTERED') void invalidateActivity()
    },
  })

  if (event.isPending) return <div className="container page-space"><Loading kind="hero" label="Загрузка события" /></div>
  if (event.isError) return <div className="container page-space"><ErrorState error={event.error} retry={() => void event.refetch()} /></div>
  const item = event.data
  const ready = Boolean(student && registrations.isSuccess && !current && !saved && item.registrationOpen)
  const showPrompt = (prompt || intent) && (ready || join.isPending || join.isSuccess)

  return <article className={`container ${styles.details}`}>
    <Link className={styles.back} to={back} viewTransition>{back === '/' ? 'На главную' : 'К афише'}</Link>
    <div className={styles.detailHead} data-pixel-entry>
      <div className="row"><CategoryBadge category={item.category} />{item.completed && <span className="badge">Завершено</span>}</div>
      <h1>{item.title}</h1>
      <EventMeta date={item.startsAt} end={item.endsAt} location={item.location} full />
    </div>
    <div className={styles.detailGrid}>
      <div className={styles.detailStory}>
        <Poster cover={item.cover} className={styles.detailPoster} priority revealOnScroll transitionId={item.id}
          sizes="(max-width: 755px) 95vw, (max-width: 1400px) 63vw, 880px" />
        <div className={styles.detailDescription} data-pixel-entry>
          <PixelTiles mode="scroll" />
          <h2>О событии</h2>
          <p>{item.description}</p>
        </div>
        {!mockMode && item.completed && student && current && <EventReview key={id} eventId={id} studentId={student.id} attended={Boolean(current.attendance)} />}
      </div>
      <aside className={styles.signupCard} aria-label="Запись на мероприятие">
        <h2>Участие</h2>
        <dl><div><dt>Организатор</dt><dd>{item.organizerName}</dd></div></dl>
        {session.isError && <ErrorState error={session.error} retry={() => void session.refetch()} />}
        {session.isPending ? <Button disabled>Проверяем вход…</Button>
          : saved || current ? <div className="stack-compact">
            <Notice tone="success">{saved ? 'Вы записались на событие.' : 'Вы уже записаны на событие.'}</Notice>
            <Link className="button button--secondary" to="/student/registrations">Мои события</Link>
          </div>
            : !item.registrationOpen ? <Notice>{item.completed ? 'Мероприятие завершено. Запись недоступна.' : 'Запись закрыта. Событие уже началось.'}</Notice>
              : session.isError ? null
                : !session.data ? <div className="stack-compact">
                  <Link className="button button--primary" to={`/login?returnTo=${encodeURIComponent(intentUrl)}`} state={{ back }}>Записаться</Link>
                  <p className="muted small">После входа вы вернётесь к этому событию.</p>
                </div>
                  : !student ? <Notice>Запись доступна из аккаунта студента.</Notice>
                    : registrations.isError ? <ErrorState error={registrations.error} retry={() => void registrations.refetch()} />
                      : <Button disabled={!ready || join.isPending} onClick={() => { join.reset(); setPrompt(true) }}>
                        {registrations.isPending ? 'Проверяем запись…' : 'Записаться'}
                      </Button>}
      </aside>
    </div>
    {showPrompt && <ConfirmDialog title="Подтвердите запись" onCancel={closePrompt} busy={join.isPending} closing={join.isSuccess}
      actions={(close) => <><Button variant="secondary" disabled={join.isPending} onClick={close}>Не сейчас</Button>
        <Button disabled={join.isPending} onClick={() => join.mutate()}>{join.isPending ? 'Записываем…' : 'Подтвердить запись'}</Button></>}>
      <div className="stack-compact">
        <p>{item.title}</p>
        <EventMeta date={item.startsAt} location={item.location} />
        {join.isError && <Notice tone="danger">{messageOf(join.error)}</Notice>}
      </div>
    </ConfirmDialog>}
  </article>
}
