import { ApiError } from '@/shared/api/errors';
import { apiRequest } from '@/shared/api/client';
import { downloadCsv } from '@/shared/api/download';
import type { Pagination } from '@/shared/api/types';
import type {
  Registration,
  RegistrationParticipant,
  RegistrationStatus,
  StudentRegistration,
} from '@/shared/types/common';

export type RegistrationPage<T> = {
  items: T[];
  pagination?: Pagination;
};

export type RegistrationListFilters = {
  status?: RegistrationStatus | '';
  page?: number;
  pageSize?: number;
  order?: 'asc' | 'desc';
};

export type ParticipantScope = 'organizer' | 'admin';

export function buildRegistrationQuery(filters: RegistrationListFilters = {}): string {
  const params = new URLSearchParams();
  if (filters.status) params.set('status', filters.status);
  params.set('page', String(filters.page ?? 1));
  params.set('pageSize', String(filters.pageSize ?? 10));
  params.set('sort', 'createdAt');
  params.set('order', filters.order ?? 'desc');
  return params.toString();
}

function requireCsrfToken(token: string): string {
  const normalized = token?.trim();
  if (!normalized) throw new Error('CSRF-токен отсутствует. Обновите сессию и повторите действие.');
  return normalized;
}

function participantPath(scope: ParticipantScope, eventID: string): string {
  const prefix = scope === 'organizer' ? '/organizer' : '/admin';
  return prefix + '/events/' + encodeURIComponent(eventID) + '/registrations';
}

export async function getMyEventRegistration(
  eventID: string,
  signal?: AbortSignal,
): Promise<Registration | null> {
  try {
    const response = await apiRequest<Registration | { registration: Registration | null } | null>(
      '/events/' + encodeURIComponent(eventID) + '/registrations/me',
      { signal },
    );
    const value = response?.data;
    if (value && typeof value === 'object' && 'registration' in value) {
      return value.registration;
    }
    return (value as Registration | null | undefined) ?? null;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404 && error.code === 'registration_not_found') {
      return null;
    }
    throw error;
  }
}

export async function registerForEvent(eventID: string, csrfToken: string): Promise<Registration> {
  const token = requireCsrfToken(csrfToken);
  const response = await apiRequest<Registration>(
    '/events/' + encodeURIComponent(eventID) + '/registrations',
    { method: 'POST', csrfToken: token },
  );
  if (!response?.data) throw new Error('Сервер не вернул данные регистрации.');
  return response.data;
}

export async function cancelMyEventRegistration(eventID: string, csrfToken: string): Promise<Registration> {
  const token = requireCsrfToken(csrfToken);
  const response = await apiRequest<Registration>(
    '/events/' + encodeURIComponent(eventID) + '/registrations/me',
    { method: 'DELETE', csrfToken: token },
  );
  if (!response?.data) throw new Error('Сервер не вернул обновлённую регистрацию.');
  return response.data;
}

export type EventReviewInput = {
  rating: number;
  advantages: string;
  disadvantages: string;
  wishes: string;
};

export async function markMyEventAttendance(eventID: string, csrfToken: string): Promise<Registration> {
  const token = requireCsrfToken(csrfToken);
  const response = await apiRequest<Registration>(
    '/events/' + encodeURIComponent(eventID) + '/attendance/me',
    { method: 'POST', csrfToken: token },
  );
  if (!response?.data?.attended) throw new Error('Сервер не подтвердил посещение мероприятия.');
  return response.data;
}

export async function submitMyEventReview(
  eventID: string,
  input: EventReviewInput,
  csrfToken: string,
): Promise<void> {
  const token = requireCsrfToken(csrfToken);
  const response = await apiRequest<{ submitted: boolean }>(
    '/events/' + encodeURIComponent(eventID) + '/reviews/me',
    { method: 'POST', body: input, csrfToken: token },
  );
  if (!response?.data?.submitted) throw new Error('Сервер не подтвердил сохранение отзыва.');
}

export async function listMyRegistrations(
  filters: RegistrationListFilters = {},
  signal?: AbortSignal,
): Promise<RegistrationPage<StudentRegistration>> {
  const response = await apiRequest<StudentRegistration[]>(
    '/me/registrations?' + buildRegistrationQuery(filters),
    { signal },
  );
  return { items: response?.data ?? [], pagination: response?.pagination };
}

export async function listEventParticipants(
  scope: ParticipantScope,
  eventID: string,
  filters: RegistrationListFilters = {},
  signal?: AbortSignal,
): Promise<RegistrationPage<RegistrationParticipant>> {
  const response = await apiRequest<RegistrationParticipant[]>(
    participantPath(scope, eventID) + '?' + buildRegistrationQuery({ ...filters, order: filters.order ?? 'asc' }),
    { signal },
  );
  return { items: response?.data ?? [], pagination: response?.pagination };
}

export async function downloadEventParticipantsCsv(
  scope: ParticipantScope,
  eventID: string,
  status: RegistrationStatus,
): Promise<string> {
  return downloadCsv(
    participantPath(scope, eventID) + '/export.csv?' + new URLSearchParams({ status }).toString(),
  );
}
