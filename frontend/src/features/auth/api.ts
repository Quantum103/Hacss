import { apiRequest } from '@/shared/api/client';

export type StudentGroupOption = {
  id: string;
  name: string;
};

export async function listStudentGroups(signal?: AbortSignal): Promise<StudentGroupOption[]> {
  const response = await apiRequest<StudentGroupOption[]>('/curators', { signal });
  return response?.data ?? [];
}

export type OrganizerInvitePreview = {
  organizationId: string;
  organizationName: string;
  expiresAt: string;
};

export type OrganizerInviteRegistrationPayload = {
  inviteToken: string;
  fullName: string;
  email: string;
  password: string;
};

export async function inspectOrganizerInvite(inviteToken: string, signal?: AbortSignal): Promise<OrganizerInvitePreview> {
  const response = await apiRequest<OrganizerInvitePreview>('/auth/organizer-invites/inspect', {
    method: 'POST',
    body: { inviteToken },
    signal,
    cache: 'no-store',
  });
  if (!response?.data) throw new Error('Сервер не вернул данные приглашения.');
  return response.data;
}

export async function acceptOrganizerInvite(payload: OrganizerInviteRegistrationPayload): Promise<void> {
  await apiRequest<{ user: unknown }>('/auth/organizer-invites/accept', {
    method: 'POST',
    body: payload,
  });
}
