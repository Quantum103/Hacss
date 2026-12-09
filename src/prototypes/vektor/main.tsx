import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowDownRight, ArrowLeft, ArrowRight, ArrowUpRight, GalleryHorizontal, LayoutGrid, MapPin } from 'lucide-react'
import '@fontsource-variable/jetbrains-mono'
import { boardPath } from '../../app/paths'
import { api } from '../../lib/api'
import { categories, categoryKeys, type Category, type PublicEvent } from '../../domain/model'
import { formatDate, formatTime } from '../../domain/dates'
import { startMockApi } from '../../mocks/browser'
import { CinemaPreview } from './CinemaPreview'
import { mountGlass } from './glass'
import styles from './vektor.module.css'

const number = new Intl.NumberFormat('ru-RU', { minimumIntegerDigits: 2 })
const eventCount = new Intl.PluralRules('ru-RU')
const eventNouns = { one: 'событие', few: 'события', many: 'событий', zero: 'событий', two: 'события', other: 'событий' }
const positionStyles = [
  [-254, -40, 0.64], [-180, -25, 0.75], [-97, -9, 0.88],
  [0, 0, 1],
  [97, -9, 0.88], [180, -25, 0.75], [254, -40, 0.64],
]

function detailPath(event: PublicEvent) {
  return `/events/${encodeURIComponent(event.id)}`
}

function posterSource(event: PublicEvent) {
  return new URL(`../../assets/posters/${event.cover}-640.webp`, import.meta.url).href
}

function EventDate({ event }: { event: PublicEvent }) {
  return <time dateTime={event.startsAt}>{formatDate(event.startsAt)}, {formatTime(event.startsAt)}</time>
}

function focusPoster(stage: HTMLDivElement, index: number) {
  stage.querySelector<HTMLButtonElement>(`[data-index="${index}"] > .${styles.posterSelect}`)?.focus({ preventScroll: true })
}

