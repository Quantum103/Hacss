import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  approveAdminEvent,
  buildAdminEventQuery,
  getAdminEvent,
  getAdminAttendanceDashboard,
  getModerationLogs,
  listAdminEvents,
  rejectAdminEvent,
  assignAdminGroupCurator,
  assignAdminOrganizerOrganization,
  createAdminGroup,
  createAdminCurator,
  createAdminOrganization,
  listAdminCurators,
  listAdminGroups,
  listAdminOrganizers,
  listAdminOrganizations,
  removeAdminGroupCurator,
  updateAdminGroup,
  updateAdminOrganization,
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


describe('admin dictionary management API', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('creates and renames an organization using the existing request DTOs', async () => {
    const created = { id: 'org-1', name: 'North Campus', organizerCount: 0, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z' };
    const renamed = { ...created, name: 'Central Campus' };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(success(created))
      .mockResolvedValueOnce(success(renamed));
    vi.stubGlobal('fetch', fetchMock);

    expect(await createAdminOrganization('  North Campus  ', 'csrf-current')).toEqual(created);
    expect(await updateAdminOrganization('org-1', ' Central Campus ', 'csrf-current')).toEqual(renamed);

    const createOptions = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const updateOptions = fetchMock.mock.calls[1]?.[1] as RequestInit;
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/admin/organizations');
    expect(JSON.parse(String(createOptions.body))).toEqual({ name: 'North Campus' });
    expect(new Headers(createOptions.headers).get('X-CSRF-Token')).toBe('csrf-current');
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/v1/admin/organizations/org-1');
    expect(updateOptions.method).toBe('PATCH');
    expect(JSON.parse(String(updateOptions.body))).toEqual({ name: 'Central Campus' });
    expect(new Headers(updateOptions.headers).get('X-CSRF-Token')).toBe('csrf-current');
  });

  it('creates a curator account with administrator-provided full name, group name and password', async () => {
    const curator = {
      id: 'curator-1',
      fullName: 'Иванов Иван Иванович',
      groupName: 'ИС-21',
      studentCount: 0,
      createdAt: '2026-12-01T10:00:00Z',
    };
    const fetchMock = vi.fn().mockResolvedValue(success(curator));
    vi.stubGlobal('fetch', fetchMock);

    expect(await createAdminCurator(' Иванов Иван Иванович ', ' ИС-21 ', 'strong-curator-password', 'csrf-current')).toEqual(curator);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/admin/curators');
    const options = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(options.method).toBe('POST');
    expect(JSON.parse(String(options.body))).toEqual({
      fullName: 'Иванов Иван Иванович',
      groupName: 'ИС-21',
      password: 'strong-curator-password',
    });
    expect(new Headers(options.headers).get('X-CSRF-Token')).toBe('csrf-current');
  });

  it('creates and renames groups with the existing name DTO', async () => {
    const group = { id: 'group-1', name: 'IS-21', studentCount: 14, curator: null, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z' };
    const renamed = { ...group, name: 'IS-22' };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(success(group))
      .mockResolvedValueOnce(success(renamed));
    vi.stubGlobal('fetch', fetchMock);

    expect(await createAdminGroup('IS-21', 'csrf-current')).toEqual(group);
    expect(await updateAdminGroup('group-1', 'IS-22', 'csrf-current')).toEqual(renamed);

    const createOptions = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const updateOptions = fetchMock.mock.calls[1]?.[1] as RequestInit;
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/admin/groups');
    expect(JSON.parse(String(createOptions.body))).toEqual({ name: 'IS-21' });
    expect(fetchMock.mock.calls[1]?.[0]).toBe('/api/v1/admin/groups/group-1');
    expect(updateOptions.method).toBe('PATCH');
    expect(JSON.parse(String(updateOptions.body))).toEqual({ name: 'IS-22' });
  });

  it('assigns, replaces and removes a group curator with CSRF on each write', async () => {
    const group = { id: 'group-1', name: 'IS-21', studentCount: 14, curator: { id: 'curator-1', fullName: 'Alex Curator', email: 'alex@example.test' }, createdAt: '2026-12-01T10:00:00Z', updatedAt: '2026-12-01T10:00:00Z' };
    const replacement = { ...group, curator: { id: 'curator-2', fullName: 'Dana Curator', email: 'dana@example.test' } };
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(success(group))
      .mockResolvedValueOnce(success(replacement))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    expect((await assignAdminGroupCurator('group-1', 'curator-1', 'csrf-current')).curator?.id).toBe('curator-1');
    expect((await assignAdminGroupCurator('group-1', 'curator-2', 'csrf-current')).curator?.id).toBe('curator-2');
    await removeAdminGroupCurator('group-1', 'csrf-current');

    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/v1/admin/groups/group-1/curator',
      '/api/v1/admin/groups/group-1/curator',
      '/api/v1/admin/groups/group-1/curator',
    ]);
    const firstOptions = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const secondOptions = fetchMock.mock.calls[1]?.[1] as RequestInit;
    const removeOptions = fetchMock.mock.calls[2]?.[1] as RequestInit;
    expect(firstOptions.method).toBe('PUT');
    expect(JSON.parse(String(firstOptions.body))).toEqual({ curatorId: 'curator-1' });
    expect(JSON.parse(String(secondOptions.body))).toEqual({ curatorId: 'curator-2' });
    expect(removeOptions.method).toBe('DELETE');
    for (const options of [firstOptions, secondOptions, removeOptions]) {
      expect(new Headers(options.headers).get('X-CSRF-Token')).toBe('csrf-current');
    }
  });

  it('loads live organizations, groups, curators and organizers', async () => {
    const fetchMock = vi.fn().mockImplementation(() => Promise.resolve(success([])));
    vi.stubGlobal('fetch', fetchMock);
    const [organizations, groups, curators, organizers] = await Promise.all([
      listAdminOrganizations(),
      listAdminGroups(),
      listAdminCurators(),
      listAdminOrganizers(),
    ]);

    expect(organizations).toEqual([]);
    expect(groups).toEqual([]);
    expect(curators).toEqual([]);
    expect(organizers).toEqual([]);
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
      '/api/v1/admin/organizations',
      '/api/v1/admin/groups',
      '/api/v1/admin/curators',
      '/api/v1/admin/organizers',
    ]);
  });

  it('changes an organizer organization using organizationId and CSRF', async () => {
    const organizer = { id: 'organizer-1', fullName: 'Taylor Organizer', email: 'organizer@example.test', organizationId: 'org-2', organizationName: 'Central Campus', createdAt: '2026-12-01T10:00:00Z' };
    const fetchMock = vi.fn().mockResolvedValue(success(organizer));
    vi.stubGlobal('fetch', fetchMock);

    expect(await assignAdminOrganizerOrganization('organizer-1', 'org-2', 'csrf-current')).toEqual(organizer);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/admin/organizers/organizer-1/organization');
    const options = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(options.method).toBe('PUT');
    expect(JSON.parse(String(options.body))).toEqual({ organizationId: 'org-2' });
    expect(new Headers(options.headers).get('X-CSRF-Token')).toBe('csrf-current');
  });

  it('does not send any administration mutation without a CSRF token', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(createAdminOrganization('North Campus', '')).rejects.toThrow('CSRF-токен отсутствует');
    await expect(updateAdminOrganization('org-1', 'Central Campus', '')).rejects.toThrow('CSRF-токен отсутствует');
    await expect(createAdminGroup('IS-21', '')).rejects.toThrow('CSRF-токен отсутствует');
    await expect(createAdminCurator('Иванов Иван Иванович', 'ИС-21', 'strong-curator-password', '')).rejects.toThrow('CSRF-токен отсутствует');
    await expect(assignAdminGroupCurator('group-1', 'curator-1', '')).rejects.toThrow('CSRF-токен отсутствует');
    await expect(removeAdminGroupCurator('group-1', '')).rejects.toThrow('CSRF-токен отсутствует');
    await expect(assignAdminOrganizerOrganization('organizer-1', 'org-1', '')).rejects.toThrow('CSRF-токен отсутствует');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('surfaces API errors without converting them into success states', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(
      JSON.stringify({ error: { code: 'organization_conflict', message: 'An organization with this name already exists.' } }),
      { status: 409, headers: { 'Content-Type': 'application/json' } },
    ));
    vi.stubGlobal('fetch', fetchMock);

    await expect(createAdminOrganization('Duplicate', 'csrf-current')).rejects.toMatchObject({
      status: 409,
      code: 'organization_conflict',
    });
  });
});


