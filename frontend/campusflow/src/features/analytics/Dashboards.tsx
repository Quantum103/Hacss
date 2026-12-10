import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { establishSession, invalidateEvents, privateKey, useSession } from '../../app/data'
import { Button, CategoryBadge, ConfirmDialog, EmptyState, ErrorState, EventMeta, Loading, Notice, PageHeading, usePageTitle } from '../../components/ui'
import { inPeriod } from '../../domain/dates'
import { api, messageOf } from '../../lib/api'
import { mockMode } from '../../lib/config'
import { ActivityCharts, GroupTable, MetricsStrip, StudentTable } from './Charts'
import { PeriodForm, usePeriod } from './Period'
import styles from './analytics.module.css'

function periodKey(period: ReturnType<typeof usePeriod>['period']) {
  return `${period.from}/${period.to}/${period.category ?? ''}/${period.groupId ?? ''}`
}

function GroupOverview({ curator }: { curator: boolean }) {
  const { data: user } = useSession()
  const { groupId = '' } = useParams()
  const id = curator ? 'all' : groupId
  const { period, apply, suffix } = usePeriod()
  const query = useQuery({
    queryKey: [...privateKey, user?.id, 'overview', id, period],
    queryFn: ({ signal }) => api.overview(id, period, signal),
    enabled: Boolean(id),
  })
  const root = curator ? '/curator' : `/admin/groups/${id}`
  const title = query.data ? curator && id === 'all' ? 'Закреплённые группы' : `Группа ${query.data.group.name}` : 'Активность группы'
  usePageTitle(title, true)
  return <>
    {!curator && <Link className={styles.back} to={`/admin/groups${suffix}`}>Все группы</Link>}
    <PageHeading title={title} subtitle={query.data?.group.program ?? (curator ? 'Кабинет куратора' : undefined)} />
    <div className="stack">
      <PeriodForm key={periodKey(period)} period={period} onApply={apply} />
      {!id ? <EmptyState title="Группа не назначена" />
        : query.isPending ? <Loading /> : query.isError
          ? <ErrorState error={query.error} retry={() => void query.refetch()} />
          : <>
            <MetricsStrip metrics={query.data.metrics} />
            <ActivityCharts analytics={query.data} />
            {curator && query.data.groups && <GroupTable groups={query.data.groups} suffix="" searchable groupHref={() => undefined} />}
            <StudentTable title={curator && id === 'all' ? 'Студенты закреплённых групп' : 'Студенты группы'} students={query.data.students} studentHref={(studentId) => curator
              ? (mockMode ? `${root}/students/${studentId}${suffix}` : `${root}/groups/${query.data.students.find((student) => student.id === studentId)?.groupId ?? ''}/students/${studentId}${suffix}`)
              : `/admin/groups/${id}/students/${studentId}${suffix}`} />
          </>}
    </div>
  </>
}

export function CuratorHome() { return <GroupOverview curator /> }
export function AdminGroup() { return <GroupOverview curator={false} /> }

function PersonDetail({ curator }: { curator: boolean }) {
  const { data: user } = useSession()
  const { groupId = '', studentId = '', id = '' } = useParams()
  const group = curator ? groupId || user?.groupId || '' : groupId
  const person = curator ? studentId || id : studentId
  const { period, apply, suffix } = usePeriod()
  const query = useQuery({
    queryKey: [...privateKey, user?.id, 'person', group, person, period],
    queryFn: ({ signal }) => api.student(group, person, period, signal),
    enabled: Boolean(group && person),
  })
  const name = query.data?.student.fullName ?? 'Активность студента'
  usePageTitle(name, true)
  const link = curator ? '/curator' : `/admin/groups/${group}`
  const history = query.data?.history.filter((item) => inPeriod(item.event.startsAt, period)
    && (!period.category || item.event.category === period.category)) ?? []
  return <>
    <Link className={styles.back} to={`${link}${suffix}`}>К группе</Link>
    <PageHeading title={name} subtitle={query.data?.group.name} />
    <div className="stack">
      <PeriodForm key={periodKey(period)} period={period} onApply={apply} />
      {!group ? <EmptyState title="Группа не назначена" />
        : query.isPending ? <Loading /> : query.isError
          ? <ErrorState error={query.error} retry={() => void query.refetch()} />
          : <>
            <MetricsStrip metrics={query.data.activity.metrics} />
            <section className="stack-compact" aria-labelledby="person-history">
              <h2 id="person-history">История событий</h2>
              {history.length ? <ul className={styles.personHistory}>{[...history].reverse().map((item) => <li className="card stack-compact" key={item.id}>
                <div className="row"><CategoryBadge category={item.event.category} /><span className={`badge ${item.attendance ? 'badge--green' : ''}`}>
                  {item.status === 'cancelled' ? 'Запись отменена' : item.attendance ? 'Посещение подтверждено' : 'Запись без отметки'}
                </span></div>
                <h3><Link to={`/events/${item.eventId}`}>{item.event.title}</Link></h3>
                <EventMeta date={item.event.startsAt} location={item.event.location} />
              </li>)}</ul> : <EmptyState title="В выбранном периоде событий нет" />}
            </section>
          </>}
    </div>
  </>
}

