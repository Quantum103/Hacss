import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventCard } from '@/features/events/components/event-card';
import { EventSkeletonGrid } from '@/features/events/components/event-skeleton';
import { HomePage } from '@/features/events/pages/home-page';
import { getLocalDateRange } from '@/features/events/date-utils';
import { buildEventQuery, getPublicEvent, listPublicEvents } from '@/features/events/api';
import { isRegistrationTimeOpen } from '@/features/events/pages/event-detail-page';
import { EmptyState } from '@/shared/ui/empty-state';
import type { CampusEvent } from '@/shared/types/common';

const event: CampusEvent = {
  id: 'event-1',
  title: 'День открытых дверей',
  description: 'Знакомство с колледжем и образовательными программами.',
  category: 'educational',
  location: 'Главный корпус, актовый зал',
  startsAt: '2026-12-15T07:00:00Z',
  endsAt: '2026-12-15T10:00:00Z',
  capacity: 120,
  status: 'approved',
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-02T11:00:00Z',
};

function response(data: unknown, pagination?: unknown, status = 200): Response {
  return new Response(JSON.stringify(pagination ? { data, pagination } : { data }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('public event presentation', () => {
  it('renders an event card with title, category, location and detail link', () => {
    const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(EventCard, { event })));
    expect(html).toContain(event.title);
    expect(html).toContain('Учебные');
    expect(html).toContain(event.location);
    expect(html).toContain('href="/events/event-1"');
  });

  it('renders skeleton cards while the public list is loading', () => {
    const html = renderToStaticMarkup(createElement(EventSkeletonGrid));
    expect(html).toContain('animate-pulse');
    expect(html.match(/rounded-2xl/g)?.length).toBeGreaterThan(1);
  });

  it('renders the empty-afisha state without sample events', () => {
    const html = renderToStaticMarkup(createElement(EmptyState, {
      title: 'Пока нет подходящих мероприятий',
      description: 'Измените параметры поиска.',
    }));
    expect(html).toContain('Пока нет подходящих мероприятий');
    expect(html).toContain('Измените параметры поиска.');
  });

  it('renders the public afisha filters and headings', () => {
    const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(HomePage)));
    expect(html).toContain('Твоя студенческая жизнь');
    expect(html).toContain('Найти мероприятие');
    expect(html).toContain('Сегодня');
    expect(html).toContain('На этой неделе');
    expect(html).toContain('Все категории');
  });
});

describe('student event registration availability', () => {
  it('keeps time-based registration open before event start', () => {
    expect(isRegistrationTimeOpen('2026-12-15T07:00:00Z', Date.parse('2026-12-09T10:00:00Z'))).toBe(true);
  });

  it('closes time-based registration at and after event start', () => {
    const start = Date.parse('2026-12-15T07:00:00Z');
    expect(isRegistrationTimeOpen('2026-12-15T07:00:00Z', start)).toBe(false);
    expect(isRegistrationTimeOpen('2026-12-15T07:00:00Z', start + 1)).toBe(false);
  });

  it('treats invalid event start timestamps as unavailable', () => {
    expect(isRegistrationTimeOpen('not-a-date', Date.now())).toBe(false);
  });
});

describe('event search and filter query', () => {
  it('builds a query for title/description search', () => {
    const query = new URLSearchParams(buildEventQuery({ q: '  олимпиада  ', page: 1 }));
    expect(query.get('q')).toBe('олимпиада');
  });

  it('builds a category filter query', () => {
    const query = new URLSearchParams(buildEventQuery({ category: 'sports' }));
    expect(query.get('category')).toBe('sports');
  });

  it('combines search, category, period, sorting and pagination', () => {
    const query = new URLSearchParams(buildEventQuery({
      q: 'карьера',
      category: 'career',
      dateFrom: '2026-12-01T00:00:00.000Z',
      dateTo: '2026-12-07T23:59:59.999Z',
      page: 2,
      pageSize: 12,
      sort: 'createdAt',
      order: 'desc',
    }));
    expect(query.get('q')).toBe('карьера');
    expect(query.get('category')).toBe('career');
    expect(query.get('dateFrom')).toBe('2026-12-01T00:00:00.000Z');
    expect(query.get('dateTo')).toBe('2026-12-07T23:59:59.999Z');
    expect(query.get('page')).toBe('2');
    expect(query.get('pageSize')).toBe('12');
    expect(query.get('sort')).toBe('createdAt');
    expect(query.get('order')).toBe('desc');
  });

  it('uses the first page when no pagination is supplied', () => {
    const query = new URLSearchParams(buildEventQuery({}));
    expect(query.get('page')).toBe('1');
    expect(query.get('pageSize')).toBe('12');
  });

  it('calculates today using local midnight and local end of day', () => {
    const now = new Date(2026, 11, 9, 15, 30, 0);
    const range = getLocalDateRange('today', now);
    expect(range.dateFrom).toBe(new Date(2026, 11, 9, 0, 0, 0, 0).toISOString());
    expect(range.dateTo).toBe(new Date(2026, 11, 9, 23, 59, 59, 999).toISOString());
  });

  it('calculates the current week from Monday through Sunday in local time', () => {
    const range = getLocalDateRange('week', new Date(2026, 11, 9, 15, 30, 0));
    expect(range.dateFrom).toBe(new Date(2026, 11, 7, 0, 0, 0, 0).toISOString());
    expect(range.dateTo).toBe(new Date(2026, 11, 13, 23, 59, 59, 999).toISOString());
  });
});

describe('public event API', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('requests events with combined filters and reads pagination metadata', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response([event], {
      page: 2, pageSize: 12, totalItems: 13, totalPages: 2,
    }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await listPublicEvents({
      q: 'день',
      category: 'educational',
      dateFrom: '2026-12-01T00:00:00Z',
      dateTo: '2026-12-31T23:59:59Z',
      page: 2,
    });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.id).toBe('event-1');
    expect(result.pagination?.totalPages).toBe(2);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('q=%D0%B4%D0%B5%D0%BD%D1%8C');
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('category=educational');
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('page=2');
  });

  it('loads one event from the public detail endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(event));
    vi.stubGlobal('fetch', fetchMock);

    const result = await getPublicEvent('event-1');
    expect(result.title).toBe(event.title);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/events/event-1');
  });

  it('surfaces Backend 404 errors for unavailable public details', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: { code: 'not_found', message: 'Not found' },
    }), { status: 404, headers: { 'Content-Type': 'application/json' } })));

    await expect(getPublicEvent('missing')).rejects.toMatchObject({ status: 404, code: 'not_found' });
  });
});
