import { useState } from 'react';
import { Link, NavLink, Outlet } from 'react-router';
import { GraduationCap, Menu, X } from 'lucide-react';
import { ThemeToggle } from '@/app/theme-toggle';
import { Button } from '@/shared/ui/button';
import { cn } from '@/shared/lib/utils';

const navigation = [
  { to: '/', label: 'Афиша', end: true },
  { to: '/student', label: 'Студент' },
  { to: '/organizer', label: 'Организатор' },
  { to: '/admin', label: 'Администратор' },
];

export function PublicLayout() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const closeMenu = () => setMobileMenuOpen(false);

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
            {navigation.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  cn(
                    'rounded-lg px-3 py-2 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground',
                    isActive ? 'bg-accent text-accent-foreground' : 'text-muted-foreground',
                  )
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          <div className="hidden items-center gap-2 lg:flex">
            <ThemeToggle />
            <Button asChild size="sm">
              <Link to="/login">Войти</Link>
            </Button>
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
            {navigation.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={closeMenu}
                className={({ isActive }) =>
                  cn(
                    'rounded-lg px-3 py-2.5 text-sm font-medium transition-colors hover:bg-accent',
                    isActive ? 'bg-accent text-accent-foreground' : 'text-muted-foreground',
                  )
                }
              >
                {item.label}
              </NavLink>
            ))}
            <Button asChild className="mt-2 w-full">
              <Link to="/login" onClick={closeMenu}>Войти</Link>
            </Button>
          </nav>
        )}
      </header>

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
