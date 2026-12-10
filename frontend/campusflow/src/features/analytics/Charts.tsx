import { useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { EmptyState } from '../../components/ui'
import { PixelTiles } from '../../components/PixelTiles'
import type { ActivityBucket, Analytics, Group, Metrics, StudentActivity } from '../../domain/model'
import styles from './analytics.module.css'

const number = new Intl.NumberFormat('ru-RU')

export function ratio(value: number | null) {
  return value === null ? 'Нет данных' : `${number.format(value)}%`
}

export function MetricsStrip({ metrics }: { metrics: Metrics }) {
  const items = [
    { label: 'Студенты', value: number.format(metrics.studentCount) },
    { label: 'Уникальные записавшиеся', value: metrics.uniqueRegistered === null ? 'Нет данных' : number.format(metrics.uniqueRegistered) },
    { label: 'Активные записи', value: number.format(metrics.registrations) },
    { label: 'Посещения', value: number.format(metrics.visits) },
    { label: 'Вовлечённость', value: ratio(metrics.engagement) },
    { label: 'Посещаемость', value: ratio(metrics.attendanceRate) },
  ]
  return <dl className={styles.metrics}>
    {items.map(({ label, value }) => <div key={label}>
      <dt>{label}</dt><dd className={value === 'Нет данных' ? styles.noValue : ''}>{value}</dd>
    </div>)}
  </dl>
}

function ChartTable({ data, name }: { data: ActivityBucket[]; name: string }) {
  return <details className={styles.chartTable}>
    <summary>Данные графика</summary>
    <div className="table-wrap">
      <table className="table" aria-label={name}>
        <thead><tr><th scope="col">Раздел</th><th scope="col" className="numeric">Записи</th><th scope="col" className="numeric">Посещения</th></tr></thead>
        <tbody>{data.map((item) => <tr key={item.label}>
          <th scope="row">{item.label}</th><td className="numeric">{item.registrations}</td><td className="numeric">{item.visits}</td>
        </tr>)}</tbody>
      </table>
    </div>
  </details>
}

function Legend() {
  return <div className={styles.legend}><span>Записи</span><span>Посещения</span></div>
}

function BarPair({ item, max, horizontal = false }: { item: ActivityBucket; max: number; horizontal?: boolean }) {
  return <div className={horizontal ? styles.barPairHorizontal : styles.barPairVertical}>
    {([['registrations', item.registrations], ['visits', item.visits]] as const).map(([series, value]) => {
      const extent = `${(value / max) * 100}%`
      return <span key={series} className={styles[series]} style={horizontal ? { width: extent } : { height: extent }} />
    })}
  </div>
}

export function ActivityCharts({ analytics }: { analytics: Analytics }) {
  const trendId = useId()
  const catId = useId()
  if (!analytics.metrics.registrations && !analytics.metrics.visits) {
    return <EmptyState title="В этом периоде нет активности"><p>Попробуйте выбрать другой период или категорию.</p></EmptyState>
  }
  const trendMax = Math.max(1, ...analytics.trend.flatMap((item) => [item.registrations, item.visits]))
  const categoryMax = Math.max(1, ...analytics.categories.flatMap((item) => [item.registrations, item.visits]))
  return <div className={styles.chartGrid}>
    <section className={`card ${styles.chart}`} aria-labelledby={trendId}>
      <h2 id={trendId}>Динамика</h2>
      <Legend />
      <div className={styles.trend} aria-hidden="true">
        {analytics.trend.map((item) => <div className={styles.trendColumn} key={item.label}>
          <div className={styles.trendBars} title={`${item.label}. Записи: ${item.registrations}, посещения: ${item.visits}`}>
            <BarPair item={item} max={trendMax} />
          </div>
          <span>{item.label}</span>
        </div>)}
      </div>
      <ChartTable data={analytics.trend} name="Данные динамики" />
    </section>
    {analytics.categories.length > 0 && <section className={`card ${styles.chart}`} aria-labelledby={catId}>
      <h2 id={catId}>По категориям</h2>
      <Legend />
      <div className={styles.breakdown} aria-hidden="true">
        {analytics.categories.map((item) => <div key={item.category}>
          <span>{item.label}</span><strong>{item.registrations} / {item.visits}</strong>
          <BarPair item={item} max={categoryMax} horizontal />
        </div>)}
      </div>
      <ChartTable data={analytics.categories} name="Данные по категориям" />
    </section>}
  </div>
}

export function StudentTable({ students, studentHref, title = 'Студенты группы' }: { students: StudentActivity[]; studentHref?: (id: string) => string; title?: string }) {
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<'name' | 'registrations' | 'visits'>('name')
  const term = search.trim().toLocaleLowerCase('ru-RU')
  const visible = students.filter((student) => student.fullName.toLocaleLowerCase('ru-RU').includes(term))
    .sort((a, b) => sort === 'name' ? a.fullName.localeCompare(b.fullName, 'ru') : (b[sort] ?? -1) - (a[sort] ?? -1) || a.fullName.localeCompare(b.fullName, 'ru'))
  return <section className="stack-compact" aria-labelledby="student-table-title">
    <PixelTiles mode="scroll" />
    <h2 id="student-table-title">{title}</h2>
    <div className="table-tools">
      <label className="field"><span>Поиск по имени</span>
        <input className="control" type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
      </label>
      <label className="field"><span>Сортировка студентов</span>
        <select className="control" value={sort} onChange={(event) => setSort(event.target.value as typeof sort)}>
          <option value="name">По имени</option><option value="registrations">По записям</option><option value="visits">По посещениям</option>
        </select>
      </label>
    </div>
    {!visible.length ? <EmptyState title={students.length ? 'Студенты не найдены' : 'В группе пока нет студентов'} />
      : <div className="table-wrap" role="region" aria-label="Таблица студентов" tabIndex={0}>
        <table className="table">
          <thead><tr><th scope="col">Студент</th>{students.some((student) => student.groupName) && <th scope="col">Группа</th>}<th scope="col" className="numeric">Записи</th><th scope="col" className="numeric">Посещения</th></tr></thead>
          <tbody>{visible.map((student) => <tr key={student.id}>
            <th scope="row">{studentHref ? <Link to={studentHref(student.id)}>{student.fullName}</Link> : student.fullName}</th>
            {students.some((item) => item.groupName) && <td>{student.groupName ?? '—'}</td>}
            <td className="numeric">{student.registrations ?? '—'}</td><td className="numeric">{student.visits ?? '—'}</td>
          </tr>)}</tbody>
        </table>
      </div>}
  </section>
}

export function GroupTable({
  groups, suffix, searchable = false, groupHref,
}: { groups: { group: Group; metrics: Metrics }[]; suffix: string; searchable?: boolean; groupHref?: (id: string) => string | undefined }) {
  const [search, setSearch] = useState('')
  const [sort, setSort] = useState<'group' | 'registrations' | 'visits'>('group')
  const term = search.trim().toLocaleLowerCase('ru-RU')
  const shown = groups.filter(({ group }) => `${group.name} ${group.program}`.toLocaleLowerCase('ru-RU').includes(term))
    .sort((a, b) => sort === 'group' ? a.group.name.localeCompare(b.group.name, 'ru') : b.metrics[sort] - a.metrics[sort])
  return <section className="stack-compact" aria-labelledby="group-table-title">
    <PixelTiles mode="scroll" />
    <h2 id="group-table-title">Сравнение групп</h2>
    {searchable && <div className="table-tools">
      <label className="field"><span>Поиск группы</span>
        <input className="control" type="search" value={search} onChange={(event) => setSearch(event.target.value)} />
      </label>
      <label className="field"><span>Сортировка групп</span>
        <select className="control" value={sort} onChange={(event) => setSort(event.target.value as typeof sort)}>
          <option value="group">По группе</option><option value="registrations">По записям</option><option value="visits">По посещениям</option>
        </select>
      </label>
    </div>}
    {!shown.length ? <EmptyState title="Группы не найдены" />
      : <div className="table-wrap" role="region" aria-label="Таблица сравнения групп" tabIndex={0}>
        <table className={`table ${styles.groupTable}`}>
          <thead><tr><th scope="col">Группа</th><th className="numeric" scope="col">Студенты</th><th className="numeric" scope="col">Записи</th>
            <th className="numeric" scope="col">Посещения</th><th className="numeric" scope="col">Вовлечённость</th><th className="numeric" scope="col">Посещаемость</th></tr></thead>
          <tbody>{shown.map(({ group, metrics }) => <tr key={group.id}>
            <th scope="row">{(groupHref ? groupHref(group.id) : `/admin/groups/${group.id}${suffix}`) ? <Link to={groupHref ? groupHref(group.id)! : `/admin/groups/${group.id}${suffix}`}>{group.name}</Link> : group.name}
              <span className="muted small">{group.program}</span></th>
            <td className="numeric">{metrics.studentCount}</td><td className="numeric">{metrics.registrations}</td>
            <td className="numeric">{metrics.visits}</td><td className="numeric">{ratio(metrics.engagement)}</td><td className="numeric">{ratio(metrics.attendanceRate)}</td>
          </tr>)}</tbody>
        </table>
      </div>}
  </section>
}
