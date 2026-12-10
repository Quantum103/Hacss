import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { privateKey, queryClient, useSession } from '../../app/data'
import { Button, EmptyState, ErrorState, Field, Loading, Notice, PageHeading, usePageTitle } from '../../components/ui'
import { api, ApiError, messageOf } from '../../lib/api'
import { api as liveApi } from '../../lib/api.live'

export function ReviewReports() {
  const { data: user } = useSession()
  const [selected, setSelected] = useState('')
  usePageTitle('Qwen — аналитика отзывов', true)
  const events = useQuery({
    queryKey: [...privateKey, user?.id, 'managed-events'],
    queryFn: ({ signal }) => api.managedEvents(signal),
  })
  const eligible = events.data?.filter(({ status, working }) =>
    status === 'approved' && Boolean(working.endsAt && Date.parse(working.endsAt) <= Date.now())) ?? []
  const id = eligible.some((event) => event.id === selected) ? selected : eligible[0]?.id ?? ''
  const reportKey = [...privateKey, user?.id, 'review-report', id]
  const report = useQuery({
    queryKey: reportKey,
    queryFn: ({ signal }) => liveApi.reviewReport(id, signal),
    enabled: Boolean(id),
  })
  const generate = useMutation({
    mutationFn: (eventId: string) => liveApi.generateReviewReport(eventId),
    onSuccess: (result, eventId) => queryClient.setQueryData([...privateKey, user?.id, 'review-report', eventId], result),
  })

  return <div className="stack">
    <PageHeading title="Qwen — аналитика отзывов" subtitle="Сводка по отзывам о прошедшем мероприятии." />
    {events.isPending && <Loading />}
    {events.isError && <ErrorState error={events.error} retry={() => void events.refetch()} />}
    {events.isSuccess && !id && <EmptyState title="Прошедших мероприятий пока нет" />}
    {id && <section className="card stack-compact">
      <Field id="qwen-event" label="Мероприятие">
        <select id="qwen-event" className="control" value={id} disabled={generate.isPending}
          onChange={(event) => { setSelected(event.target.value); generate.reset() }}>
          {eligible.map((event) => <option key={event.id} value={event.id}>{event.working.title}</option>)}
        </select>
      </Field>
      <p className="muted small">Запуск отправит в Qwen до 40 последних отзывов без данных аккаунтов.</p>
      <div><Button onClick={() => generate.mutate(id)} disabled={generate.isPending || report.isFetching}>
        {generate.isPending ? 'Qwen анализирует отзывы…' : 'Запустить Qwen'}
      </Button></div>
      {report.isFetching && <Loading />}
      {report.isError && <ErrorState error={report.error} retry={() => void report.refetch()} />}
      {generate.isError && (generate.error instanceof ApiError && generate.error.problem.code === 'no_reviews'
        ? <EmptyState title="Отзывов пока нет" />
        : <Notice tone="danger">{messageOf(generate.error)}</Notice>)}
      {report.data && <div className="stack-compact">
        <h2>Сохранённый отчёт</h2>
        <p><strong>Тональность</strong> {report.data.sentiment}</p>
        <p>{report.data.summary}</p>
        <h3>Ключевые темы</h3>
        {report.data.themes.length ? <ul>{report.data.themes.map((item, index) => <li key={index}>{item}</li>)}</ul> : <p>Темы не выделены.</p>}
        <h3>Проблемные места</h3>
        {report.data.issues.length ? <ul>{report.data.issues.map((item, index) => <li key={index}>{item}</li>)}</ul> : <p>Проблемы не выделены.</p>}
      </div>}
    </section>}
  </div>
}
