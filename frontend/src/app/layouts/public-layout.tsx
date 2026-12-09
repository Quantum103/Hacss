import { useMemo, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router';
import { GraduationCap, Menu, X } from 'lucide-react';
import { ThemeToggle } from '@/app/theme-toggle';
import { useAuth } from '@/app/providers/auth-provider';
import { authErrorMessage } from '@/features/auth/auth-session';
import { Button } from '@/shared/ui/button';
import { cn } from '@/shared/lib/utils';

export function PublicLayout() {
  const { user, isLoading, authError, logout, refreshUser } = useAuth();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const navigate = useNavigate();

  const navigation = useMemo(() => {
    const items: Array<{ to: string; label: string; end: boolean }> = [
      { to: '/', label: 'Афиша', end: true },
    ];
    if (user?.role === 'student') items.push({ to: '/student', label: 'Личный кабинет', end: false });
    if (user?.role === 'organizer') items.push({ to: '/organizer', label: 'Панель организатора', end: false });
    if (user?.role === 'admin') items.push({ to: '/admin', label: 'Панель администратора', end: false });
    return items;
  }, [user]);

  const closeMenu = () => setMobileMenuOpen(false);

  const handleLogout = async () => {
    if (isLoggingOut) return;
    setIsLoggingOut(true);
    setLogoutError(null);
    try {
      await logout();
      closeMenu();
      navigate('/', { replace: true });
    } catch (error) {
      setLogoutError(authErrorMessage(error));
    } finally {
      setIsLoggingOut(false);
    }
  };

  const renderNavigation = (mobile = false) => navigation.map((item) => (
    <NavLink
      key={item.to}
      to={item.to}
      end={item.end}
      onClick={mobile ? closeMenu : undefined}
      className={({ isActive }) => cn(
        mobile
          ? 'rounded-lg px-3 py-2.5 text-sm font-medium transition-colors hover:bg-accent'
          : 'rounded-lg px-3 py-2 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground',
        isActive ? 'bg-accent text-accent-foreground' : 'text-muted-foreground',
      )}
    >
      {item.label}
    </NavLink>
  ));

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="sticky top-0 z-40 border-b border-border/70 bg-background/85 backdrop-blur-xl">
        <div className="container flex h-16 items-center justify-between gap-5">
          <Link to="/" className="group flex shrink-0 items-center gap-2.5" onClick={closeMenu}>
            <span className="grid size-9 place-items-center rounded-xl bg-primary text-primary-foreground shadow-soft transition-transform group-hover:-rotate-3">
              <GraduationCap className="size-5" aria-hidden="true" />
            </span>
            <span className="text-[1.05rem] font-bold tracking-tight">CAMPUS</span>
          </Link>

          <nav aria-label="Главная навигация" className="hidden items-center gap-1 lg:flex">
            {renderNavigation()}
          </nav>

          <div className="hidden items-center gap-2 lg:flex">
            <ThemeToggle />
            {isLoading ? (
              <span className="px-2 text-xs text-muted-foreground" role="status">Проверка сессии…</span>
            ) : user ? (
              <>
                <span className="flex max-w-48 min-w-0 flex-col px-2">
                  <span className="truncate text-sm font-medium" title={user.fullName}>{user.fullName}</span>
                  {user.role === 'student' && user.group && (
                    <span className="truncate text-xs text-muted-foreground">{user.group}</span>
                  )}
                </span>
                <Button size="sm" variant="outline" onClick={() => void handleLogout()} disabled={isLoggingOut}>
                  {isLoggingOut ? 'Выходим…' : 'Выйти'}
                </Button>
              </>
            ) : authError ? (
              <Button size="sm" variant="outline" onClick={() => void refreshUser()}>
                Повторить проверку
              </Button>
            ) : (
              <>
                <Button asChild size="sm" variant="ghost">
                  <Link to="/login">Войти</Link>
                </Button>
                <Button asChild size="sm">
                  <Link to="/register">Регистрация</Link>
                </Button>
              </>
            )}
          </div>

          <div className="flex items-center gap-2 lg:hidden">
            <ThemeToggle />
            <Button
              variant="outline"
              size="icon"
              aria-label={mobileMenuOpen ? 'Закрыть меню' : 'Открыть меню'}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-navigation"
              onClick={() => setMobileMenuOpen((open) => !open)}
            >
              {mobileMenuOpen ? <X className="size-4" /> : <Menu className="size-4" />}
            </Button>
          </div>
        </div>

        {mobileMenuOpen && (
          <nav
            id="mobile-navigation"
            aria-label="Мобильная навигация"
            className="container grid gap-1 border-t border-border/70 py-3 lg:hidden"
          >
            {user && (
              <div className="mb-1 border-b border-border/70 px-3 pb-3">
                <p className="text-xs text-muted-foreground">Вы вошли как</p>
                <p className="mt-0.5 truncate text-sm font-semibold">{user.fullName}</p>
                {user.role === 'student' && user.group && (
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">Группа {user.group}</p>
                )}
              </div>
            )}
            {renderNavigation(true)}
            {!isLoading && !user && !authError && (
              <>
                <Button asChild className="mt-2 w-full" variant="outline">
                  <Link to="/login" onClick={closeMenu}>Войти</Link>
                </Button>
                <Button asChild className="w-full">
                  <Link to="/register" onClick={closeMenu}>Регистрация</Link>
                </Button>
              </>
            )}
            {!isLoading && !user && authError && (
              <Button className="mt-2 w-full" variant="outline" onClick={() => void refreshUser()}>
                Повторить проверку сессии
              </Button>
            )}
            {user && (
              <Button className="mt-2 w-full" variant="outline" onClick={() => void handleLogout()} disabled={isLoggingOut}>
                {isLoggingOut ? 'Выходим…' : 'Выйти'}
              </Button>
            )}
          </nav>
        )}
      </header>

      {(authError || logoutError) && (
        <div className="container pt-3">
          <div className="flex flex-col gap-2 rounded-xl border border-destructive/20 bg-destructive/5 px-3.5 py-3 text-sm text-destructive sm:flex-row sm:items-center sm:justify-between" role="alert">
            <span>{logoutError ?? authError}</span>
            {authError && !logoutError && (
              <Button size="sm" variant="outline" className="shrink-0" onClick={() => void refreshUser()}>
                Повторить проверку
              </Button>
            )}
            {logoutError && (
              <Button size="sm" variant="outline" className="shrink-0" onClick={() => setLogoutError(null)}>
                Закрыть
              </Button>
            )}
          </div>
        </div>
      )}

      <main className="flex-1">
        <Outlet />
      </main>

      <footer className="border-t border-border/70">
        <div className="container flex flex-col gap-2 py-6 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <span>© {new Date().getFullYear()} CAMPUS</span>
          <span>Афиша событий твоего колледжа</span>
        </div>
      </footer>
    </div>
  );
}