describe('admin global attendance API', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('loads system-wide attendance totals, global events and every group', async () => {
    const dashboard = {
      statistics: {
        groupCount: 2,
        studentCount: 3,
        registeredCount: 4,
        attendedCount: 3,
        attendanceRate: 75,
      },
      groups: [
        {
          id: 'group-1',
          name: 'CS-01',
          studentCount: 2,
          registeredCount: 3,
          attendedCount: 2,
          attendanceRate: 66.7,
          events: [],
        },
        {
          id: 'group-2',
          name: 'CS-02',
          studentCount: 1,
          registeredCount: 1,
          attendedCount: 1,
          attendanceRate: 100,
          events: [],
        },
      ],
      events: [
        {
          eventId: 'event-1',
          eventTitle: 'Campus Day',
          eventStartsAt: '2026-10-10T09:00:00Z',
          registeredCount: 4,
          attendedCount: 3,
          attendanceRate: 75,
        },
      ],
    };
    const fetchMock = vi.fn().mockResolvedValue(success(dashboard));
    vi.stubGlobal('fetch', fetchMock);

    expect(await getAdminAttendanceDashboard()).toEqual(dashboard);
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/admin/attendance');
    expect(fetchMock.mock.calls[0]?.[1]).toEqual(expect.objectContaining({
      method: 'GET',
      credentials: 'include',
    }));
  });
});