export function CuratorStudent() { return <PersonDetail curator /> }
export function AdminStudent() { return <PersonDetail curator={false} /> }

function DemoReset() {
  const [confirm, setConfirm] = useState(false)
  const navigate = useNavigate()
  const reset = useMutation({
    mutationFn: api.reset,
  })
  async function finishReset() {
    setConfirm(false)
    if (!reset.isSuccess) return
    await establishSession(null)
    void navigate('/login', { replace: true })
    await invalidateEvents()
  }
  return <div className={styles.reset}>
    <Button variant="quiet" onClick={() => { reset.reset(); setConfirm(true) }}>Сбросить демоданные</Button>
    {confirm && <ConfirmDialog title="Сбросить демоданные?" onCancel={() => void finishReset()} busy={reset.isPending} closing={reset.isSuccess}
      actions={(close) => <><Button variant="secondary" disabled={reset.isPending} onClick={close}>Отмена</Button>
        <Button variant="danger" disabled={reset.isPending} onClick={() => reset.mutate()}>{reset.isPending ? 'Сбрасываем…' : 'Сбросить демоданные'}</Button></>}>
      <div className="stack-compact">
        <p>Ваши изменения в браузере будут удалены, а исходные вымышленные данные восстановлены.</p>
        {reset.isError && <Notice tone="danger">{messageOf(reset.error)}</Notice>}
      </div>
    </ConfirmDialog>}
  </div>
}

function CollegeDashboard({ groupsOnly }: { groupsOnly: boolean }) {
  const { data: user } = useSession()
  const { period, apply, suffix } = usePeriod()
  const groupsQuery = useQuery({
    queryKey: [...privateKey, user?.id, 'analytics-groups'],
    queryFn: ({ signal }) => api.adminGroups(signal),
  })
  const query = useQuery({
    queryKey: [...privateKey, user?.id, 'college', period], queryFn: ({ signal }) => api.college(period, signal),
  })
  const title = groupsOnly ? 'Группы колледжа' : 'Обзор колледжа'
  usePageTitle(title, true)
  return <>
    <PageHeading title={title} subtitle={groupsOnly ? 'Показатели групп по завершённым мероприятиям.' : 'Регистрации, посещения и активность групп.'} />
    <div className="stack">
      <PeriodForm key={periodKey(period)} period={period} onApply={apply}>
        <label className="field"><span>Группа</span>
          <select className="control" name="groupId" defaultValue={period.groupId ?? ''}>
            <option value="">Все группы колледжа</option>
            {(groupsQuery.data ?? []).map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
          </select>
        </label>
      </PeriodForm>
      {query.isPending ? <Loading /> : query.isError ? <ErrorState error={query.error} retry={() => void query.refetch()} />
        : <>
          {!groupsOnly && <><MetricsStrip metrics={query.data.metrics} /><ActivityCharts analytics={query.data} /></>}
          <GroupTable groups={query.data.groups} suffix={suffix} searchable={groupsOnly}
            groupHref={(groupId) => groupId === 'unassigned' ? undefined : `/admin/groups/${groupId}${suffix}`} />
        </>}
      {mockMode && !groupsOnly && <DemoReset />}
    </div>
  </>
}

export function AdminHome() { return <CollegeDashboard groupsOnly={false} /> }
export function AdminGroups() { return <CollegeDashboard groupsOnly /> }
