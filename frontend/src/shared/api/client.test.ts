import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiRequest, buildApiUrl } from '@/shared/api/client';
import { ApiError } from '@/shared/api/errors';

describe('buildApiUrl', () => {
  it('adds the API prefix to endpoint paths', () => {
    expect(buildApiUrl('/auth/me')).toBe('/api/v1/auth/me');
  });

  it('does not duplicate an existing API prefix', () => {
    expect(buildApiUrl('/api/v1/auth/me')).toBe('/api/v1/auth/me');
  });
});

describe('apiRequest', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('sends JSON requests with cookies and an optional CSRF header', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ data: { id: 'user-1' } }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await apiRequest<{ id: string }>('/auth/me', {
      method: 'POST',
      body: { active: true },
      csrfToken: 'csrf-token-from-memory',
    });

    expect(result?.data.id).toBe('user-1');
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/auth/me',
      expect.objectContaining({
        credentials: 'include',
        body: JSON.stringify({ active: true }),
      }),
    );
    const requestOptions = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const headers = new Headers(requestOptions.headers);
    expect(headers.get('Content-Type')).toBe('application/json');
    expect(headers.get('X-CSRF-Token')).toBe('csrf-token-from-memory');
  });

  it('handles HTTP 204 without trying to parse a body', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
    await expect(apiRequest('/auth/logout', { method: 'POST' })).resolves.toBeUndefined();
  });

  it('maps contract error envelopes to ApiError', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              code: 'validation_error',
              message: 'Request validation failed.',
              details: { fields: { email: 'Invalid email address.' } },
              requestId: 'request-123',
            },
          }),
          { status: 422, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    try {
      await apiRequest('/auth/register', { method: 'POST', body: {} });
      throw new Error('Expected apiRequest to reject');
    } catch (error) {
      expect(error).toBeInstanceOf(ApiError);
      expect(error).toMatchObject({
        status: 422,
        code: 'validation_error',
        requestId: 'request-123',
      });
    }
  });
});
