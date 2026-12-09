import { apiRequest } from '@/shared/api/client';
import type { Pagination } from '@/shared/api/types';
import type { CampusEvent, EventCategory } from '@/shared/types/common';

export type PublicEventFilters = {
  q?: string;
  category?: EventCategory | '';
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  pageSize?: number;
  sort?: 'startsAt' | 'createdAt';
  order?: 'asc' | 'desc';
};

export type EventPage = {
  items: CampusEvent[];
  pagination?: Pagination;
};

export function buildEventQuery(filters: PublicEventFilters): string {
  const params = new URLSearchParams();
  if (filters.q?.trim()) params.set('q', filters.q.trim());
  if (filters.category) params.set('category', filters.category);
  if (filters.dateFrom) params.set('dateFrom', filters.dateFrom);
  if (filters.dateTo) params.set('dateTo', filters.dateTo);
  params.set('page', String(filters.page ?? 1));
  params.set('pageSize', String(filters.pageSize ?? 12));
  params.set('sort', filters.sort ?? 'startsAt');
  params.set('order', filters.order ?? 'asc');
  return params.toString();
}

export async function listPublicEvents(
  filters: PublicEventFilters,
  signal?: AbortSignal,
): Promise<EventPage> {
  const response = await apiRequest<CampusEvent[]>('/events?' + buildEventQuery(filters), { signal });
  return { items: response?.data ?? [], pagination: response?.pagination };
}

export async function getPublicEvent(eventID: string, signal?: AbortSignal): Promise<CampusEvent> {
  const response = await apiRequest<CampusEvent>('/events/' + encodeURIComponent(eventID), { signal });
  if (!response?.data) throw new Error('Сервер не вернул данные мероприятия.');
  return response.data;
}
