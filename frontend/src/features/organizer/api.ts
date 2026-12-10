import { apiRequest } from '@/shared/api/client';
import type { Pagination } from '@/shared/api/types';
import type { CampusEvent, EventCategory, EventInput, EventStatus } from '@/shared/types/common';

export type OrganizerEventFilters = {
  status?: EventStatus | '';
  category?: EventCategory | '';
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  pageSize?: number;
  sort?: 'createdAt' | 'startsAt' | 'updatedAt';
  order?: 'asc' | 'desc';
};

export type OrganizerEventPage = { items: CampusEvent[]; pagination?: Pagination };

export function buildOrganizerEventQuery(filters: OrganizerEventFilters): string {
  const params = new URLSearchParams();
  if (filters.status) params.set('status', filters.status);
  if (filters.category) params.set('category', filters.category);
  if (filters.dateFrom) params.set('dateFrom', filters.dateFrom);
  if (filters.dateTo) params.set('dateTo', filters.dateTo);
  params.set('page', String(filters.page ?? 1));
  params.set('pageSize', String(filters.pageSize ?? 10));
  params.set('sort', filters.sort ?? 'updatedAt');
  params.set('order', filters.order ?? 'desc');
  return params.toString();
}

export async function listOrganizerEvents(filters: OrganizerEventFilters, signal?: AbortSignal): Promise<OrganizerEventPage> {
  const response = await apiRequest<CampusEvent[]>('/organizer/events?' + buildOrganizerEventQuery(filters), { signal });
  return { items: response?.data ?? [], pagination: response?.pagination };
}

export async function getOrganizerEvent(eventID: string, signal?: AbortSignal): Promise<CampusEvent> {
  const response = await apiRequest<CampusEvent>('/organizer/events/' + encodeURIComponent(eventID), { signal });
  if (!response?.data) throw new Error('Сервер не вернул данные мероприятия.');
  return response.data;
}

export async function createOrganizerEvent(payload: EventInput, csrfToken: string): Promise<CampusEvent> {
  const response = await apiRequest<CampusEvent>('/organizer/events', {
    method: 'POST',
    body: payload,
    csrfToken,
  });
  if (!response?.data) throw new Error('Сервер не вернул созданное мероприятие.');
  return response.data;
}

export async function updateOrganizerEvent(eventID: string, payload: EventInput, csrfToken: string): Promise<CampusEvent> {
  const response = await apiRequest<CampusEvent>('/organizer/events/' + encodeURIComponent(eventID), {
    method: 'PATCH',
    body: payload,
    csrfToken,
  });
  if (!response?.data) throw new Error('Сервер не вернул обновлённое мероприятие.');
  return response.data;
}

export async function submitOrganizerEvent(eventID: string, csrfToken: string): Promise<CampusEvent> {
  const response = await apiRequest<CampusEvent>('/organizer/events/' + encodeURIComponent(eventID) + '/submit', {
    method: 'POST',
    csrfToken,
  });
  if (!response?.data) throw new Error('Сервер не вернул статус мероприятия.');
  return response.data;
}
