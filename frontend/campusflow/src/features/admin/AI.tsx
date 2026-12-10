import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { useSession, privateKey } from '../../app/data'
import { Button, ErrorState, Field, Loading, Notice, PageHeading, usePageTitle } from '../../components/ui'
import { formatDate, formatTime, recentPeriod } from '../../domain/dates'
import type { AiReport, Period } from '../../domain/model'
import { api, messageOf } from '../../lib/api'
import { PeriodForm } from '../analytics/Period'
import styles from './admin.module.css'

function periodText(period: Period) {
  return `${formatDate(`${period.from}T12:00:00Z`)} – ${formatDate(`${period.to}T12:00:00Z`, 'fullDate')}`
}

function Report({ report }: { report: AiReport }) {
  return <section className={`stack ${styles.report}`} aria-labelledby="report-title">
    <header className={`card ${styles.reportSummary}`}>
      <span className="badge badge--blue">Демонстрационные рекомендации</span>
      <h2 id="report-title">{report.summary}</h2>
      <p className="muted small">Источник — общие агрегаты CampusFlow. {report.model}, {formatDate(report.generatedAt, 'fullDate')} в {formatTime(report.generatedAt)}.</p>
    </header>
    {report.findings.length > 0 && <section className="stack-compact" aria-label="Выводы">
      <h2>Что видно в данных</h2>
      <ul className={styles.reportList}>{report.findings.map((item) => <li className="card stack-compact" key={item.text}>
        <h3>{item.text}</h3>
        <ul className={styles.evidence}>{item.evidence.map((entry) => <li key={entry.metric}>
          <strong>{entry.value}{entry.unit}</strong><span>{entry.metric}</span>
          <span className="muted small">{entry.group}, {periodText(entry.period)}</span>
        </li>)}</ul>
      </li>)}</ul>
    </section>}
    {report.recommendations.length > 0 && <section className="stack-compact" aria-label="Рекомендации">
      <h2>Что можно сделать</h2>
      <ol className={styles.recommendations}>{report.recommendations.map((item) => <li key={item.action}>
        <h3>{item.action}</h3><p className="muted">{item.reason}</p>
      </li>)}</ol>
    </section>}
    <details className={styles.reportLimit}>
      <summary>Ограничения анализа</summary>
      {report.limitations.map((item) => <p className="muted small" key={item}>{item}</p>)}
    </details>
  </section>
}

export function AdminAI() {
  usePageTitle('Рекомендации', true)
  const { data: user } = useSession()
  const groups = useQuery({ queryKey: [...privateKey, user?.id, 'group-directory'], queryFn: ({ signal }) => api.adminGroups(signal) })
  const [period] = useState(() => recentPeriod())
  const [busy, setBusy] = useState(false)
  const [report, setReport] = useState<AiReport>()
  const [error, setError] = useState('')
  const [cancelled, setCancelled] = useState(false)
  const controller = useRef<AbortController | null>(null)

  useEffect(() => () => controller.current?.abort(), [])

  async function generate(next: Period, fields: FormData) {
    if (controller.current) return
    const request = new AbortController()
    const groupId = String(fields.get('groupId') ?? '') || undefined
    controller.current = request
    setError('')
    setCancelled(false)
    setReport(undefined)
    setBusy(true)
    try {
      const result = await api.ai({ ...next, groupId }, request.signal)
      if (!request.signal.aborted) setReport(result)
    } catch (issue) {
      if (!request.signal.aborted) setError(messageOf(issue))
    } finally {
      if (controller.current === request) {
        controller.current = null
        setBusy(false)
      }
    }
  }

  function cancel() {
    controller.current?.abort()
    controller.current = null
    setBusy(false)
    setCancelled(true)
  }

  return <>
    <PageHeading title="Рекомендации" subtitle="Демонстрационный анализ записей и посещений за выбранный период." />
    <div className="stack">
      {groups.isPending ? <Loading /> : groups.isError ? <ErrorState error={groups.error} retry={() => void groups.refetch()} />
        : <PeriodForm period={period} includeCategory={false} onApply={(next, fields) => void generate(next, fields)}
          busy={busy} label={busy ? 'Выполняем анализ…' : error ? 'Повторить анализ' : 'Запустить анализ'}>
          <Field id="ai-group" label="Группа"><select id="ai-group" className="control" name="groupId" disabled={busy}>
            <option value="">Весь колледж</option>{groups.data.map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
          </select></Field>
        </PeriodForm>}
      {busy && <div className="form-actions"><span role="status">Собираем показатели…</span>
        <Button variant="secondary" onClick={cancel}>Отменить анализ</Button></div>}
      {cancelled && <Notice>Анализ отменён. Можно запустить его снова.</Notice>}
      {error && <Notice tone="danger">{error}</Notice>}
      {report && <Report report={report} />}
    </div>
  </>
}