function Gallery({ events }: { events: PublicEvent[] }) {
  const [index, setIndex] = useState(0)
  const stage = useRef<HTMLDivElement>(null)
  const glass = useRef<HTMLCanvasElement>(null)
  const gesture = useRef<{ id: number; x: number; y: number; dragging: boolean } | null>(null)
  const suppressClick = useRef(false)
  const selected = events[index]
  const cycle = (next: number) => (next + events.length) % events.length

  useEffect(() => {
    const surface = stage.current!
    const unmountGlass = mountGlass(surface, glass.current!)
    let distance = 0
    let lastStep = -Infinity
    let lastInput = -Infinity

    function onWheel(event: WheelEvent) {
      const horizontal = Math.abs(event.deltaX) > Math.abs(event.deltaY)
      const pageCanScroll = document.documentElement.scrollHeight > window.innerHeight + 1
      if (event.ctrlKey || events.length < 2 || (!horizontal && pageCanScroll)) return
      event.preventDefault()
      const now = performance.now()
      if (now - lastInput > 160) distance = 0
      lastInput = now
      distance += (horizontal ? event.deltaX : event.deltaY) * (event.deltaMode === 1 ? 16 : 1)
      if (Math.abs(distance) < 38 || now - lastStep < 190) return
      const step = Math.sign(distance)
      delete surface.dataset.instant
      if (surface.contains(document.activeElement)) {
        const selectedCard = surface.querySelector('[aria-current="true"]')?.parentElement
        const selectedIndex = Number(selectedCard?.dataset.index)
        if (Number.isInteger(selectedIndex)) {
          focusPoster(surface, (selectedIndex + step + events.length) % events.length)
        }
      }
      setIndex((current) => (current + step + events.length) % events.length)
      lastStep = now
      distance = 0
    }

    surface.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      surface.removeEventListener('wheel', onWheel)
      unmountGlass?.()
    }
  }, [events.length])

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0
    if (!step || events.length < 2) return
    event.preventDefault()
    const next = cycle(index + step)
    event.currentTarget.dataset.instant = 'true'
    setIndex(next)
    focusPoster(event.currentTarget, next)
  }

  function onPointerDown(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0 || events.length < 2) return
    delete event.currentTarget.dataset.instant
    suppressClick.current = false
    gesture.current = { id: event.pointerId, x: event.clientX, y: event.clientY, dragging: false }
  }

  function onPointerMove(event: PointerEvent<HTMLDivElement>) {
    const start = gesture.current
    if (!start || start.id !== event.pointerId) return
    const dx = event.clientX - start.x
    if (!start.dragging && Math.abs(dx) > Math.max(12, Math.abs(event.clientY - start.y))) {
      start.dragging = true
      event.currentTarget.setPointerCapture(event.pointerId)
      event.currentTarget.dataset.dragging = 'true'
    }
    if (start.dragging) {
      const shift = Math.max(-180, Math.min(180, dx * 0.72))
      event.currentTarget.querySelectorAll<HTMLElement>('[data-visible="true"]').forEach((poster) => {
        poster.style.setProperty('--drag', `${shift}px`)
      })
    }
  }

  function endPointer(event: PointerEvent<HTMLDivElement>) {
    if (event.type === 'lostpointercapture' && event.target !== event.currentTarget) return
    const start = gesture.current
    if (!start || start.id !== event.pointerId) return
    gesture.current = null
    if (!start.dragging) return
    suppressClick.current = true
    delete event.currentTarget.dataset.dragging
    event.currentTarget.querySelectorAll<HTMLElement>('[data-visible="true"]').forEach((poster) => {
      poster.style.removeProperty('--drag')
    })
    const dx = event.clientX - start.x
    if (event.type === 'pointerup' && Math.abs(dx) > 28) {
      setIndex(cycle(index + (dx > 0 ? -1 : 1)))
    }
  }

  function stepBy(step: number) {
    delete stage.current!.dataset.instant
    setIndex((current) => cycle(current + step))
  }

  return <section className={styles.frame} aria-label="Галерея событий">
    <div className={styles.stage} ref={stage} onKeyDown={onKeyDown} onPointerDown={onPointerDown} onPointerMove={onPointerMove}
      onPointerUp={endPointer} onPointerCancel={endPointer} onLostPointerCapture={endPointer}>
      {events.map((event, cardIndex) => {
        const distance = cardIndex - index
        const relative = Math.abs(distance) > events.length / 2 ? distance - Math.sign(distance) * events.length : distance
        const visible = Math.abs(relative) <= 3
        const [x, y, scale] = positionStyles[Math.max(0, Math.min(6, relative + 3))]
        const cardStyle = { '--x': `${x}%`, '--y': `${y}px`, '--scale': scale, zIndex: 5 - Math.abs(relative) } as CSSProperties
        const date = formatDate(event.startsAt, 'shortDate')
        const current = cardIndex === index
        return <div key={event.id} className={styles.poster} style={cardStyle}
          data-index={cardIndex} data-offset={Math.abs(relative)} data-visible={visible}
          aria-hidden={!visible || undefined}>
          <img src={posterSource(event)} alt="" draggable={false} width="640" height={event.cover === 'cinema' ? 640 : 800} />
          <span className={styles.posterDate} aria-hidden="true">{date}</span>
          <span className={styles.posterName} aria-hidden="true">{event.title}</span>
          <button type="button" className={styles.posterSelect} tabIndex={current ? 0 : -1}
            aria-current={current ? 'true' : undefined} aria-label={`${date}, ${event.title}`}
            onClick={(click) => {
              if (click.detail === 0 || !suppressClick.current) setIndex(cardIndex)
              suppressClick.current = false
            }} />
          {current && event.id === 'cinema' && event.cover === 'cinema' && <CinemaPreview />}
        </div>
      })}
      <canvas className={styles.glass} ref={glass} aria-hidden="true" />
    </div>

    <div className={styles.readout}>
      <div className={styles.event} aria-live="polite" aria-atomic="true" data-category={selected.category}>
        <div className={styles.eventMeta}>
          <span className={styles.category}><i />{categories[selected.category].label}</span>
          <EventDate event={selected} />
        </div>
        <h2>{selected.title}</h2>
        <p><MapPin size={16} aria-hidden="true" />{selected.location}</p>
      </div>
      <div className={styles.actions}>
        <a className={styles.primary} href={detailPath(selected)}>О событии <ArrowUpRight size={20} aria-hidden="true" /></a>
        <div className={styles.pager}>
          <button type="button" onClick={() => stepBy(-1)} disabled={events.length < 2} aria-label="Предыдущее событие"><ArrowLeft size={20} aria-hidden="true" /></button>
          <span className={styles.position} aria-label={`${index + 1} из ${events.length}`}>
            {number.format(index + 1)}<span aria-hidden="true"> / </span>{number.format(events.length)}
          </span>
          <button type="button" onClick={() => stepBy(1)} disabled={events.length < 2} aria-label="Следующее событие"><ArrowRight size={20} aria-hidden="true" /></button>
        </div>
      </div>
    </div>
  </section>
}

