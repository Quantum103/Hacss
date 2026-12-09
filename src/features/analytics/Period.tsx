import { useState, type FormEvent, type ReactNode } from 'react'
import { useSearchParams } from 'react-router-dom'
import { recentPeriod, isDay } from '../../domain/dates'
import { categoryKeys, categories, type Period } from '../../domain/model'
import { periodInput, isCategory } from '../../domain/validation'
import { Button, Notice } from '../../components/ui'
import styles from './analytics.module.css'

export function usePeriod() {
  const [params, setParams] = useSearchParams()
  const defaults = recentPeriod()
  const from = params.get('from') ?? ''
  const to = params.get('to') ?? ''
  const category = params.get('category') ?? ''
  const period: Period = {
    from: isDay(from) ? from : defaults.from,
    to: isDay(to) ? to : defaults.to,
    category: isCategory(category) ? category : undefined,
  }
  function apply(next: Period) {
    const updated = new URLSearchParams(params)
    updated.set('from', next.from)
    updated.set('to', next.to)
    if (next.category) updated.set('category', next.category)
    else updated.delete('category')
    setParams(updated, { preventScrollReset: true })
  }
  const suffix = params.size ? `?${params}` : ''
  return { period, apply, suffix }
}

export function PeriodForm({
  period, onApply, children, label = 'Применить период', busy = false, includeCategory = true,
}: {
  period: Period
  onApply: (period: Period, fields: FormData) => void
  children?: ReactNode
  label?: string
  busy?: boolean
  includeCategory?: boolean
}) {
  const [error, setError] = useState('')
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    try {
      const next = periodInput(Object.fromEntries(data))
      setError('')
      onApply(next, data)
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Проверьте даты.')
    }
  }
  return <form className={styles.periodForm} onSubmit={submit} aria-label="Период аналитики">
    <label className="field"><span>Дата с</span><input type="date" name="from" className="control" required
      defaultValue={period.from} disabled={busy} /></label>
    <label className="field"><span>Дата по</span><input type="date" name="to" className="control" required
      defaultValue={period.to} disabled={busy} /></label>
    {includeCategory && <label className="field"><span>Категория</span>
      <select className="control" name="category" defaultValue={period.category ?? ''} disabled={busy}>
        <option value="">Все категории</option>
        {categoryKeys.map((category) => <option key={category} value={category}>{categories[category].plural}</option>)}
      </select>
    </label>}
    {children}
    <Button type="submit" disabled={busy}>{label}</Button>
    {error && <div className={styles.periodError}><Notice tone="danger">{error}</Notice></div>}
  </form>
}
