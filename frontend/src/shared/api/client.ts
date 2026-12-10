import { ApiError } from '@/shared/api/errors';
import type { ApiErrorResponse, ApiSuccess } from '@/shared/api/types';

export const API_PREFIX = '/api/v1';
const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '').replace(/\/+$/, '');

export type ApiRequestOptions = Omit<RequestInit, 'body' | 'credentials' | 'headers'> & {
  body?: unknown;
  csrfToken?: string;
  headers?: HeadersInit;
};

export function buildApiUrl(path: string): string {
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  const apiPath = normalizedPath === API_PREFIX || normalizedPath.startsWith(`${API_PREFIX}/`)
    ? normalizedPath
    : `${API_PREFIX}${normalizedPath}`;

  if (!API_BASE_URL) return apiPath;
  return new URL(apiPath, `${API_BASE_URL}/`).toString();
}

function isApiErrorResponse(value: unknown): value is ApiErrorResponse {
  if (!value || typeof value !== 'object' || !('error' in value)) return false;
  const error = value.error;
  return Boolean(
    error &&
      typeof error === 'object' &&
      'code' in error &&
      typeof error.code === 'string' &&
      'message' in error &&
      typeof error.message === 'string',
  );
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<ApiSuccess<T> | undefined> {
  const { body, csrfToken, headers: requestHeaders, ...requestInit } = options;
  const headers = new Headers(requestHeaders);
  headers.set('Accept', 'application/json');

  if (body !== undefined) headers.set('Content-Type', 'application/json');
  if (csrfToken) headers.set('X-CSRF-Token', csrfToken);

  let response: Response;
  try {
    response = await fetch(buildApiUrl(path), {
      ...requestInit,
      method: requestInit.method ?? (body === undefined ? 'GET' : 'POST'),
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'include',
    });
  } catch {
    throw new ApiError(0, {
      code: 'network_error',
      message: 'Не удалось связаться с сервером. Проверьте подключение и повторите попытку.',
    });
  }

  if (response.status === 204) return undefined;

  const payload: unknown = await readJson(response);
  if (!response.ok) {
    if (isApiErrorResponse(payload)) {
      throw new ApiError(response.status, payload.error);
    }
    throw new ApiError(response.status, {
      code: 'http_error',
      message: `Request failed with status ${response.status}.`,
    });
  }

  if (!payload || typeof payload !== 'object' || !('data' in payload)) {
    throw new ApiError(response.status, {
      code: 'invalid_response',
      message: 'The server returned an invalid response.',
    });
  }

  return payload as ApiSuccess<T>;
}
