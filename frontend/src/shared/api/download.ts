import { ApiError } from '@/shared/api/errors';
import { buildApiUrl } from '@/shared/api/client';
import type { ApiErrorBody } from '@/shared/api/types';

function parseFilename(disposition: string | null): string {
  if (!disposition) return 'participants.csv';
  const encoded = disposition.match(/filename\*\s*=\s*UTF-8''([^;]+)/i)?.[1];
  if (encoded) {
    try {
      return safeFilename(decodeURIComponent(encoded.trim().replace(/^"|"$/g, '')));
    } catch {
      return safeFilename(encoded.trim().replace(/^"|"$/g, ''));
    }
  }
  const quoted = disposition.match(/filename\s*=\s*"([^"]+)"/i)?.[1];
  const plain = disposition.match(/filename\s*=\s*([^;]+)/i)?.[1];
  return safeFilename((quoted ?? plain ?? 'participants.csv').trim());
}

function safeFilename(filename: string): string {
  const cleaned = Array.from(filename, (character) => {
    const code = character.charCodeAt(0);
    if (character === '/' || character === '\\') return '_';
    if (code < 32 || code === 127) return '_';
    return character;
  }).join('').trim();
  return cleaned || 'participants.csv';
}

async function readDownloadError(response: Response): Promise<ApiError> {
  try {
    const payload: unknown = await response.json();
    if (payload && typeof payload === 'object' && 'error' in payload) {
      const error = (payload as { error?: unknown }).error;
      if (
        error &&
        typeof error === 'object' &&
        'code' in error &&
        typeof error.code === 'string' &&
        'message' in error &&
        typeof error.message === 'string'
      ) {
        return new ApiError(response.status, error as ApiErrorBody);
      }
    }
  } catch {
    // A non-JSON error body is represented by the HTTP status below.
  }
  return new ApiError(response.status, {
    code: 'http_error',
    message: 'Не удалось скачать файл (HTTP ' + response.status + ').',
  });
}

export async function downloadCsv(path: string, signal?: AbortSignal): Promise<string> {
  let response: Response;
  try {
    response = await fetch(buildApiUrl(path), {
      method: 'GET',
      credentials: 'include',
      headers: { Accept: 'text/csv' },
      signal,
    });
  } catch {
    throw new ApiError(0, {
      code: 'network_error',
      message: 'Не удалось связаться с сервером. Проверьте подключение и повторите попытку.',
    });
  }

  if (!response.ok) throw await readDownloadError(response);

  const blob = await response.blob();
  const filename = parseFilename(response.headers.get('Content-Disposition'));
  const objectUrl = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = objectUrl;
  anchor.download = filename;
  anchor.style.display = 'none';
  document.body.appendChild(anchor);
  try {
    anchor.click();
  } finally {
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
  }
  return filename;
}

export function filenameFromContentDisposition(disposition: string | null): string {
  return parseFilename(disposition);
}
