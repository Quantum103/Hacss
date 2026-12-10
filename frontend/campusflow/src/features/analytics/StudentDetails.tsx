import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router-dom'
import { privateKey, useSession } from '../../app/data'
import { CategoryBadge, EmptyState, ErrorState, Loading, PageHeading, usePageTitle } from '../../components/ui'
import { formatDate } from '../../domain/dates'
import { getAdminStudentActivity, getCuratorStudentActivity } from './student-detail-api'
import { PeriodForm, usePeriod } from './Period'
import styles from './analytics.module.css'

function periodKey(period: ReturnType<typeof usePeriod>['period']) {
  return `${period.from}/${period.to}/${period.category ?? ''}`
}

function StudentActivityPage({ curator }: { curator: boolean }) {
  const { data: user } = useSession()
  const { groupId = '', studentId = '', id = '' } = useParams()
  const targetStudent = studentId || id
  const { period, apply, suffix } = usePeriod()
  const query = useQuery({
    queryKey: [...privateKey, user?.id, 'student-activity', curator ? 'curator' : 'admin', groupId, targetStudent, period],
    queryFn: ({ signal }) => curator
      ? getCuratorStudentActivity(targetStudent, period, signal)
      : getAdminStudentActivity(groupId, targetStudent, period, signal),
    enabled: Boolean(user && targetStudent && (curator || groupId)),
  })

  const title = query.data?.student.fullName ?? 'Активность студента'
  const backPath = curator ? '/curator' : `/admin/groups/${groupId}`
  usePageTitle(title, true)

  return <>
    <Link className={styles.back} to={backPath + suffix}>К группе</Link>
    <PageHeading title={title} subtitle={query.data?.group.name ?? 'Индивидуальная история мероприятий'} />
    <div className="stack">
      <PeriodForm key={periodKey(period)} period={period} onApply={apply} includeCategory />
      {!targetStudent || (!curator && !groupId)
        ? <EmptyState title="Студент не выбран" />
        : query.isPending ? <Loading />
          : query.isError ? <ErrorState error={query.error} retry={() => void query.refetch()} />
            : <>
              <dl className={styles.metrics}>
                <div><dt>Регистрации</dt><dd>{query.data.statistics.registrations}</dd></div>
                <div><dt>Подтверждённые посещения</dt><dd>{query.data.statistics.visits}</dd></div>
                <div><dt>Посещаемость</dt><dd>{new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(query.data.statistics.attendanceRate)}%</dd></div>
              </dl>
              <section className="stack-compact" aria-labelledby="student-activity-history">
                <h2 id="student-activity-history">История мероприятий</h2>
                {query.data.history.length ? <ul className={styles.personHistory}>
                  {query.data.history.map((item) => <li className="card stack-compact" key={item.id}>
                    <div className="row">
                      <CategoryBadge category={item.category} />
                      <span className={`badge ${item.attended ? 'badge--green' : ''}`}>
                        {item.registrationStatus === 'cancelled'
                          ? 'Запись отменена'
                          : item.attended ? 'Посещение подтверждено' : 'Посещение не подтверждено'}
                      </span>
                    </div>
                    <h3><Link to={`/events/${item.eventId}`}>{item.eventTitle}</Link></h3>
                    <p className="small muted">Дата мероприятия: {formatDate(item.eventStartsAt, 'fullDate')}</p>
                    <p className="small muted">Дата регистрации: {formatDate(item.registeredAt, 'fullDate')}</p>
                  </li>)}
                </ul> : <EmptyState title="За выбранный период мероприятий нет" />}
              </section>
            </>}
    </div>
  </>
}

export function CuratorStudentDetails() {
  return <StudentActivityPage curator />
}

export function AdminStudentDetails() {
  return <StudentActivityPage curator={false} />
}
