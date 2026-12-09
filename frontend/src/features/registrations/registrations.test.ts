import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/shared/api/errors';
import {
  buildRegistrationQuery,
  cancelMyEventRegistration,
  downloadEventParticipantsCsv,
  getMyEventRegistration,
  listEventParticipants,
  listMyRegistrations,
  markMyEventAttendance,
  submitMyEventReview,
  registerForEvent,
} from '@/features/registrations/api';

const registration = {
  id: 'registration-1',
  eventId: 'event-1',
  status: 'active' as const,
  createdAt: '2026-12-09T08:10:00Z',
  updatedAt: '2026-12-09T08:10:00Z',
  cancelledAt: null,
};

const event = {
  id: 'event-1',
  title: 'День открытых дверей',
  location: 'Главный корпус',
  startsAt: '2026-12-15T07:00:00Z',
  endsAt: '2026-12-15T10:00:00Z',
  status: 'approved' as const,
};

function response(data: unknown, pagination?: unknown, status = 200): Response {
  return new Response(JSON.stringify(pagination ? { data, pagination } : { data }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function errorResponse(code: string, message: string, status: number): Response {
  return new Response(JSON.stringify({ error: { code, message } }), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('registration query building', () => {
  it('uses the documented defaults and stable sorting', () => {
    const query = new URLSearchParams(buildRegistrationQuery());
    expect(query.get('page')).toBe('1');
    expect(query.get('pageSize')).toBe('10');
    expect(query.get('sort')).toBe('createdAt');
    expect(query.get('order')).toBe('desc');
  });

  it('combines status and pagination filters', () => {
    const query = new URLSearchParams(buildRegistrationQuery({
      status: 'cancelled',
      page: 3,
      pageSize: 25,
      order: 'asc',
    }));
    expect(query.get('status')).toBe('cancelled');
    expect(query.get('page')).toBe('3');
    expect(query.get('pageSize')).toBe('25');
    expect(query.get('order')).toBe('asc');
  });
});

describe('student registration API', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('loads the current registration for an event', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(registration));
    vi.stubGlobal('fetch', fetchMock);

    const result = await getMyEventRegistration('event-1');

    expect(result?.id).toBe('registration-1');
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/events/event-1/registrations/me');
  });

  it('treats the documented data:null response as no current registration', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(null));
    vi.stubGlobal('fetch', fetchMock);

    await expect(getMyEventRegistration('event-1')).resolves.toBeNull();
  });

  it('treats registration_not_found as a normal empty state', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(errorResponse('registration_not_found', 'No active registration.', 404)));

    await expect(getMyEventRegistration('event-1')).resolves.toBeNull();
  });

  it('does not hide unrelated 404 errors from the current-registration endpoint', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(errorResponse('not_found', 'Event not found.', 404)));

    await expect(getMyEventRegistration('event-1')).rejects.toMatchObject({
      status: 404,
      code: 'not_found',
    });
  });

  it('creates a registration with cookies and CSRF', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response(registration, undefined, 201));
    vi.stubGlobal('fetch', fetchMock);

    const result = await registerForEvent('event-1', 'csrf-memory-token');

    expect(result.id).toBe('registration-1');
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/events/event-1/registrations');
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    expect(new Headers(init.headers).get('X-CSRF-Token')).toBe('csrf-memory-token');
  });

  it('marks attendance with a protected POST request', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ ...registration, attended: true }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await markMyEventAttendance('event-1', 'csrf-memory-token');

    expect(result.attended).toBe(true);
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/events/event-1/attendance/me');
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    expect(new Headers(init.headers).get('X-CSRF-Token')).toBe('csrf-memory-token');
  });

  it('submits a private review while allowing optional text fields to be empty', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response({ submitted: true }, undefined, 201));
    vi.stubGlobal('fetch', fetchMock);
    const input = {
      rating: 4,
      advantages: '',
      disadvantages: 'Тихий звук',
      wishes: '',
    };

    await expect(submitMyEventReview('event-1', input, 'csrf-memory-token')).resolves.toBeUndefined();

    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/events/event-1/reviews/me');
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual(input);
    expect(new Headers(init.headers).get('X-CSRF-Token')).toBe('csrf-memory-token');
  });

  it('does not send attendance or review requests without a CSRF token', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(markMyEventAttendance('event-1', '')).rejects.toThrow('CSRF-токен отсутствует');
    await expect(submitMyEventReview('event-1', {
      rating: 5, advantages: '', disadvantages: '', wishes: '',
    }, ' ')).rejects.toThrow('CSRF-токен отсутствует');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not send registration or cancellation requests without a CSRF token', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(registerForEvent('event-1', '')).rejects.toThrow('CSRF-токен отсутствует');
    await expect(cancelMyEventRegistration('event-1', '   ')).rejects.toThrow('CSRF-токен отсутствует');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('preserves stable Backend conflict codes from the registration endpoint', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(errorResponse('capacity_reached', 'No seats remain.', 409)));

    await expect(registerForEvent('event-1', 'csrf')).rejects.toMatchObject({
      status: 409,
      code: 'capacity_reached',
    });
  });

  it('cancels the current registration using DELETE and CSRF', async () => {
    const cancelled = { ...registration, status: 'cancelled', cancelledAt: '2026-12-09T09:00:00Z' };
    const fetchMock = vi.fn().mockResolvedValue(response(cancelled));
    vi.stubGlobal('fetch', fetchMock);

    const result = await cancelMyEventRegistration('event-1', 'csrf-memory-token');

    expect(result.status).toBe('cancelled');
    const init = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/events/event-1/registrations/me');
    expect(init.method).toBe('DELETE');
    expect(init.credentials).toBe('include');
    expect(new Headers(init.headers).get('X-CSRF-Token')).toBe('csrf-memory-token');
  });

  it('returns an empty own-registration list without inventing items', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response([], {
      page: 1, pageSize: 10, totalItems: 0, totalPages: 0,
    }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await listMyRegistrations({ status: 'active' });

    expect(result.items).toEqual([]);
    expect(result.pagination?.totalPages).toBe(0);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/api/v1/me/registrations?');
  });

  it('does not convert an own-registration API error into an empty list', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(errorResponse('forbidden', 'Forbidden.', 403)));

    await expect(listMyRegistrations()).rejects.toMatchObject({ status: 403, code: 'forbidden' });
  });

  it('loads only the current student registrations and their pagination', async () => {
    const fetchMock = vi.fn().mockResolvedValue(response([{
      ...registration,
      event,
    }], { page: 2, pageSize: 10, totalItems: 11, totalPages: 2 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await listMyRegistrations({ status: 'active', page: 2, pageSize: 10 });

    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.event.title).toBe(event.title);
    expect(result.pagination?.totalPages).toBe(2);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/api/v1/me/registrations?');
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('status=active');
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('page=2');
  });
});