function EventGrid({ events }: { events: PublicEvent[] }) {
  return <ul className={styles.grid} aria-label="Ближайшие события">
    {events.map((event) => <li key={event.id}>
      <a href={detailPath(event)} className={styles.gridCard} data-category={event.category}>
        <img src={posterSource(event)} alt="" width="640" height={event.cover === 'cinema' ? 640 : 800} loading="lazy" />
        <div className={styles.gridBody}>
          <span className={styles.category}><i />{categories[event.category].label}</span>
          <h2>{event.title}</h2>
          <p><EventDate event={event} /><br />{event.location}</p>
          <ArrowUpRight size={19} aria-hidden="true" />
        </div>
      </a>
    </li>)}
  </ul>
}

function Prototype({ events }: { events: PublicEvent[] }) {
  const [category, setCategory] = useState<Category | 'all'>('all')
  const [view, setView] = useState<'gallery' | 'grid'>('gallery')
  const filtered = category === 'all' ? events : events.filter((event) => event.category === category)
  return <div className={styles.shell}>
    <a className={styles.skip} href="#main">К содержанию</a>
    <header className={styles.header}>
      <a className={styles.wordmark} href="/" aria-label="CampusFlow, основная афиша"><span className={styles.mark} aria-hidden="true">✳</span>CampusFlow</a>
      <nav className={styles.nav} aria-label="CampusFlow">
        <a className={styles.original} href={boardPath}>Каталог событий <ArrowUpRight size={15} aria-hidden="true" /></a>
        <a className={styles.login} href="/login">Войти <ArrowUpRight size={15} aria-hidden="true" /></a>
      </nav>
    </header>

    <main id="main" className={styles.main} tabIndex={-1}>
      <div className={styles.heading}>
        <div>
          <p className={styles.intro}>События колледжа</p>
          <h1>Афиша<span aria-hidden="true">.</span></h1>
        </div>
        <div className={styles.switch} role="group" aria-label="Вид афиши">
          <button type="button" aria-pressed={view === 'gallery'} onClick={() => setView('gallery')}><GalleryHorizontal size={17} aria-hidden="true" />Галерея</button>
          <button type="button" aria-pressed={view === 'grid'} onClick={() => setView('grid')}><LayoutGrid size={16} aria-hidden="true" />Сетка</button>
        </div>
      </div>
      <div className={styles.toolbar}>
        <div className={styles.filters} role="group" aria-label="Категории событий">
          <button type="button" aria-pressed={category === 'all'} onClick={() => setCategory('all')}>Все</button>
          {categoryKeys.map((key) => <button type="button" key={key} aria-pressed={category === key} data-category={key} onClick={() => setCategory(key)}>
            <i aria-hidden="true" />{categories[key].plural}
          </button>)}
        </div>
        <p className={styles.count} role="status">{filtered.length} {eventNouns[eventCount.select(filtered.length)]}</p>
      </div>
      {filtered.length === 0 ? <p className={styles.notice}>Ближайших событий в этой категории пока нет.</p>
        : view === 'gallery' ? <Gallery key={category} events={filtered} /> : <EventGrid events={filtered} />}
    </main>
    <footer className={styles.footer}>
      <span>Демо оформления</span>
      <a href="/"><ArrowDownRight size={16} aria-hidden="true" /> Основная версия CampusFlow</a>
    </footer>
  </div>
}

const root = createRoot(document.getElementById('root')!)
root.render(<main className={styles.notice} role="status">Загружаем афишу…</main>)

async function load() {
  await startMockApi()
  const filters = { scope: 'upcoming', sort: 'soon' } as const
  const first = await api.events(filters)
  const rest = await Promise.all(Array.from({ length: Math.max(0, Math.ceil(first.total / first.pageSize) - 1) }, (_, index) =>
    api.events({ ...filters, page: index + 2 })))
  root.render(<Prototype events={[first, ...rest].flatMap((page) => page.items)} />)
}

void load().catch(() => root.render(<main className={styles.notice} role="alert">
  <p>Не удалось загрузить афишу.</p>
  <a href={location.pathname}>Повторить загрузку</a>
</main>))
