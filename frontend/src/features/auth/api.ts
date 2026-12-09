import { apiRequest } from '@/shared/api/client';

export type StudentGroupOption = {
  id: string;
  name: string;
};

export async function listStudentGroups(signal?: AbortSignal): Promise<StudentGroupOption[]> {
  const response = await apiRequest<StudentGroupOption[]>('/groups', { signal });
  return response?.data ?? [];
}
