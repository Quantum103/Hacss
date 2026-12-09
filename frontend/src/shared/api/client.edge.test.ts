import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiRequest } from '@/shared/api/client';
import { ApiError } from '@/shared/api/errors';

describe('apiRequest edge cases', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('uses GET by default when no body or method is provided', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: { ok: true } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await apiRequest('/health');

    const options = fetchMock.mock.calls[0]?.[1] as RequestInit;
    expect(options.method).toBe('GET');
    expect(options.body).toBeUndefined();
    expect(new Headers(options.headers).get('Accept')).toBe('application/json');
  });

  it('converts network failures into a stable ApiError', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('connection refused')));

    await expect(apiRequest('/auth/me')).rejects.toMatchObject({
      status: 0,
      code: 'network_error',
    });
  });

  it('uses a generic HTTP error for non-contract error responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response('upstream unavailable', {
          status: 502,
          headers: { 'Content-Type': 'text/plain' },
        }),
      ),
    );

    await expect(apiRequest('/events')).rejects.toMatchObject({
      status: 502,
      code: 'http_error',
    });
  });

  it('rejects successful responses that do not contain the data envelope', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ result: { ok: true } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        }),
      ),
    );

    const request = apiRequest('/events');
    await expect(request).rejects.toBeInstanceOf(ApiError);
    await expect(request).rejects.toMatchObject({
      status: 200,
      code: 'invalid_response',
    });
  });
});
