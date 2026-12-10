import { useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight, Sparkles } from 'lucide-react';
import { Link, useSearchParams } from 'react-router';
import { ApiError } from '@/shared/api/errors';
import type { CampusEvent, EventCategory } from '@/shared/types/common';
import type { Pagination } from '@/shared/api/types';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';
import { ErrorState } from '@/shared/ui/error-state';
import { EventCard } from '@/features/events/components/event-card';
import { EventFilters } from '@/features/events/components/event-filters';
import type { EventFilterValues } from '@/features/events/components/event-filters';
import { EventSkeletonGrid } from '@/features/events/components/event-skeleton';
import { listPublicEvents, type PublicEventFilters } from '@/features/events/api';
import { getLocalDateRange, toRFC3339 } from '@/features/events/date-utils';

const PAGE_SIZE = 12;

function readInitialFilters(params: URLSearchParams): PublicEventFilters {
  const category = params.get('category') as EventCategory | null;
  const sort = params.get('sort');
  const order = params.get('order');
  return {
    q: params.get('q') ?? '',
    category: category ?? '',
    dateFrom: params.get('dateFrom') ?? '',
    dateTo: params.get('dateTo') ?? '',
    page: Math.max(1, Number(params.get('page') ?? 1) || 1),
    pageSize: PAGE_SIZE,
    sort: sort === 'createdAt' ? 'createdAt' : 'startsAt',
    order: order === 'desc' ? 'desc' : 'asc',
  };
}

function filtersToParams(filters: PublicEventFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.category) params.set('category', filters.category);
  if (filters.dateFrom) params.set('dateFrom', filters.dateFrom);
  if (filters.dateTo) params.set('dateTo', filters.dateTo);
  if ((filters.page ?? 1) > 1) params.set('page', String(filters.page));
  if (filters.sort && filters.sort !== 'startsAt') params.set('sort', filters.sort);
  if (filters.order && filters.order !== 'asc') params.set('order', filters.order);
  return params;
}

function localDateInputBound(value: string, endOfDay: boolean): string {
  const date = new Date(value + 'T00:00:00');
  if (endOfDay) date.setHours(23, 59, 59, 999);
  return toRFC3339(date);
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 404) return 'Мероприятия не найдены.';
    return error.message || 'Не удалось загрузить афишу.';
  }
  return 'Не удалось загрузить афишу. Проверьте подключение и повторите попытку.';
}

