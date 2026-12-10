import { createElement, isValidElement, type ReactElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { getCuratorDashboard, type CuratorDashboard } from '@/features/curator/api';
import { CuratorDashboardView } from '@/features/curator/pages/curator-page';
import { ErrorState } from '@/shared/ui/error-state';

const dashboard: CuratorDashboard = {
  curator: {
    id: 'curator-1',
    fullName: 'Иван Куратор',
    email: 'curator@example.test',
    createdAt: '2026-01-15T10:00:00Z',
  },
  statistics: {
    groupCount: 1,
    studentCount: 1,
    registeredCount: 2,
    attendedCount: 1,
    attendanceRate: 50,
  },
  groups: [
    {
      id: 'group-1',
      name: 'ИС-21',
      studentCount: 1,
      registeredCount: 2,
      attendedCount: 1,
      attendanceRate: 50,
      events: [
        {
          eventId: 'event-1',
          eventTitle: 'День открытых дверей',
          eventStartsAt: '2026-10-10T09:00:00Z',
          registeredCount: 2,
          attendedCount: 1,
          attendanceRate: 50,
        },
      ],
      students: [
        {
          id: 'student-1',
          fullName: 'Анна Студентова',
          createdAt: '2026-09-01T10:00:00Z',
        },
      ],
    },
  ],
};

function renderView(props: Parameters<typeof CuratorDashboardView>[0]): string {
  return renderToStaticMarkup(createElement(CuratorDashboardView, props));
}

function findElementByType(
  node: ReactNode,
  type: unknown,
): ReactElement<Record<string, unknown>> | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const match = findElementByType(child, type);
      if (match) return match;
    }
    return null;
  }
  if (!isValidElement(node)) return null;

  const element = node as ReactElement<Record<string, unknown>>;
  if (element.type === type) return element;
  return findElementByType(element.props.children as ReactNode, type);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('curator dashboard view', () => {
  it('renders the group attendance totals, per-event statistics and its students', () => {
    const html = renderView({ dashboard, loading: false, error: null, onRetry: vi.fn() });

    expect(html).toContain('Панель куратора');
    expect(html).toContain('Иван Куратор');
    expect(html).toContain('curator@example.test');
    expect(html).toContain('Закреплённые группы');
    expect(html).toContain('Студенты в этих группах');
    expect(html).toContain('Регистрации на мероприятия');
    expect(html).toContain('Подтверждённые посещения');
    expect(html).toContain('Посещаемость');
    expect(html).toContain('ИС-21');
    expect(html).toContain('Студентов: 1');
    expect(html).toContain('День открытых дверей');
    expect(html).toContain('Регистрации: 2');
    expect(html).toContain('Пришли: 1');
    expect(html).toContain('50%');
    expect(html).toContain('Анна Студентова');
  });

  it('renders an empty state when the curator has no assigned groups', () => {
    const emptyDashboard: CuratorDashboard = {
      ...dashboard,
      statistics: {
        groupCount: 0,
        studentCount: 0,
        registeredCount: 0,
        attendedCount: 0,
        attendanceRate: 0,
      },
      groups: [],
    };
    const html = renderView({
      dashboard: emptyDashboard,
      loading: false,
      error: null,
      onRetry: vi.fn(),
    });

    expect(html).toContain('За вами пока не закреплены группы');
    expect(html).toContain('>0</p>');
  });

  it('renders a loading state instead of a blank page', () => {
    const html = renderView({ dashboard: null, loading: true, error: null, onRetry: vi.fn() });

    expect(html).toContain('Загрузка данных куратора');
  });

  it('renders an error with a working retry callback', () => {
    const retry = vi.fn();
    const props = { dashboard: null, loading: false, error: 'Сервер недоступен', onRetry: retry };
    const html = renderView(props);
    const tree = CuratorDashboardView(props);
    const errorElement = findElementByType(tree, ErrorState);

    expect(html).toContain('Не удалось загрузить панель куратора');
    expect(html).toContain('Сервер недоступен');
    expect(errorElement).not.toBeNull();
    const callback = errorElement?.props.onRetry as (() => void) | undefined;
    expect(callback).toBe(retry);
    callback?.();
    expect(retry).toHaveBeenCalledOnce();
  });
});

describe('curator dashboard API', () => {
  it('requests the authenticated curator dashboard and can be called again to refresh it', async () => {
    const fetchMock = vi.fn().mockImplementation(
      () => Promise.resolve(new Response(JSON.stringify({ data: dashboard }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })),
    );
    vi.stubGlobal('fetch', fetchMock);

    const first = await getCuratorDashboard();
    const second = await getCuratorDashboard();

    expect(first).toEqual(dashboard);
    expect(second).toEqual(dashboard);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/v1/curator/dashboard',
      expect.objectContaining({ method: 'GET', credentials: 'include' }),
    );
  });
});
