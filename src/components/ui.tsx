import { useEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { AlertCircle, CalendarDays, Check, MapPin } from 'lucide-react'
import { boardPath } from '../app/paths'
import { formatDate, formatTime, localDay } from '../domain/dates'
import { categories, type Category } from '../domain/model'
import { ApiError, messageOf } from '../lib/api'

type ButtonVariant = 'primary' | 'secondary' | 'quiet' | 'danger'

export function Button({
  variant = 'primary', className = '', type = 'button', ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return <button type={type} className={`button button--${variant} ${className}`} {...props} />
}

export function Notice({ children, tone = 'info' }: { children: ReactNode; tone?: 'info' | 'danger' | 'success' }) {
  const Icon = tone === 'danger' ? AlertCircle : tone === 'success' ? Check : undefined
  return <div className={`notice notice--${tone}`} role={tone === 'danger' ? 'alert' : 'status'}>
    {Icon && <Icon aria-hidden="true" size={18} />}
    <div>{children}</div>
  </div>
}

export function Loading({ label = 'Загрузка данных', kind = 'panel' }: { label?: string; kind?: 'hero' | 'panel' }) {
  return <div className={`loading loading--${kind}`} role="status" aria-label={label}>
    <div />
    <div />
    <div />
  </div>
}

export function EmptyState({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return <section className="empty">
    <h2>{title}</h2>
    {children && <div className="muted">{children}</div>}
    {action}
  </section>
}

export function ErrorState({ error, retry }: { error: unknown; retry?: () => void }) {
  const status = error instanceof ApiError ? error.status : 0
  const title = status === 403 ? 'Доступ ограничен' : status === 404 ? 'Страница не найдена' : 'Не удалось загрузить данные'
  return <section className="empty" role="alert">
    <h2>{title}</h2>
    <p className="muted">{messageOf(error)}</p>
    {status === 403 || status === 404
      ? <Link className="button button--secondary" to={boardPath}>К афише</Link>
      : retry && <Button variant="secondary" onClick={retry}>Повторить</Button>}
  </section>
}

export function CategoryBadge({ category }: { category: Category }) {
  return <span className={`badge badge--${categories[category].color}`}>{categories[category].label}</span>
}

export function EventMeta({ date, end, location, full = false }: { date: string; end?: string; location: string; full?: boolean }) {
  const endLabel = end && (localDay(end) === localDay(date) ? formatTime(end) : `${formatDate(end)}, ${formatTime(end)}`)
  return <div className="event-meta">
    <span><CalendarDays size={17} aria-hidden="true" />
      <span><time dateTime={date}>{formatDate(date, full ? 'fullDate' : 'date')}, {formatTime(date)}</time>
        {end && <>{localDay(end) === localDay(date) ? '–' : ' – '}<time dateTime={end}>{endLabel}</time></>}
      </span>
    </span>
    <span><MapPin size={17} aria-hidden="true" />{location}</span>
  </div>
}

export function PageHeading({ title, subtitle, action }: { title: string; subtitle?: string; action?: ReactNode }) {
  return <div className="page-heading">
    <div><h1>{title}</h1>{subtitle && <p className="muted">{subtitle}</p>}</div>
    {action}
  </div>
}

export function usePageTitle(title: string, privatePage = false) {
  useEffect(() => {
    document.title = `${title} — CampusFlow`
    const meta = document.querySelector<HTMLMetaElement>('meta[name="robots"]') ?? document.createElement('meta')
    meta.name = 'robots'
    meta.content = privatePage ? 'noindex, nofollow' : 'index, follow'
    if (!meta.isConnected) document.head.append(meta)
  }, [title, privatePage])
}

export function Field({
  id, label, error, hint, children,
}: { id: string; label: string; error?: string; hint?: string; children: ReactNode }) {
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    {children}
    {hint && <div className="field-hint" id={`${id}-hint`}>{hint}</div>}
    {error && <div className="field-error" id={`${id}-error`}>{error}</div>}
  </div>
}

export function fieldAria(id: string, error?: string, hint = false) {
  return {
    'aria-invalid': error ? true : undefined,
    'aria-describedby': [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined,
  }
}

export function focusInvalid(form: HTMLFormElement | null) {
  requestAnimationFrame(() => form?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus())
}

export function ConfirmDialog({
  title, children, onCancel, actions,
}: { title: string; children: ReactNode; onCancel: () => void; actions: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const dialog = ref.current
    const previous = document.activeElement
    dialog?.showModal()
    return () => {
      dialog?.close()
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true })
    }
  }, [])
  return <dialog className="dialog" ref={ref} aria-labelledby={id} onCancel={(event) => {
    event.preventDefault()
    onCancel()
  }}>
    <h2 id={id}>{title}</h2>
    <div className="dialog-body">{children}</div>
    <div className="form-actions">{actions}</div>
  </dialog>
}
