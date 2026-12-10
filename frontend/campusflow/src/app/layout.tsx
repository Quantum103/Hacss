import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, NavLink, Outlet, ScrollRestoration, useLocation, useNavigate } from 'react-router-dom'
import { Search, UserRound } from 'lucide-react'
import { roleLabels, type Role } from '../domain/model'
import { api } from '../lib/api'
import { mockMode, vkBotUrl } from '../lib/config'
import { BrandArtwork } from '../components/BrandArtwork'
import { PixelTiles } from '../components/PixelTiles'
import { PixelScroll } from '../components/PixelScroll'
import { Button, ErrorState, Loading, Notice, PageHeading, usePageTitle } from '../components/ui'
import { accountPath, establishSession, useSession } from './data'
import { boardPath, boardSearchHash, boardSearchPath } from './paths'

export function Brand() {
  return <Link to="/" className="brand" aria-label="CampusFlow, афиша колледжа">
    <BrandArtwork />
  </Link>
}

function SiteHeader() {
  const session = useSession()
  const account = session.data && accountPath[session.data.role]

  return <header className="topbar">
    <div className="container topbar-inner">
      <Brand />
      <nav className={account ? 'main-nav' : 'main-nav main-nav--guest'} aria-label="Основная навигация">
        <NavLink to={boardPath} end>Афиша</NavLink>
        {account && <NavLink to={account}>{session.data?.role === 'student' ? 'Мои события' : 'Кабинет'}</NavLink>}
      </nav>
      <div className="header-actions">
        <Link className="icon-button" to={boardSearchPath} aria-label="Поиск по афише"><Search size={20} aria-hidden="true" /></Link>
        {account
          ? <Link className="button button--secondary header-login" to={account}>
            <UserRound size={17} aria-hidden="true" /><span>{roleLabels[session.data!.role]}</span>
          </Link>
          : <Link className="button button--secondary header-login" to="/login">
            <UserRound size={17} aria-hidden="true" /><span>Войти</span>
          </Link>}
      </div>
    </div>
  </header>
}

export function Layout() {
  const { pathname, search, hash, key } = useLocation()
  const previous = useRef(pathname)
  const isHome = pathname === '/'
  const params = new URLSearchParams(search)
  const transitionKey = JSON.stringify([pathname, params.get('view'), params.get('scope')])

  useEffect(() => {
    if (previous.current !== pathname) {
      document.getElementById('main')?.focus({ preventScroll: true })
      previous.current = pathname
    }
    if (pathname === boardPath && hash === boardSearchHash) {
      const handle = requestAnimationFrame(() => document.getElementById('events-search')?.focus())
      return () => cancelAnimationFrame(handle)
    }
  }, [pathname, hash, key])

  return <>
    <PixelScroll />
    <a className="skip-link" href="#main" onClick={(event) => {
      event.preventDefault()
      document.getElementById('main')?.focus()
    }}>К содержанию</a>
    {!isHome && <SiteHeader />}
    {isHome ? <Outlet /> : <main id="main" className="pixel-page" tabIndex={-1}>
      <PixelTiles key={transitionKey} mode="route" />
      <Outlet />
    </main>}
    {!isHome && <footer className="site-footer">
      <div className="container footer-inner">
        <Brand />
        {mockMode && <p>Демонстрационная версия</p>}
      </div>
    </footer>}
    <ScrollRestoration />
  </>
}

export function RequireRole({ role }: { role: Role }) {
  const session = useSession()
  if (session.isPending) return <div className="container page-space"><Loading /></div>
  if (session.isError) return <div className="container page-space"><ErrorState error={session.error} retry={() => void session.refetch()} /></div>
  if (!session.data) return <Navigate to="/login" replace />
  if (session.data.role !== role) return <Forbidden />
  return <Outlet />
}

const navigation: Record<Role, { to: string; label: string; end?: boolean }[]> = {
  student: [
    { to: '/student', label: 'Обзор', end: true },
    { to: '/student/registrations', label: 'Мои события' },
    { to: '/student/profile', label: 'Профиль' },
  ],
  curator: [{ to: '/curator', label: 'Моя группа' }],
  organizer: [{ to: '/organizer/events', label: 'Мои мероприятия' },
    ...(!mockMode ? [{ to: '/organizer/qwen', label: 'Qwen' }] : [])],
  admin: [
    { to: '/admin', label: 'Обзор', end: true },
    { to: '/admin/groups', label: 'Группы' },
    { to: '/admin/events', label: 'События' },
    { to: '/admin/moderation', label: 'Модерация' },
    ...(!mockMode ? [{ to: '/admin/management', label: 'Управление' }] : []),
    { to: '/admin/ai', label: 'Рекомендации' },
    ...(!mockMode ? [{ to: '/admin/qwen', label: 'Qwen' }] : []),
  ],
}

export function Workspace({ role }: { role: Role }) {
  const navigate = useNavigate()
  const session = useSession()
  const [leaving, setLeaving] = useState(false)
  const [error, setError] = useState(false)

  async function logout() {
    setLeaving(true)
    setError(false)
    try {
      await api.logout()
      await navigate('/', { replace: true })
      await establishSession(null)
    } catch {
      setError(true)
    } finally {
      setLeaving(false)
    }
  }

  return <div className="container workspace">
    <aside className="workspace-sidebar">
      <div className="workspace-identity">
        <PixelTiles mode="workspace" />
        <span className="role-tag">{roleLabels[role]}</span>
        <strong>{session.data?.fullName}</strong>
      </div>
      <nav className="workspace-nav" aria-label="Разделы кабинета">
        {navigation[role].map((item) => <NavLink key={item.to} to={item.to} end={item.end}>{item.label}</NavLink>)}
      </nav>
      <div className="workspace-exit">
        {vkBotUrl
          ? <a className="button button--secondary" href={vkBotUrl}>Бот в ВК</a>
          : <Button variant="secondary" disabled>Бот в ВК</Button>}
        {mockMode && <Link to="/login">Сменить демо-роль</Link>}
        <Button className="logout" variant="quiet" onClick={() => void logout()} disabled={leaving}>
          {leaving ? 'Выходим…' : 'Выйти'}
        </Button>
      </div>
      {error && <Notice tone="danger">Выход не выполнен. Повторите попытку.</Notice>}
    </aside>
    <section className="workspace-content"><Outlet /></section>
  </div>
}

export function Forbidden() {
  usePageTitle('Доступ ограничен', true)
  return <div className="container page-space">
    <PageHeading title="Доступ ограничен" subtitle="У вашей демо-роли нет доступа к этой странице." />
    <Link className="button button--primary" to={boardPath}>К афише</Link>
  </div>
}

export function NotFound() {
  usePageTitle('Страница не найдена', true)
  return <div className="container page-space">
    <PageHeading title="Страница не найдена" subtitle="Проверьте адрес или вернитесь к афише." />
    <Link className="button button--primary" to={boardPath}>К афише</Link>
  </div>
}

export function RouteFailure() {
  usePageTitle('Ошибка', true)
  return <main className="container page-space">
    <PageHeading title="Страница не загрузилась" subtitle="Обновите страницу или вернитесь к афише." />
    <div className="form-actions">
      <Button onClick={() => window.location.reload()}>Обновить</Button>
      <a className="button button--secondary" href={boardPath}>К афише</a>
    </div>
  </main>
}
