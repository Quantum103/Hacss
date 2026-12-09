import { apiRequest } from '@/shared/api/client';
import type { Pagination } from '@/shared/api/types';
import type { CampusEvent, EventCategory, EventStatus, ModerationLog } from '@/shared/types/common';

export type AdminEventFilters = {
  status?: EventStatus | '';
  category?: EventCategory | '';
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  pageSize?: number;
  sort?: 'createdAt' | 'startsAt' | 'updatedAt';
  order?: 'asc' | 'desc';
};

export type AdminEventPage = { items: CampusEvent[]; pagination?: Pagination };
export type ModerationLogPage = { items: ModerationLog[]; pagination?: Pagination };

export function buildAdminEventQuery(filters: AdminEventFilters): string {
  const params = new URLSearchParams();
  if (filters.status) params.set('status', filters.status);
  if (filters.category) params.set('category', filters.category);
  if (filters.dateFrom) params.set('dateFrom', filters.dateFrom);
  if (filters.dateTo) params.set('dateTo', filters.dateTo);
  params.set('page', String(filters.page ?? 1));
  params.set('pageSize', String(filters.pageSize ?? 10));
  params.set('sort', filters.sort ?? 'createdAt');
  params.set('order', filters.order ?? 'asc');
  return params.toString();
}

export async function listAdminEvents(filters: AdminEventFilters, signal?: AbortSignal): Promise<AdminEventPage> {
  const response = await apiRequest<CampusEvent[]>('/admin/events?' + buildAdminEventQuery(filters), { signal });
  return { items: response?.data ?? [], pagination: response?.pagination };
}

export async function getAdminEvent(eventID: string, signal?: AbortSignal): Promise<CampusEvent> {
  const response = await apiRequest<CampusEvent>('/admin/events/' + encodeURIComponent(eventID), { signal });
  if (!response?.data) throw new Error('Сервер не вернул данные мероприятия.');
  return response.data;
}

export async function approveAdminEvent(eventID: string, csrfToken: string, comment?: string): Promise<CampusEvent> {
  const response = await apiRequest<CampusEvent>('/admin/events/' + encodeURIComponent(eventID) + '/approve', {
    method: 'POST',
    body: comment?.trim() ? { comment: comment.trim() } : undefined,
    csrfToken,
  });
  if (!response?.data) throw new Error('Сервер не вернул одобренное мероприятие.');
  return response.data;
}

export async function rejectAdminEvent(eventID: string, reason: string, csrfToken: string): Promise<CampusEvent> {
  const normalizedReason = reason.trim();
  if (!normalizedReason) throw new Error('Укажите причину отклонения.');
  const response = await apiRequest<CampusEvent>('/admin/events/' + encodeURIComponent(eventID) + '/reject', {
    method: 'POST',
    body: { reason: normalizedReason },
    csrfToken,
  });
  if (!response?.data) throw new Error('Сервер не вернул отклонённое мероприятие.');
  return response.data;
}

export async function getModerationLogs(eventID: string, signal?: AbortSignal): Promise<ModerationLogPage> {
  const response = await apiRequest<ModerationLog[]>(
    '/admin/events/' + encodeURIComponent(eventID) + '/moderation-logs?page=1&pageSize=100&sort=createdAt&order=asc',
    { signal },
  );
  return { items: response?.data ?? [], pagination: response?.pagination };
}
