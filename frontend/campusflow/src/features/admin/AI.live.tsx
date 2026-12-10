import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { privateKey, useSession } from '../../app/data'
import { Button, ErrorState, Field, Loading, Notice, PageHeading, usePageTitle } from '../../components/ui'
import { formatDate, formatTime, recentPeriod } from '../../domain/dates'
import { api, messageOf } from '../../lib/api'
import { generateRecommendations, type RecommendationsReport } from './admin-extras-api'
import styles from './admin.module.css'

const categoryOptions = [
  { value: 'educational', label: 'Учебные' },
  { value: 'sports', label: 'Спортивные' },
  { value: 'cultural', label: 'Культурные' },
  { value: 'career', label: 'Карьерные' },
]

function Report({ report }: { report: RecommendationsReport }) {
  return <section className={`stack ${styles.report}`} aria-labelledby="recommendation-summary">
    <header className={`card ${styles.reportSummary}`}>
      <span className="badge badge--blue">Автоматический анализ на основе статистики</span>
      <h2 id="recommendation-summary">{report.summary}</h2>
      <p className="muted small">
        Режим: {report.mode}. Версия правил: {report.model}. Сформировано {formatDate(report.generatedAt, 'fullDate')} в {formatTime(report.generatedAt)}.
        Анализ не использует языковую модель.
      </p>
    </header>
    <section className="stack-compact" aria-label="Выводы">
      <h2>Что показывают данные</h2>
      {report.findings.length > 0
        ? <ul className={styles.reportList}>{report.findings.map((item, index) => <li className="card stack-compact" key={item.title + index}>
          <h3>{item.title}</h3>
          <p>{item.description}</p>
          {item.evidence && item.evidence.length > 0 && <ul className={styles.evidence}>
            {item.evidence.map((entry, evidenceIndex) => <li key={entry.metric + evidenceIndex}>
              <strong>{Number.isInteger(entry.value) ? entry.value : entry.value.toFixed(1)}{entry.unit ? ' ' + entry.unit : ''}</strong>
              <span>{entry.metric}</span>
              {entry.numerator !== undefined && entry.denominator !== undefined && entry.denominator > 0
                && <span className="muted small">{entry.numerator} из {entry.denominator}</span>}
              {entry.group && <span className="muted small">Группа: {entry.group}</span>}
            </li>)}
          </ul>}
        </li>)}</ul>
        : <Notice>Для выбранного периода недостаточно данных для дополнительных выводов.</Notice>}
    </section>
    <section className="stack-compact" aria-label="Основания выводов">
      <h2>Основания и показатели</h2>
      {report.evidence.length > 0
        ? <ul className={styles.evidence}>{report.evidence.map((entry, index) => <li key={entry.metric + (entry.group ?? '') + index}>
          <strong>{Number.isInteger(entry.value) ? entry.value : entry.value.toFixed(1)}{entry.unit ? ' ' + entry.unit : ''}</strong>
          <span>{entry.metric}</span>
          {entry.numerator !== undefined && entry.denominator !== undefined && entry.denominator > 0
            && <span className="muted small">{entry.numerator} из {entry.denominator}</span>}
          {entry.group && <span className="muted small">Группа: {entry.group}</span>}
          <span className="muted small">{entry.period.from} — {entry.period.to}</span>
        </li>)}</ul>
        : <p className="muted small">Нет агрегированных показателей для отображения.</p>}
    </section>
    <section className="stack-compact" aria-label="Рекомендации">
      <h2>Возможные действия</h2>
      {report.recommendations.length > 0
        ? <ol className={styles.recommendations}>{report.recommendations.map((item, index) => <li key={item.action + index}>
          <h3>{item.action}</h3>
          <p className="muted">{item.reason}</p>
        </li>)}</ol>
        : <p className="muted small">На основании доступных показателей конкретные действия не сформированы.</p>}
    </section>
    <details className={styles.reportLimit}>
      <summary>Ограничения анализа</summary>
      {report.limitations.map((item) => <p className="muted small" key={item}>{item}</p>)}
    </details>
  </section>
}

