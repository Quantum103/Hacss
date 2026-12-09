import { useMutation, useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Download } from 'lucide-react'
import { invalidateActivity, privateKey, useSession } from '../../app/data'
import { Button, EmptyState, ErrorState, Loading, Notice, PageHeading, usePageTitle } from '../../components/ui'
import { formatDate, formatTime } from '../../domain/dates'
import type { Participant } from '../../domain/model'
import { api, messageOf } from '../../lib/api'
import { downloadParticipants } from '../../lib/csv'
import styles from './admin.module.css'

export function EventParticipants() {
  const { id = '' } = useParams()
  const { data: user } = useSession()
  const query = useQuery({ queryKey: [...privateKey, user?.id, 'participants', id], queryFn: ({ signal }) => api.participants(id, signal) })
  const [term, setTerm] = useState('')
  const [group, setGroup] = useState('')
  const [status, setStatus] = useState('active')
  const [sort, setSort] = useState('name')
  const [page, setPage] = useState(1)
  const [notice, setNotice] = useState('')
  usePageTitle('Участники события', true)
  const mark = useMutation({
    mutationFn: ({ participant, present }: { participant: Participant; present: boolean }) => api.mark(id, participant.id, present),
    onSuccess: async (_, { participant, present }) => {
      setNotice(present ? `Посещение отмечено: ${participant.fullName}.` : `Отметка снята: ${participant.fullName}.`)
      await invalidateActivity()
    },
  })
  const source = query.data
  const title = source?.event.published?.title ?? source?.event.working.title
  const groups = [...new Set(source?.items.map((item) => item.groupName))].sort((a, b) => a.localeCompare(b, 'ru'))
  const search = term.trim().toLocaleLowerCase('ru-RU')
  const filtered = (source?.items ?? []).filter((item) => (!group || item.groupName === group) && (!status || item.status === status)
    && (!search || item.fullName.toLocaleLowerCase('ru-RU').includes(search)))
    .sort((a, b) => sort === 'date' ? b.createdAt.localeCompare(a.createdAt) : a.fullName.localeCompare(b.fullName, 'ru'))
  const size = 10
  const lastPage = Math.max(1, Math.ceil(filtered.length / size))
  const currentPage = Math.min(page, lastPage)
  const visible = filtered.slice((currentPage - 1) * size, currentPage * size)

  function change(set: (value: string) => void, value: string) {
    set(value)
    setPage(1)
  }

  function toggle(participant: Participant, present: boolean) {
    if (mark.isPending) return
    setNotice('')
    mark.mutate({ participant, present })
  }

  return <>
    <Link className={styles.back} to="/admin/events">К событиям</Link>
    <PageHeading title="Участники" subtitle={title} />
    {query.isPending ? <Loading /> : query.isError ? <ErrorState error={query.error} retry={() => void query.refetch()} />
      : <div className="stack-compact">
        <div className="table-tools">
          <label className="field"><span>Поиск по имени</span><input className="control" type="search" value={term}
            onChange={(event) => change(setTerm, event.target.value)} /></label>
          <label className="field"><span>Группа</span><select className="control" value={group} onChange={(event) => change(setGroup, event.target.value)}>
            <option value="">Все группы</option>{groups.map((item) => <option key={item} value={item}>{item}</option>)}
          </select></label>
          <label className="field"><span>Статус записи</span><select className="control" value={status} onChange={(event) => change(setStatus, event.target.value)}>
            <option value="active">Активные</option><option value="cancelled">Отменённые</option><option value="">Все записи</option>
          </select></label>
          <label className="field"><span>Сортировка участников</span><select className="control" value={sort} onChange={(event) => change(setSort, event.target.value)}>
            <option value="name">По имени</option><option value="date">По дате записи</option>
          </select></label>
        </div>
        <div className={styles.participantActions}>
          <p className="muted small" role="status">Строк в выгрузке с учётом фильтров: {filtered.length}</p>
          <Button variant="secondary" disabled={!filtered.length || !title}
            onClick={() => { if (title) downloadParticipants(filtered, title, id) }}>
            <Download size={17} aria-hidden="true" />Скачать CSV
          </Button>
        </div>
        {!query.data.attendanceOpen && <p className="muted small">Отметки посещения доступны после окончания события.</p>}
        {notice && <Notice tone="success">{notice}</Notice>}
        {mark.isError && <Notice tone="danger">{messageOf(mark.error)}</Notice>}
        {visible.length ? <div className="table-wrap" role="region" aria-label="Таблица участников" tabIndex={0}>
          <table className={`table ${styles.participantTable}`}>
            <thead><tr><th scope="col">Участник</th><th scope="col">Группа</th><th scope="col">Дата записи</th>
              <th scope="col">Статус</th><th scope="col">Посещение</th></tr></thead>
            <tbody>{visible.map((participant) => <tr key={participant.id}>
              <th scope="row">{participant.fullName}</th><td>{participant.groupName}</td>
              <td className="cell-date"><time dateTime={participant.createdAt}>{formatDate(participant.createdAt)}, {formatTime(participant.createdAt)}</time></td>
              <td><span className={`badge ${participant.status === 'active' ? 'badge--green' : ''}`}>
                {participant.status === 'active' ? 'Активна' : 'Отменена'}
              </span></td>
              <td>{query.data.attendanceOpen && participant.status === 'active' ? <label className={styles.check}>
                <input type="checkbox"
                  checked={mark.isPending && mark.variables.participant.id === participant.id ? mark.variables.present : Boolean(participant.attendance)}
                  aria-disabled={mark.isPending || undefined}
                  onChange={(event) => toggle(participant, event.target.checked)} />
                <span>Посетил<span className="sr-only"> — {participant.fullName}</span></span>
              </label> : <span className="muted small">{participant.attendance ? 'Подтверждено' : 'Без отметки'}</span>}</td>
            </tr>)}</tbody>
          </table>
        </div> : <EmptyState title="Участники не найдены"><p>Для выбранных условий записей нет.</p></EmptyState>}
        {lastPage > 1 && <div className="form-actions">
          <Button variant="secondary" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Назад</Button>
          <span className="small">Страница {currentPage} из {lastPage}</span>
          <Button variant="secondary" disabled={currentPage === lastPage} onClick={() => setPage(currentPage + 1)}>Дальше</Button>
        </div>}
      </div>}
  </>
}
