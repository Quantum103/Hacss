import { apiRequest } from '@/shared/api/client';
import type { Pagination } from '@/shared/api/types';
import type { CampusEvent, EventCategory, EventStatus, ModerationLog } from '@/shared/types/common';

function requireAdminCsrfToken(token: string): string {
  const normalized = token?.trim();
  if (!normalized) throw new Error('CSRF-токен отсутствует. Обновите страницу и войдите снова.');
  return normalized;
}

function normalizeAdminName(name: string, maxLength: number, entityLabel: string): string {
  const normalized = name.trim();
  if (!normalized) throw new Error(`Введите название ${entityLabel}.`);
  if (normalized.length > maxLength) throw new Error(`Название ${entityLabel} не должно превышать ${maxLength} символов.`);
  return normalized;
}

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
  const token = requireAdminCsrfToken(csrfToken);
  const response = await apiRequest<CampusEvent>('/admin/events/' + encodeURIComponent(eventID) + '/approve', {
    method: 'POST',
    body: comment?.trim() ? { comment: comment.trim() } : undefined,
    csrfToken: token,
  });
  if (!response?.data) throw new Error('Сервер не вернул одобренное мероприятие.');
  return response.data;
}

export async function rejectAdminEvent(eventID: string, reason: string, csrfToken: string): Promise<CampusEvent> {
  const normalizedReason = reason.trim();
  if (!normalizedReason) throw new Error('Укажите причину отклонения.');
  const token = requireAdminCsrfToken(csrfToken);
  const response = await apiRequest<CampusEvent>('/admin/events/' + encodeURIComponent(eventID) + '/reject', {
    method: 'POST',
    body: { reason: normalizedReason },
    csrfToken: token,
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

export type AdminOrganization = {
  id: string;
  name: string;
  organizerCount: number;
  createdAt: string;
  updatedAt: string;
};

export type AdminGroupCurator = {
  id: string;
  fullName: string;
  email: string;
};

export type AdminStudentGroup = {
  id: string;
  name: string;
  studentCount: number;
  curator: AdminGroupCurator | null;
  createdAt: string;
  updatedAt: string;
};

export type AdminCurator = {
  id: string;
  fullName: string;
  groupName: string;
  studentCount: number;
  createdAt: string;
};

export type AdminOrganizer = {
  id: string;
  fullName: string;
  email: string;
  organizationId: string | null;
  organizationName: string | null;
  createdAt: string;
};

export type AdminOrganizerInvite = {
  id: string;
  organizationId: string;
  organizationName: string;
  createdAt: string;
  expiresAt: string;
  usedAt: string | null;
  acceptedByUserId: string | null;
  revokedAt: string | null;
  status: 'active' | 'expired' | 'used' | 'revoked';
};

export type CreatedAdminOrganizerInvite = {
  invite: AdminOrganizerInvite;
  token: string;
};

export async function listAdminOrganizations(signal?: AbortSignal): Promise<AdminOrganization[]> {
  const response = await apiRequest<AdminOrganization[]>('/admin/organizations', { signal });
  return response?.data ?? [];
}

export async function createAdminOrganization(name: string, csrfToken: string): Promise<AdminOrganization> {
  const token = requireAdminCsrfToken(csrfToken);
  const normalizedName = normalizeAdminName(name, 160, 'организации');
  const response = await apiRequest<AdminOrganization>('/admin/organizations', {
    method: 'POST',
    body: { name: normalizedName },
    csrfToken: token,
  });
  if (!response?.data) throw new Error('Сервер не вернул созданную организацию.');
  return response.data;
}

export async function updateAdminOrganization(
  organizationId: string,
  name: string,
  csrfToken: string,
): Promise<AdminOrganization> {
  const token = requireAdminCsrfToken(csrfToken);
  const normalizedName = normalizeAdminName(name, 160, 'организации');
  const response = await apiRequest<AdminOrganization>(
    '/admin/organizations/' + encodeURIComponent(organizationId),
    {
      method: 'PATCH',
      body: { name: normalizedName },
      csrfToken: token,
    },
  );
  if (!response?.data) throw new Error('Сервер не вернул обновлённую организацию.');
  return response.data;
}

export async function listAdminGroups(signal?: AbortSignal): Promise<AdminStudentGroup[]> {
  const response = await apiRequest<AdminStudentGroup[]>('/admin/groups', { signal });
  return response?.data ?? [];
}

export async function createAdminGroup(name: string, csrfToken: string): Promise<AdminStudentGroup> {
  const token = requireAdminCsrfToken(csrfToken);
  const normalizedName = normalizeAdminName(name, 64, 'учебной группы');
  const response = await apiRequest<AdminStudentGroup>('/admin/groups', {
    method: 'POST',
    body: { name: normalizedName },
    csrfToken: token,
  });
  if (!response?.data) throw new Error('Сервер не вернул созданную группу.');
  return response.data;
}

export async function updateAdminGroup(
  groupId: string,
  name: string,
  csrfToken: string,
): Promise<AdminStudentGroup> {
  const token = requireAdminCsrfToken(csrfToken);
  const normalizedName = normalizeAdminName(name, 64, 'учебной группы');
  const response = await apiRequest<AdminStudentGroup>(
    '/admin/groups/' + encodeURIComponent(groupId),
    {
      method: 'PATCH',
      body: { name: normalizedName },
      csrfToken: token,
    },
  );
  if (!response?.data) throw new Error('Сервер не вернул обновлённую группу.');
  return response.data;
}

export async function createAdminCurator(
  fullName: string,
  groupName: string,
  password: string,
  csrfToken: string,
): Promise<AdminCurator> {
  const token = requireAdminCsrfToken(csrfToken);
  const normalizedName = normalizeAdminName(fullName, 120, 'ФИО куратора');
  const normalizedGroupName = normalizeAdminName(groupName, 120, 'учебной группы');
  const passwordLength = Array.from(password).length;
  if (passwordLength < 12 || passwordLength > 128) {
    throw new Error('Пароль должен содержать от 12 до 128 символов.');
  }
  const response = await apiRequest<AdminCurator>('/admin/curators', {
    method: 'POST',
    body: { fullName: normalizedName, groupName: normalizedGroupName, password },
    csrfToken: token,
  });
  if (!response?.data?.id) throw new Error('Сервер не вернул созданную учётную запись куратора.');
  return response.data;
}

export async function listAdminCurators(signal?: AbortSignal): Promise<AdminCurator[]> {
  const response = await apiRequest<AdminCurator[]>('/admin/curators', { signal });
  return response?.data ?? [];
}

export async function assignAdminGroupCurator(
  groupId: string,
  curatorId: string,
  csrfToken: string,
): Promise<AdminStudentGroup> {
  const token = requireAdminCsrfToken(csrfToken);
  if (!curatorId.trim()) throw new Error('Выберите куратора.');
  const response = await apiRequest<AdminStudentGroup>(
    '/admin/groups/' + encodeURIComponent(groupId) + '/curator',
    {
      method: 'PUT',
      body: { curatorId },
      csrfToken: token,
    },
  );
  if (!response?.data) throw new Error('Сервер не вернул обновлённое назначение куратора.');
  return response.data;
}

export async function removeAdminGroupCurator(groupId: string, csrfToken: string): Promise<void> {
  const token = requireAdminCsrfToken(csrfToken);
  await apiRequest<never>('/admin/groups/' + encodeURIComponent(groupId) + '/curator', {
    method: 'DELETE',
    csrfToken: token,
  });
}

export async function listAdminOrganizers(signal?: AbortSignal): Promise<AdminOrganizer[]> {
  const response = await apiRequest<AdminOrganizer[]>('/admin/organizers', { signal });
  return response?.data ?? [];
}

export async function assignAdminOrganizerOrganization(
  organizerId: string,
  organizationId: string,
  csrfToken: string,
): Promise<AdminOrganizer> {
  const token = requireAdminCsrfToken(csrfToken);
  if (!organizationId.trim()) throw new Error('Выберите организацию.');
  const response = await apiRequest<AdminOrganizer>(
    '/admin/organizers/' + encodeURIComponent(organizerId) + '/organization',
    {
      method: 'PUT',
      body: { organizationId },
      csrfToken: token,
    },
  );
  if (!response?.data) throw new Error('Сервер не вернул обновлённую привязку организатора.');
  return response.data;
}

export async function listAdminOrganizerInvites(signal?: AbortSignal): Promise<AdminOrganizerInvite[]> {
  const response = await apiRequest<AdminOrganizerInvite[]>('/admin/organizer-invites', { signal });
  return response?.data ?? [];
}

export async function createAdminOrganizerInvite(
  organizationId: string,
  expiresInHours: number,
  csrfToken: string,
): Promise<CreatedAdminOrganizerInvite> {
  const token = requireAdminCsrfToken(csrfToken);
  const response = await apiRequest<CreatedAdminOrganizerInvite>('/admin/organizer-invites', {
    method: 'POST',
    body: { organizationId, expiresInHours },
    csrfToken: token,
  });
  if (!response?.data?.invite?.id || !response.data.token) {
    throw new Error('Сервер не вернул ссылку приглашения.');
  }
  return response.data;
}

export async function revokeAdminOrganizerInvite(inviteId: string, csrfToken: string): Promise<void> {
  const token = requireAdminCsrfToken(csrfToken);
  await apiRequest<never>('/admin/organizer-invites/' + encodeURIComponent(inviteId), {
    method: 'DELETE',
    csrfToken: token,
  });
}


export type AdminAttendanceEvent = {
  eventId: string;
  eventTitle: string;
  eventStartsAt: string;
  registeredCount: number;
  attendedCount: number;
  attendanceRate: number;
};

export type AdminAttendanceGroup = {
  id: string;
  name: string;
  studentCount: number;
  registeredCount: number;
  attendedCount: number;
  attendanceRate: number;
  events: AdminAttendanceEvent[];
};

export type AdminAttendanceDashboard = {
  statistics: {
    groupCount: number;
    studentCount: number;
    registeredCount: number;
    attendedCount: number;
    attendanceRate: number;
  };
  groups: AdminAttendanceGroup[];
  events: AdminAttendanceEvent[];
};

export async function getAdminAttendanceDashboard(
  signal?: AbortSignal,
): Promise<AdminAttendanceDashboard> {
  const response = await apiRequest<AdminAttendanceDashboard>('/admin/attendance', { signal });
  if (!response?.data) {
    throw new Error('Сервер не вернул общую статистику посещаемости.');
  }
  return response.data;
}
