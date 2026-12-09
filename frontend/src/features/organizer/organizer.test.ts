import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useOptionalAuth } from '@/app/providers/auth-provider';
import { OrganizerPage } from '@/features/organizer/pages/organizer-page';
import {
  buildOrganizerEventQuery,
  createOrganizerEvent,
  getOrganizerEvent,
  listOrganizerEvents,
  submitOrganizerEvent,
  updateOrganizerEvent,
} from '@/features/organizer/api';
import type { CampusEvent, EventInput } from '@/shared/types/common';
import { EventForm } from '@/features/organizer/components/event-form';

vi.mock('@/app/providers/auth-provider', () => ({
  useOptionalAuth: vi.fn(),
}));

const mockedAuth = vi.mocked(useOptionalAuth);

const event: CampusEvent = {
  id: 'event-1',
  title: 'Career day',
  description: 'Meet employers.',
  category: 'career',
  location: 'Main building',
  startsAt: '2026-12-15T07:00:00Z',
  endsAt: '2026-12-15T10:00:00Z',
  capacity: null,
  status: 'draft',
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-01T10:00:00Z',
};

const payload: EventInput = {
  title: event.title,
  description: event.description,
  category: event.category,
  location: event.location,
  startsAt: event.startsAt,
  endsAt: event.endsAt,
  capacity: null,
};

function success(data: unknown, pagination?: unknown): Response {
  return new Response(JSON.stringify(pagination ? { data, pagination } : { data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('organizer API and workflow', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    mockedAuth.mockReset();
  });

  it('builds status and category filters without unsupported parameters', () => {
    const query = new URLSearchParams(buildOrganizerEventQuery({
      status: 'rejected',
      category: 'career',
      page: 2,
      sort: 'updatedAt',
      order: 'desc',
    }));
    expect(query.get('status')).toBe('rejected');
    expect(query.get('category')).toBe('career');
    expect(query.get('page')).toBe('2');
    expect(query.get('sort')).toBe('updatedAt');
    expect(query.get('order')).toBe('desc');
  });

  it('lists only the organizer endpoint and returns pagination', async () => {
    const fetchMock = vi.fn().mockResolvedValue(success([event], {
      page: 1, pageSize: 10, totalItems: 1, totalPages: 1,
    }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await listOrganizerEvents({ status: 'draft' });
    expect(result.items[0]?.id).toBe('event-1');
    expect(result.pagination?.totalItems).toBe(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/api/v1/organizer/events?');
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('status=draft');
  });

  it('loads a single organizer-owned event for editing', async () => {
    const fetchMock = vi.fn().mockResolvedValue(success(event));
    vi.stubGlobal('fetch', fetchMock);
    const result = await getOrganizerEvent('event-1');
    expect(result.title).toBe('Career day');
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/organizer/events/event-1');
  });

  it('creates a new event as a draft and sends the current CSRF token', async () => {
    const fetchMock = vi.fn().mockResolvedValue(success(event));
    vi.stubGlobal('fetch', fetchMock);
    await createOrganizerEvent(payload, 'csrf-current');

    const options = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(options.method).toBe('POST');
    expect(JSON.parse(String(options.body))).toEqual(payload);
    expect(new Headers(options.headers).get('X-CSRF-Token')).toBe('csrf-current');
  });

  it('edits an event using PATCH and CSRF', async () => {
    const fetchMock = vi.fn().mockResolvedValue(success({ ...event, title: 'Updated title' }));
    vi.stubGlobal('fetch', fetchMock);
    const updated = await updateOrganizerEvent('event-1', { ...payload, title: 'Updated title' }, 'csrf-current');

    const options = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(updated.title).toBe('Updated title');
    expect(options.method).toBe('PATCH');
    expect(new Headers(options.headers).get('X-CSRF-Token')).toBe('csrf-current');
  });

  it('submits the event through the separate submit action', async () => {
    const fetchMock = vi.fn().mockResolvedValue(success({ ...event, status: 'pending' }));
    vi.stubGlobal('fetch', fetchMock);
    const submitted = await submitOrganizerEvent('event-1', 'csrf-current');

    const options = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(submitted.status).toBe('pending');
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/organizer/events/event-1/submit');
    expect(options.method).toBe('POST');
    expect(options.body).toBeUndefined();
    expect(new Headers(options.headers).get('X-CSRF-Token')).toBe('csrf-current');
  });

  it('does not offer coordinator operations when no organization is assigned', () => {
    mockedAuth.mockReturnValue({
      user: {
        id: 'organizer-1',
        email: 'unassigned@example.test',
        fullName: 'Unassigned Coordinator',
        group: null,
        organizationId: null,
        role: 'organizer',
        createdAt: '2026-01-01T00:00:00Z',
      },
      role: 'organizer',
      csrfToken: null,
    } as ReturnType<typeof useOptionalAuth>);

    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const html = renderToStaticMarkup(createElement(OrganizerPage));

    expect(html).toContain('Организация не назначена');
    expect(html).toContain('До назначения недоступны управление мероприятиями');
    expect(html).not.toContain('Создать мероприятие');
    expect(html).not.toContain('Мероприятий пока нет');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('renders the event form with limits matching the backend contract', () => {
    const html = renderToStaticMarkup(createElement(EventForm, {
      event,
      onCancel: vi.fn(),
      onSave: vi.fn().mockResolvedValue(undefined),
    }));

    expect(html).toContain('Редактировать мероприятие');
    expect(html).toMatch(/maxlength="160"/i);
    expect(html).toMatch(/maxlength="255"/i);
    expect(html).toMatch(/maxlength="10000"/i);
    expect(html).toContain('Дата и время начала');
    expect(html).toContain('Вместимость');
  });

  it('propagates Backend error envelopes instead of hiding them', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: { code: 'invalid_event_transition', message: 'Transition is not allowed.' },
    }), { status: 409, headers: { 'Content-Type': 'application/json' } })));

    await expect(submitOrganizerEvent('event-1', 'csrf-current')).rejects.toMatchObject({
      status: 409,
      code: 'invalid_event_transition',
    });
  });
});
