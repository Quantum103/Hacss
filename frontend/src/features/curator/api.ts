import { apiRequest } from '@/shared/api/client';

export type CuratorStudent = {
  id: string;
  fullName: string;
  createdAt: string;
};

export type CuratorEventAttendance = {
  eventId: string;
  eventTitle: string;
  eventStartsAt: string;
  registeredCount: number;
  attendedCount: number;
  attendanceRate: number;
};

export type CuratorGroup = {
  id: string;
  name: string;
  studentCount: number;
  registeredCount: number;
  attendedCount: number;
  attendanceRate: number;
  events: CuratorEventAttendance[];
  students: CuratorStudent[];
};

export type CuratorDashboard = {
  curator: {
    id: string;
    fullName: string;
    email: string;
    createdAt: string;
  };
  statistics: {
    groupCount: number;
    studentCount: number;
    registeredCount: number;
    attendedCount: number;
    attendanceRate: number;
  };
  groups: CuratorGroup[];
};

export async function getCuratorDashboard(signal?: AbortSignal): Promise<CuratorDashboard> {
  const response = await apiRequest<CuratorDashboard>('/curator/dashboard', { signal });
  if (!response?.data) {
    throw new Error('Сервер не вернул данные панели куратора.');
  }
  return response.data;
}