export function AdminAILive() {
  usePageTitle('AI-рекомендации', true)
  const { data: user } = useSession()
  const groups = useQuery({
    queryKey: [...privateKey, user?.id, 'group-directory'],
    queryFn: ({ signal }) => api.adminGroups(signal),
  })
  const defaults = useState(() => recentPeriod())[0]
  const [from, setFrom] = useState(defaults.from)
  const [to, setTo] = useState(defaults.to)
  const [category, setCategory] = useState('')
  const [groupId, setGroupId] = useState('')
  const [busy, setBusy] = useState(false)
  const [report, setReport] = useState<RecommendationsReport>()
  const [error, setError] = useState('')
  const [cancelled, setCancelled] = useState(false)
  const controller = useRef<AbortController | null>(null)

  useEffect(() => () => controller.current?.abort(), [])

  async function runAnalysis(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy || controller.current) return
    if (!from || !to || from > to) {
      setError('Укажите корректный период: дата начала не должна быть позже даты окончания.')
      return
    }
    const request = new AbortController()
    controller.current = request
    setBusy(true)
    setReport(undefined)
    setError('')
    setCancelled(false)
    try {
      const result = await generateRecommendations({
        from,
        to,
        category: category || undefined,
        groupId: groupId || undefined,
      }, request.signal)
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

  function cancelAnalysis() {
    const active = controller.current
    if (!active) return
    active.abort()
    controller.current = null
    setBusy(false)
    setCancelled(true)
  }

  return <>
    <PageHeading
      title="AI-рекомендации"
      subtitle="Автоматические рекомендации на основе реальных агрегированных данных CampusFlow. Языковая модель не используется."
    />
    <div className="stack">
      <Notice>
        Механизм анализирует регистрации и отметки посещаемости по выбранному периоду. Выводы содержат фактические показатели и ограничения; они не устанавливают причины поведения студентов.
      </Notice>
      {groups.isPending && <Loading />}
      {groups.isError && <ErrorState error={groups.error} retry={() => void groups.refetch()} />}
      <form className="card stack-compact" onSubmit={(event) => void runAnalysis(event)} aria-label="Параметры анализа">
        <h2>Параметры анализа</h2>
        <div className="table-tools">
          <Field id="ai-from" label="Дата с">
            <input id="ai-from" className="control" type="date" required value={from} disabled={busy}
              onChange={(event) => setFrom(event.target.value)} />
          </Field>
          <Field id="ai-to" label="Дата по">
            <input id="ai-to" className="control" type="date" required value={to} disabled={busy}
              onChange={(event) => setTo(event.target.value)} />
          </Field>
          <Field id="ai-group" label="Группа">
            <select id="ai-group" className="control" value={groupId} disabled={busy || groups.isPending}
              onChange={(event) => setGroupId(event.target.value)}>
              <option value="">Весь колледж</option>
              {(groups.data ?? []).map((group) => <option key={group.id} value={group.id}>{group.name}</option>)}
            </select>
          </Field>
          <Field id="ai-category" label="Категория">
            <select id="ai-category" className="control" value={category} disabled={busy}
              onChange={(event) => setCategory(event.target.value)}>
              <option value="">Все категории</option>
              {categoryOptions.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </Field>
        </div>
        <div className="form-actions">
          <Button type="submit" disabled={busy || groups.isPending || groups.isError}>
            {busy ? 'Выполняется анализ…' : report || error ? 'Повторить анализ' : 'Запустить анализ'}
          </Button>
          {busy && <Button variant="secondary" type="button" onClick={cancelAnalysis}>Отменить запрос</Button>}
        </div>
      </form>
      {busy && <p className="muted small" role="status">Получаем агрегированные показатели и формируем объяснимые рекомендации…</p>}
      {cancelled && <Notice>Запрос отменён. Можно изменить параметры и запустить анализ снова.</Notice>}
      {error && <Notice tone="danger">{error}</Notice>}
      {report && <Report report={report} />}
    </div>
  </>
}
