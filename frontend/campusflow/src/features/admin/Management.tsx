import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { privateKey, useSession } from '../../app/data'
import { Button, EmptyState, ErrorState, Loading, Notice, PageHeading, usePageTitle } from '../../components/ui'
import { api, messageOf } from '../../lib/api'

function value(form: HTMLFormElement, name: string) {
  return String(new FormData(form).get(name) ?? '').trim()
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value))
}

export function AdminManagement() {
  usePageTitle('Управление', true)
  const { data: user } = useSession()
  const queryClient = useQueryClient()
  const [feedback, setFeedback] = useState('')
  const [selectedOrganizations, setSelectedOrganizations] = useState<Record<string, string>>({})
  const [inviteOrganization, setInviteOrganization] = useState('')
  const [inviteHours, setInviteHours] = useState('168')
  const [createdInvite, setCreatedInvite] = useState<{ token: string; organizationName: string } | null>(null)

  const queryKey = [...privateKey, user?.id, 'admin-management']
  const query = useQuery({
    queryKey,
    queryFn: async ({ signal }) => {
      const [organizations, curators, organizers, invites] = await Promise.all([
        api.adminOrganizations(signal),
        api.adminCurators(signal),
        api.adminOrganizers(signal),
        api.adminOrganizerInvites(signal),
      ])
      return { organizations, curators, organizers, invites }
    },
    enabled: user?.role === 'admin',
  })

  async function refresh(message: string) {
    setFeedback(message)
    await queryClient.invalidateQueries({ queryKey })
  }

  function showError(error: unknown) {
    setFeedback(messageOf(error))
  }

  const createOrganization = useMutation({
    mutationFn: (name: string) => api.createAdminOrganization(name),
    onSuccess: () => void refresh('Организация создана.'),
    onError: showError,
  })
  const createCurator = useMutation({
    mutationFn: (input: { fullName: string; groupName: string; password: string }) =>
      api.createAdminCurator(input.fullName, input.groupName, input.password),
    onSuccess: (curator) => void refresh(`Куратор «${curator.fullName}» создан и привязан к указанной группе. Вход — по ФИО и паролю.`),
    onError: showError,
  })
  const assignOrganization = useMutation({
    mutationFn: (input: { organizerId: string; organizationId: string }) =>
      api.assignAdminOrganizerOrganization(input.organizerId, input.organizationId),
    onSuccess: () => void refresh('Организатор привязан к организации.'),
    onError: showError,
  })
  const createInvite = useMutation({
    mutationFn: (input: { organizationId: string; expiresInHours: number }) =>
      api.createAdminOrganizerInvite(input.organizationId, input.expiresInHours),
    onSuccess: (result) => {
      const organizationName = query.data?.organizations.find((item) => item.id === result.invite.organizationId)?.name ?? 'Организация'
      setCreatedInvite({ token: result.token, organizationName })
      void refresh('Приглашение создано. Скопируйте ссылку: токен показывается только один раз.')
    },
    onError: showError,
  })
  const revokeInvite = useMutation({
    mutationFn: (inviteId: string) => api.revokeAdminOrganizerInvite(inviteId),
    onSuccess: () => void refresh('Приглашение отозвано.'),
    onError: showError,
  })

  function submitName(event: FormEvent<HTMLFormElement>, mutation: (name: string) => void, field: string) {
    event.preventDefault()
    const form = event.currentTarget
    const name = value(form, field)
    if (!name) {
      setFeedback('Заполните обязательное поле.')
      return
    }
    mutation(name)
    form.reset()
  }

  function submitCurator(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const fullName = value(form, 'fullName')
    const groupName = value(form, 'groupName')
    const password = String(new FormData(form).get('password') ?? '')
    if (!fullName || !groupName || Array.from(password).length < 12 || Array.from(password).length > 128) {
      setFeedback('Укажите ФИО, название группы и пароль длиной от 12 до 128 символов.')
      return
    }
    createCurator.mutate({ fullName, groupName, password })
    form.reset()
  }

  function submitInvite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!inviteOrganization) {
      setFeedback('Сначала создайте или выберите организацию.')
      return
    }
    createInvite.mutate({ organizationId: inviteOrganization, expiresInHours: Number(inviteHours) })
  }

  if (query.isPending) return <div className="container page-space"><Loading /></div>
  if (query.isError) return <div className="container page-space"><ErrorState error={query.error} retry={() => void query.refetch()} /></div>
  const data = query.data

  return <div className="container page-space stack">
    <PageHeading title="Управление" subtitle="Справочники колледжа, кураторы, организаторы и приглашения." />
    {feedback && <Notice tone="info">{feedback}</Notice>}

    <section className="card stack-compact">
      <h2>Организации</h2>
      <form className="form-actions" onSubmit={(event) => submitName(event, (name) => createOrganization.mutate(name), 'name')}>
        <label className="field">
          <span>Название новой организации</span>
          <input className="control" name="name" maxLength={160} required />
        </label>
        <Button type="submit" disabled={createOrganization.isPending}>Создать организацию</Button>
      </form>
      {data.organizations.length ? <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Организация</th><th>Организаторы</th><th>Создана</th></tr></thead>
          <tbody>{data.organizations.map((item) => <tr key={item.id}>
            <th>{item.name}</th><td>{item.organizerCount}</td><td>{formatDate(item.createdAt)}</td>
          </tr>)}</tbody>
        </table>
      </div> : <EmptyState title="Организаций пока нет" />}
    </section>

    <section className="card stack-compact">
      <h2>Создать куратора</h2>
      <p className="muted small">Укажите группу обычным текстом. Если её ещё нет в справочнике, backend создаст её при создании куратора. Для входа куратор использует ФИО и заданный пароль.</p>
      <form className="form-grid" onSubmit={submitCurator}>
        <label className="field"><span>Имя</span><input className="control" name="fullName" maxLength={120} required /></label>
        <label className="field"><span>Пароль (12–128 символов)</span><input className="control" name="password" type="password" minLength={12} maxLength={128} required /></label>
        <label className="field"><span>Группа</span><input className="control" name="groupName" maxLength={120} required /></label>
        <div className="form-actions"><Button type="submit" disabled={createCurator.isPending}>Создать куратора</Button></div>
      </form>
      {data.curators.length > 0 && <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Куратор</th><th>Группа</th><th>Студенты</th></tr></thead>
          <tbody>{data.curators.map((item) => <tr key={item.id}><th>{item.fullName}</th><td>{item.groupName || 'Не назначена'}</td><td>{item.studentCount}</td></tr>)}</tbody>
        </table>
      </div>}
    </section>

    <section className="card stack-compact">
      <h2>Организаторы</h2>
      {data.organizers.length ? <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Организатор</th><th>Email</th><th>Организация</th></tr></thead>
          <tbody>{data.organizers.map((organizer) => <tr key={organizer.id}>
            <th>{organizer.fullName}</th><td>{organizer.email}</td>
            <td><div className="stack-compact">
              <select className="control" aria-label={'Организация для ' + organizer.fullName}
                value={selectedOrganizations[organizer.id] ?? organizer.organizationId ?? ''}
                onChange={(event) => setSelectedOrganizations((previous) => ({ ...previous, [organizer.id]: event.target.value }))}>
                <option value="">Выберите организацию</option>
                {data.organizations.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
              <Button type="button" disabled={!selectedOrganizations[organizer.id] || assignOrganization.isPending}
                onClick={() => assignOrganization.mutate({ organizerId: organizer.id, organizationId: selectedOrganizations[organizer.id] })}>Сохранить</Button>
            </div></td>
          </tr>)}</tbody>
        </table>
      </div> : <EmptyState title="Организаторов пока нет"><p>Создайте приглашение ниже, чтобы добавить организатора.</p></EmptyState>}
    </section>

    <section className="card stack-compact">
      <h2>Приглашения организаторов</h2>
      <form className="form-grid" onSubmit={submitInvite}>
        <label className="field"><span>Организация</span>
          <select className="control" value={inviteOrganization} onChange={(event) => setInviteOrganization(event.target.value)} required>
            <option value="">Выберите организацию</option>
            {data.organizations.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label className="field"><span>Срок действия</span>
          <select className="control" value={inviteHours} onChange={(event) => setInviteHours(event.target.value)}>
            <option value="24">1 день</option><option value="72">3 дня</option><option value="168">7 дней</option>
            <option value="336">14 дней</option><option value="720">30 дней</option>
          </select>
        </label>
        <div className="form-actions"><Button type="submit" disabled={createInvite.isPending || !data.organizations.length}>Создать приглашение</Button></div>
      </form>
      {createdInvite && <Notice tone="success">
        Ссылка для {createdInvite.organizationName}. Токен показывается один раз; передайте ссылку только назначенному организатору.
        <input className="control" readOnly value={window.location.origin + '/organizer/register#' + new URLSearchParams({ token: createdInvite.token }).toString()} onFocus={(event) => event.currentTarget.select()} />
      </Notice>}
      {data.invites.length ? <div className="table-wrap">
        <table className="table">
          <thead><tr><th>Организация</th><th>Статус</th><th>Истекает</th><th>Действие</th></tr></thead>
          <tbody>{data.invites.map((invite) => <tr key={invite.id}>
            <th>{invite.organizationName}</th><td>{invite.status}</td><td>{formatDate(invite.expiresAt)}</td>
            <td>{invite.status === 'active' ? <Button variant="secondary" type="button" disabled={revokeInvite.isPending}
              onClick={() => revokeInvite.mutate(invite.id)}>Отозвать</Button> : '—'}</td>
          </tr>)}</tbody>
        </table>
      </div> : <EmptyState title="Приглашений пока нет" />}
    </section>
  </div>
}
