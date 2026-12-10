import { useMutation, useQuery } from '@tanstack/react-query'
import type { FormEvent } from 'react'
import { invalidateActivity, privateKey } from '../../app/data'
import { Button, ErrorState, Field, Loading, Notice } from '../../components/ui'
import { messageOf } from '../../lib/api'
import { api, type EventReview as Review } from '../../lib/api.live'

const fields = [
  ['advantages', 'Что понравилось'],
  ['disadvantages', 'Что можно улучшить'],
  ['wishes', 'Пожелания'],
] as const

export function EventReview({ eventId, studentId, attended }: { eventId: string; studentId: string; attended: boolean }) {
  const review = useQuery({
    queryKey: [...privateKey, studentId, 'review', eventId],
    queryFn: ({ signal }) => api.ownReview(eventId, signal),
  })
  const attendance = useMutation({ mutationFn: () => api.markAttendance(eventId), onSuccess: invalidateActivity })
  const submit = useMutation({ mutationFn: (data: Review) => api.submitEventReview(eventId, data), onSuccess: invalidateActivity })
  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    submit.mutate({
      rating: Number(data.get('rating')),
      advantages: String(data.get('advantages')),
      disadvantages: String(data.get('disadvantages')),
      wishes: String(data.get('wishes')),
    })
  }
  return <section className="card stack-compact" aria-label="Ваш отзыв">
    <h2>Ваш отзыв</h2>
    {review.isPending && <Loading />}
    {review.isError && <ErrorState error={review.error} retry={() => void review.refetch()} />}
    {review.data && <>
      <Notice tone="success">Отзыв сохранён. Оценка {review.data.rating} из 5.</Notice>
      {fields.map(([name, label]) => review.data?.[name] && <div key={name}>
        <h3>{label}</h3><p style={{ overflowWrap: 'anywhere', whiteSpace: 'pre-wrap' }}>{review.data[name]}</p>
      </div>)}
    </>}
    {review.isSuccess && !review.data && (!attended ? <div>
      <Button onClick={() => attendance.mutate()} disabled={attendance.isPending}>Подтвердить посещение</Button>
      {attendance.isError && <Notice tone="danger">{messageOf(attendance.error)}</Notice>}
    </div> : <form className="form" onSubmit={send}>
      <Field id="review-rating" label="Оценка">
        <select id="review-rating" name="rating" className="control" required defaultValue="">
          <option value="" disabled>Выберите оценку</option>
          {[5, 4, 3, 2, 1].map((rating) => <option key={rating} value={rating}>{rating}</option>)}
        </select>
      </Field>
      {fields.map(([name, label]) => <Field key={name} id={`review-${name}`} label={label}>
        <textarea id={`review-${name}`} name={name} className="control" maxLength={5000} />
      </Field>)}
      {submit.isError && <Notice tone="danger">{messageOf(submit.error)}</Notice>}
      <Button type="submit" disabled={submit.isPending || review.isFetching}>
        {submit.isPending ? 'Отправляем…' : 'Отправить отзыв'}
      </Button>
    </form>)}
  </section>
}
