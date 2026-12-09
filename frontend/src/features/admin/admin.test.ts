import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  approveAdminEvent,
  buildAdminEventQuery,
  getAdminEvent,
  getModerationLogs,
  listAdminEvents,
  rejectAdminEvent,
} from '@/features/admin/api';
import { resolveProtectedRoute } from '@/app/route-access';
import type { CampusEvent, ModerationLog } from '@/shared/types/common';

const event: CampusEvent = {
  id: 'event-1',
  title: 'Science fair',
  description: 'Student projects.',
  category: 'educational',
  location: 'Aula',
  startsAt: '2026-12-15T07:00:00Z',
  endsAt: '2026-12-15T10:00:00Z',
  capacity: 80,
  status: 'pending',
  createdAt: '2026-12-01T10:00:00Z',
  updatedAt: '2026-12-01T10:00:00Z',
};

const log: ModerationLog = {
  id: 'log-1',
  actorUserId: 'admin-1',
  actorRole: 'admin',
  fromStatus: 'pending',
  toStatus: 'approved',
  comment: 'Approved.',
  createdAt: '2026-12-02T11:00:00Z',
};

function success(data: unknown, pagination?: unknown): Response {
  return new Response(JSON.stringify(pagination ? { data, pagination } : { data }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('admin moderation API', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('builds status and category filters for the admin queue', () => {
    const query = new URLSearchParams(buildAdminEventQuery({ status: 'pending', category: 'educational', page: 3 }));
    expect(query.get('status')).toBe('pending');
    expect(query.get('category')).toBe('educational');
    expect(query.get('page')).toBe('3');
  });

  it('loads the admin event list and pagination', async () => {
    const fetchMock = vi.fn().mockResolvedValue(success([event], {
      page: 1, pageSize: 10, totalItems: 1, totalPages: 1,
    }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await listAdminEvents({ status: 'pending' });
    expect(result.items).toHaveLength(1);
    expect(result.pagination?.totalItems).toBe(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/api/v1/admin/events?');
  });

  it('loads the selected event details', async () => {
    const fetchMock = vi.fn().mockResolvedValue(success(event));
    vi.stubGlobal('fetch', fetchMock);
    expect((await getAdminEvent('event-1')).title).toBe('Science fair');
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/admin/events/event-1');
  });

  it('approves an event with CSRF protection', async () => {
    const fetchMock = vi.fn().mockResolvedValue(success({ ...event, status: 'approved' }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await approveAdminEvent('event-1', 'csrf-current');

    const options = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(result.status).toBe('approved');
    expect(options.method).toBe('POST');
    expect(new Headers(options.headers).get('X-CSRF-Token')).toBe('csrf-current');
    expect(options.body).toBeUndefined();
  });

  it('rejects with a required, trimmed reason and CSRF protection', async () => {
    const fetchMock = vi.fn().mockResolvedValue(success({ ...event, status: 'rejected' }));
    vi.stubGlobal('fetch', fetchMock);
    const result = await rejectAdminEvent('event-1', '  Missing venue  ', 'csrf-current');

    const options = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(result.status).toBe('rejected');
    expect(JSON.parse(String(options.body))).toEqual({ reason: 'Missing venue' });
    expect(new Headers(options.headers).get('X-CSRF-Token')).toBe('csrf-current');
  });

  it('refuses to send rejection without a reason', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(rejectAdminEvent('event-1', '   ', 'csrf-current')).rejects.toThrow('Укажите причину отклонения.');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reads moderation history with actor role and comments', async () => {
    const fetchMock = vi.fn().mockResolvedValue(success([log]));
    vi.stubGlobal('fetch', fetchMock);
    const result = await getModerationLogs('event-1');
    expect(result.items[0]).toMatchObject({
      fromStatus: 'pending',
      toStatus: 'approved',
      actorRole: 'admin',
      comment: 'Approved.',
    });
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/moderation-logs');
  });

  it('keeps admin routes protected from organizer and student roles', () => {
    expect(resolveProtectedRoute(false, null, 'organizer', 'admin')).toEqual({
      kind: 'redirect',
      to: '/organizer',
    });
    expect(resolveProtectedRoute(false, null, 'student', 'admin')).toEqual({
      kind: 'redirect',
      to: '/student',
    });
  });
});
