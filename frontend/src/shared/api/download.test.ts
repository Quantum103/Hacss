import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/shared/api/errors';
import { downloadCsv, filenameFromContentDisposition } from '@/shared/api/download';

describe('CSV download helpers', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('prefers the RFC 5987 UTF-8 filename and safely decodes it', () => {
    expect(filenameFromContentDisposition(
      "attachment; filename=\"fallback.csv\"; filename*=UTF-8''campus%20participants.csv",
    )).toBe('campus participants.csv');
  });

  it('falls back to the quoted filename and protects path characters', () => {
    expect(filenameFromContentDisposition('attachment; filename="../participants.csv"')).toBe('.._participants.csv');
    expect(filenameFromContentDisposition(null)).toBe('participants.csv');
  });

  it('downloads a CSV using credentials and releases the object URL', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue(new Response('sep=;\\r\\nstudent_name;email\\r\\n', {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': "attachment; filename=\"participants.csv\"; filename*=UTF-8''campus.csv",
      },
    }));
    const anchor = {
      href: '',
      download: '',
      style: { display: '' },
      click: vi.fn(),
      remove: vi.fn(),
    };
    const createObjectURL = vi.fn().mockReturnValue('blob:download');
    const revokeObjectURL = vi.fn();
    const appendChild = vi.fn();

    vi.stubGlobal('fetch', fetchMock);
    vi.stubGlobal('URL', { createObjectURL, revokeObjectURL });
    vi.stubGlobal('document', {
      createElement: vi.fn().mockReturnValue(anchor),
      body: { appendChild },
    });

    await expect(downloadCsv('/organizer/events/event-1/registrations/export.csv?status=active'))
      .resolves.toBe('campus.csv');

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/organizer/events/event-1/registrations/export.csv?status=active',
      expect.objectContaining({ method: 'GET', credentials: 'include' }),
    );
    expect(appendChild).toHaveBeenCalledOnce();
    expect(anchor.download).toBe('campus.csv');
    expect(anchor.click).toHaveBeenCalledOnce();
    expect(anchor.remove).toHaveBeenCalledOnce();
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(revokeObjectURL).not.toHaveBeenCalled();

    vi.runAllTimers();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:download');
  });

  it('converts Backend JSON errors into ApiError for CSV requests', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: {
        code: 'not_found',
        message: 'Event not found.',
        requestId: 'request-1',
      },
    }), {
      status: 404,
      headers: { 'Content-Type': 'application/json' },
    })));

    await expect(downloadCsv('/admin/events/missing/registrations/export.csv')).rejects.toMatchObject({
      status: 404,
      code: 'not_found',
      requestId: 'request-1',
    });
  });

  it('returns a network error when the CSV request cannot reach the server', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));

    await expect(downloadCsv('/organizer/events/event-1/registrations/export.csv')).rejects.toMatchObject({
      status: 0,
      code: 'network_error',
    });
  });

  it('rejects non-JSON Backend failures with their HTTP status', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('unavailable', { status: 503 })));

    await expect(downloadCsv('/admin/events/event-1/registrations/export.csv')).rejects.toBeInstanceOf(ApiError);
  });
});