export function HomePage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const [filters, setFilters] = useState<PublicEventFilters>(() => readInitialFilters(searchParams));
  const [searchValue, setSearchValue] = useState(filters.q ?? '');
  const [customFrom, setCustomFrom] = useState('');
  const [customTo, setCustomTo] = useState('');
  const [events, setEvents] = useState<CampusEvent[]>([]);
  const [pagination, setPagination] = useState<Pagination | undefined>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [period, setPeriod] = useState<'all' | 'today' | 'week' | 'custom'>(
    filters.dateFrom && filters.dateTo ? 'custom' : 'all',
  );

  const filterValues = useMemo<EventFilterValues>(() => ({
    category: filters.category ?? '',
    sort: filters.sort ?? 'startsAt',
    order: filters.order ?? 'asc',
  }), [filters.category, filters.sort, filters.order]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const value = searchValue.trim();
      setFilters((current) => current.q === value ? current : { ...current, q: value, page: 1 });
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchValue]);

  useEffect(() => {
    setSearchParams(filtersToParams(filters), { replace: true });
  }, [filters, setSearchParams]);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setEvents([]);
    setPagination(undefined);

    void listPublicEvents(filters, controller.signal).then((result) => {
      if (controller.signal.aborted) return;
      setEvents(result.items);
      setPagination(result.pagination);
    }).catch((requestError: unknown) => {
      if (controller.signal.aborted) return;
      setError(errorMessage(requestError));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });

    return () => controller.abort();
  }, [filters, retry]);

  const updateFilters = (patch: Partial<PublicEventFilters>) => {
    setFilters((current) => ({ ...current, ...patch, page: patch.page ?? 1 }));
  };

  const setQuickPeriod = (value: 'all' | 'today' | 'week') => {
    setPeriod(value);
    if (value === 'all') {
      updateFilters({ dateFrom: '', dateTo: '' });
      return;
    }
    const range = getLocalDateRange(value);
    updateFilters(range);
  };

  const applyCustomPeriod = () => {
    if (!customFrom || !customTo || customFrom > customTo) return;
    setPeriod('custom');
    updateFilters({
      dateFrom: localDateInputBound(customFrom, false),
      dateTo: localDateInputBound(customTo, true),
    });
  };

  const resetFilters = () => {
    setSearchValue('');
    setPeriod('all');
    setCustomFrom('');
    setCustomTo('');
    updateFilters({
      q: '',
      category: '',
      dateFrom: '',
      dateTo: '',
      sort: 'startsAt',
      order: 'asc',
    });
  };

  const changeFilterValues = (value: EventFilterValues) => updateFilters(value);
  const currentPage = filters.page ?? 1;
  const totalPages = pagination?.totalPages ?? 1;

  return (
    <>
      <section className="relative isolate overflow-hidden border-b border-border/60">
        <div className="pointer-events-none absolute inset-0 -z-10 bg-hero-glow" />
        <div className="container py-12 sm:py-16">
          <div className="mx-auto max-w-5xl">
            <Badge variant="secondary" className="mb-4 gap-1.5 px-3 py-1.5">
              <Sparkles className="size-3.5" aria-hidden="true" /> CAMPUS · Афиша колледжа
            </Badge>
            <div className="flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
              <div className="max-w-3xl">
                <h1 className="text-3xl font-semibold leading-tight tracking-tight sm:text-4xl lg:text-5xl">
                  Твоя студенческая жизнь <span className="text-primary">начинается с событий</span>
                </h1>
                <p className="mt-4 max-w-2xl text-base leading-7 text-muted-foreground">
                  Лекции, соревнования, встречи и новые возможности. Выбирай то, что интересно именно тебе.
                </p>
                <div className="mt-6 flex flex-wrap gap-2">
                  <Button asChild size="sm"><Link to="/register">Присоединиться</Link></Button>
                  <Button asChild size="sm" variant="outline"><Link to="/login">Войти</Link></Button>
                </div>
              </div>
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <CalendarDays className="size-4 text-primary" aria-hidden="true" />
                <span>Актуальная афиша колледжа</span>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="container py-8 sm:py-10">
        <div className="mx-auto max-w-5xl">
          <div className="mb-4 flex flex-wrap items-center gap-2">
            <Button size="sm" variant={period === 'all' ? 'default' : 'outline'} onClick={() => setQuickPeriod('all')}>Все даты</Button>
            <Button size="sm" variant={period === 'today' ? 'default' : 'outline'} onClick={() => setQuickPeriod('today')}>Сегодня</Button>
            <Button size="sm" variant={period === 'week' ? 'default' : 'outline'} onClick={() => setQuickPeriod('week')}>На этой неделе</Button>
            <span className="ml-1 text-xs text-muted-foreground">или выберите период:</span>
            <div className="flex flex-wrap items-center gap-2">
              <label className="sr-only" htmlFor="events-date-from">Дата с</label>
              <input id="events-date-from" type="date" value={customFrom} onChange={(event) => setCustomFrom(event.target.value)} className="h-9 rounded-lg border border-input bg-background px-2.5 text-xs" />
              <span className="text-xs text-muted-foreground">—</span>
              <label className="sr-only" htmlFor="events-date-to">Дата по</label>
              <input id="events-date-to" type="date" min={customFrom || undefined} value={customTo} onChange={(event) => setCustomTo(event.target.value)} className="h-9 rounded-lg border border-input bg-background px-2.5 text-xs" />
              <Button size="sm" variant="outline" onClick={applyCustomPeriod} disabled={!customFrom || !customTo || customFrom > customTo}>Применить</Button>
            </div>
          </div>

          <EventFilters
            search={searchValue}
            values={filterValues}
            onSearchChange={setSearchValue}
            onChange={changeFilterValues}
            onReset={resetFilters}
          />

          <div className="mb-5 mt-8 flex items-center justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold tracking-tight sm:text-2xl">Ближайшие мероприятия</h2>
              {pagination && !loading && (
                <p className="mt-1 text-sm text-muted-foreground">Найдено: {pagination.totalItems}</p>
              )}
            </div>
            {pagination && pagination.totalPages > 1 && (
              <span className="text-xs text-muted-foreground">Страница {currentPage} из {totalPages}</span>
            )}
          </div>

          {loading ? (
            <EventSkeletonGrid />
          ) : error ? (
            <ErrorState title="Не удалось загрузить афишу" description={error} onRetry={() => setRetry((value) => value + 1)} />
          ) : events.length === 0 ? (
            <EmptyState
              title="Пока нет подходящих мероприятий"
              description="Попробуйте изменить поисковый запрос, категорию или выбранный период."
            />
          ) : (
            <>
              <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
                {events.map((event) => <EventCard key={event.id} event={event} />)}
              </div>
              {totalPages > 1 && (
                <div className="mt-8 flex items-center justify-center gap-3">
                  <Button size="sm" variant="outline" disabled={currentPage <= 1 || loading} onClick={() => updateFilters({ page: currentPage - 1 })}>
                    <ChevronLeft className="mr-1 size-4" aria-hidden="true" /> Назад
                  </Button>
                  <span className="min-w-24 text-center text-sm text-muted-foreground">{currentPage} / {totalPages}</span>
                  <Button size="sm" variant="outline" disabled={currentPage >= totalPages || loading} onClick={() => updateFilters({ page: currentPage + 1 })}>
                    Далее <ChevronRight className="ml-1 size-4" aria-hidden="true" />
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </section>
      <section className="container pb-14">
        <div className="mx-auto max-w-5xl rounded-2xl border border-border/70 bg-card p-6 sm:p-8">
          <h2 className="text-xl font-semibold tracking-tight">Больше, чем просто расписание</h2>
          <div className="mt-5 grid gap-4 sm:grid-cols-3">
            <div><p className="font-medium">Важные даты</p><p className="mt-1 text-sm text-muted-foreground">Не пропускай события колледжа.</p></div>
            <div><p className="font-medium">Новые впечатления</p><p className="mt-1 text-sm text-muted-foreground">Открывай учебные, спортивные и культурные активности.</p></div>
            <div><p className="font-medium">Твоя активность</p><p className="mt-1 text-sm text-muted-foreground">Находи события, которые хочется посетить.</p></div>
          </div>
        </div>
      </section>
    </>
  );
}
