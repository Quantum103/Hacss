import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { AdminAttendanceView } from '@/features/admin/components/admin-attendance-panel';
import type { AdminAttendanceDashboard } from '@/features/admin/api';

const dashboard: AdminAttendanceDashboard = {
  statistics: {
    groupCount: 2,
    studentCount: 3,
    registeredCount: 4,
    attendedCount: 3,
    attendanceRate: 75,
  },
  groups: [
    {
      id: 'group-1',
      name: 'CS-01',
      studentCount: 2,
      registeredCount: 3,
      attendedCount: 2,
      attendanceRate: 66.7,
      events: [],
    },
    {
      id: 'group-2',
      name: 'CS-02',
      studentCount: 1,
      registeredCount: 1,
      attendedCount: 1,
      attendanceRate: 100,
      events: [
        {
          eventId: 'event-1',
          eventTitle: 'Campus Day',
          eventStartsAt: '2026-10-10T09:00:00Z',
          registeredCount: 1,
          attendedCount: 1,
          attendanceRate: 100,
        },
      ],
    },
  ],
  events: [
    {
      eventId: 'event-1',
      eventTitle: 'Campus Day',
      eventStartsAt: '2026-10-10T09:00:00Z',
      registeredCount: 4,
      attendedCount: 3,
      attendanceRate: 75,
    },
  ],
};

describe('admin attendance view', () => {
  it('renders the system totals, event attendance and every group', () => {
    const html = renderToStaticMarkup(createElement(AdminAttendanceView, {
      dashboard,
      loading: false,
      error: null,
      onRetry: vi.fn(),
    }));

    expect(html).toContain('Статистика посещаемости');
    expect(html).toContain('Все студенты');
    expect(html).toContain('Регистрации');
    expect(html).toContain('Пришли');
    expect(html).toContain('75%');
    expect(html).toContain('Campus Day');
    expect(html).toContain('CS-01');
    expect(html).toContain('CS-02');
    expect(html).toContain('Студентов: 2');
    expect(html).toContain('Записались: 1 · Пришли: 1');
  });

  it('shows a loading state instead of hiding the panel', () => {
    const html = renderToStaticMarkup(createElement(AdminAttendanceView, {
      dashboard: null,
      loading: true,
      error: null,
      onRetry: vi.fn(),
    }));
    expect(html).toContain('Загружаем общую статистику');
  });

  it('shows an empty state for a system without any groups', () => {
    const emptyDashboard: AdminAttendanceDashboard = {
      ...dashboard,
      statistics: {
        groupCount: 0,
        studentCount: 0,
        registeredCount: 0,
        attendedCount: 0,
        attendanceRate: 0,
      },
      groups: [],
      events: [],
    };
    const html = renderToStaticMarkup(createElement(AdminAttendanceView, {
      dashboard: emptyDashboard,
      loading: false,
      error: null,
      onRetry: vi.fn(),
    }));
    expect(html).toContain('Учебных групп пока нет');
  });
});