describe('organizer and admin participant API', () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['organizer', '/api/v1/organizer/events/event-1/registrations'],
    ['admin', '/api/v1/admin/events/event-1/registrations'],
  ] as const)('loads participants for the %s scope', async (scope, expectedPath) => {
    const participant = {
      ...registration,
      student: {
        id: 'student-1',
        fullName: 'Иван Иванов',
        group: 'ИС-21',
        email: 'student@example.edu',
      },
    };
    const fetchMock = vi.fn().mockResolvedValue(response([participant], {
      page: 1, pageSize: 10, totalItems: 1, totalPages: 1,
    }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await listEventParticipants(scope, 'event-1', { status: 'cancelled' });

    expect(result.items[0]?.student.email).toBe('student@example.edu');
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain(expectedPath);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('status=cancelled');
    expect(result.pagination?.totalItems).toBe(1);
  });

  it.each([
    ['organizer', 'active', '/api/v1/organizer/events/event-1/registrations/export.csv?status=active'],
    ['organizer', 'cancelled', '/api/v1/organizer/events/event-1/registrations/export.csv?status=cancelled'],
    ['admin', 'active', '/api/v1/admin/events/event-1/registrations/export.csv?status=active'],
    ['admin', 'cancelled', '/api/v1/admin/events/event-1/registrations/export.csv?status=cancelled'],
  ] as const)('requests %s CSV export with status=%s', async (scope, status, expectedPath) => {
    const csvFetch = vi.fn().mockResolvedValue(new Response('\uFEFFsep=;\r\nstudent_name;student_group\r\n', {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="participants.csv"',
      },
    }));
    const objectUrl = 'blob:campus-csv';
    const anchor = {
      href: '',
      download: '',
      style: { display: '' },
      click: vi.fn(),
      remove: vi.fn(),
    };
    vi.stubGlobal('fetch', csvFetch);
    vi.stubGlobal('URL', {
      createObjectURL: vi.fn().mockReturnValue(objectUrl),
      revokeObjectURL: vi.fn(),
    });
    vi.stubGlobal('document', {
      createElement: vi.fn().mockReturnValue(anchor),
      body: { appendChild: vi.fn() },
    });
    vi.stubGlobal('window', {
      setTimeout: (callback: () => void) => { callback(); return 1; },
    });

    await expect(downloadEventParticipantsCsv(scope, 'event-1', status)).resolves.toBe('participants.csv');
    expect(csvFetch.mock.calls[0]?.[0]).toBe(expectedPath);
    const init = csvFetch.mock.calls[0]?.[1] as RequestInit;
    expect(init.credentials).toBe('include');
    expect(new Headers(init.headers).get('Accept')).toBe('text/csv');
    expect(anchor.click).toHaveBeenCalledOnce();
    expect(anchor.remove).toHaveBeenCalledOnce();
  });

  it('propagates an ownership 404 when CSV export is requested for another organizer event', async () => {
    const fetchMock = vi.fn().mockResolvedValue(errorResponse('not_found', 'Not found.', 404));
    vi.stubGlobal('fetch', fetchMock);

    await expect(downloadEventParticipantsCsv('organizer', 'foreign-event', 'active')).rejects.toMatchObject({
      status: 404,
      code: 'not_found',
    });
    expect(fetchMock.mock.calls[0]?.[0]).toBe('/api/v1/organizer/events/foreign-event/registrations/export.csv?status=active');
  });

  it('does not treat a failed participant request as an empty list', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(errorResponse('not_found', 'Not found.', 404)));

    await expect(listEventParticipants('organizer', 'foreign-event')).rejects.toBeInstanceOf(ApiError);
  });
});
