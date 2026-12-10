import { useEffect, useState, type FormEvent } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'
import { establishSession } from '../../app/data'
import { Button, ErrorState, Loading, Notice, PageHeading, usePageTitle } from '../../components/ui'
import { api, messageOf } from '../../lib/api'

function dateLabel(value: string) {
  return new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long', timeStyle: 'short' }).format(new Date(value))
}

export function OrganizerInviteRegister() {
  usePageTitle('Регистрация организатора')
  const navigate = useNavigate()
  const [inviteToken] = useState(() => new URLSearchParams(window.location.hash.replace(/^#/, '')).get('token') ?? '')
  const preview = useQuery({
    queryKey: ['organizer-invite-preview', inviteToken],
    queryFn: ({ signal }) => api.inspectOrganizerInvite(inviteToken, signal),
    enabled: Boolean(inviteToken),
    retry: false,
  })
  const accept = useMutation({
    mutationFn: (input: { fullName: string; email: string; password: string }) =>
      api.acceptOrganizerInvite({ ...input, inviteToken }),
    onSuccess: async (session) => {
      await establishSession(session)
      void navigate('/organizer/events', { replace: true })
    },
  })

  useEffect(() => {
    if (window.location.hash) {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
    }
  }, [])

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const data = new FormData(form)
    const fullName = String(data.get('fullName') ?? '').trim()
    const email = String(data.get('email') ?? '').trim()
    const password = String(data.get('password') ?? '')
    if (!fullName || !email || Array.from(password).length < 12 || Array.from(password).length > 128) {
      return
    }
    accept.mutate({ fullName, email, password })
  }

  return <div className="container page-space stack">
    <PageHeading title="Регистрация организатора" subtitle="Создайте учётную запись по одноразовому приглашению администратора." />
    {!inviteToken ? <Notice tone="danger">В ссылке отсутствует токен приглашения. Попросите администратора создать новую ссылку.</Notice>
      : preview.isPending ? <Loading label="Проверяем приглашение" />
        : preview.isError ? <ErrorState error={preview.error} />
          : <section className="card stack-compact">
            <h2>{preview.data.organizationName}</h2>
            <p className="muted small">Приглашение действительно до {dateLabel(preview.data.expiresAt)}.</p>
            <form className="form" onSubmit={submit}>
              <label className="field"><span>ФИО</span><input className="control" name="fullName" maxLength={120} autoComplete="name" required /></label>
              <label className="field"><span>Email</span><input className="control" name="email" type="email" maxLength={254} autoComplete="email" required /></label>
              <label className="field"><span>Пароль (12–128 символов)</span><input className="control" name="password" type="password" minLength={12} maxLength={128} autoComplete="new-password" required /></label>
              {accept.isError && <Notice tone="danger">{messageOf(accept.error)}</Notice>}
              <Button type="submit" disabled={accept.isPending}>{accept.isPending ? 'Создаём учётную запись…' : 'Завершить регистрацию'}</Button>
            </form>
          </section>}
    <p className="muted small">Токен используется только для проверки и активации приглашения и не сохраняется в постоянном хранилище браузера.</p>
  </div>
}
