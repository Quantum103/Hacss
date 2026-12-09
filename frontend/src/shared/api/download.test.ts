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
    const fetchMock = vi.fn().mockResolvedValue(new Response('\uFEFFsep=;\r\nstudent_name;email\r\n', {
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
    expect(createObjectURL).toHaveBeenCalledWith(expect.any(Blob));
    expect(revokeObjectURL).not.toHaveBeenCalled();

    vi.runAllTimers();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:download');
  });

  it.each([
    [401, 'unauthorized'],
    [403, 'forbidden'],
    [404, 'not_found'],
    [500, 'internal_error'],
  ] as const)('converts HTTP %i JSON failures into ApiError', async (status, code) => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: {
        code,
        message: 'CSV export failed.',
        requestId: 'request-1',
      },
    }), {
      status,
      headers: { 'Content-Type': 'application/json' },
    })));

    await expect(downloadCsv('/admin/events/event-1/registrations/export.csv')).rejects.toMatchObject({
      status,
      code,
      requestId: 'request-1',
    });
  });

  it.each(['text/html', 'application/json', 'text/plain'])(
    'does not save a successful non-CSV response with content type %s',
    async (contentType) => {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('<html>proxy error</html>', {
        status: 200,
        headers: { 'Content-Type': contentType },
      })));

      await expect(downloadCsv('/admin/events/event-1/registrations/export.csv')).rejects.toMatchObject({
        status: 200,
        code: 'invalid_download_response',
      });
    },
  );

  it('rejects a response labelled as CSV when its bytes are not an Excel CSV file', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"data":[]}', {
      status: 200,
      headers: { 'Content-Type': 'text/csv; charset=utf-8' },
    })));

    await expect(downloadCsv('/admin/events/event-1/registrations/export.csv')).rejects.toMatchObject({
      status: 200,
      code: 'invalid_download_response',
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
