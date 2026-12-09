import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useOptionalAuth } from '@/app/providers/auth-provider';
import { StudentPage, getRegistrationEmptyState } from '@/features/student/pages/student-page';
import type { User } from '@/shared/types/common';

vi.mock('@/app/providers/auth-provider', () => ({
  useOptionalAuth: vi.fn(),
}));

const mockedAuth = vi.mocked(useOptionalAuth);
const student: User = {
  id: 'student-1',
  email: 'student@example.edu',
  fullName: 'Иван Иванов',
  group: 'ИС-21',
  groupId: 'group-1',
  role: 'student',
  createdAt: '2026-12-01T10:00:00Z',
};

function renderStudentPage() {
  return renderToStaticMarkup(createElement(
    MemoryRouter,
    null,
    createElement(StudentPage),
  ));
}

describe('student workspace', () => {
  afterEach(() => mockedAuth.mockReset());

  it('renders the student profile using only fields from the authenticated User DTO', () => {
    mockedAuth.mockReturnValue({
      user: student,
      role: 'student',
      csrfToken: 'csrf-current',
    } as ReturnType<typeof useOptionalAuth>);

    const html = renderStudentPage();

    expect(html).toContain('Личный кабинет');
    expect(html).toContain('Мои данные');
    expect(html).toContain('Иван Иванов');
    expect(html).toContain('student@example.edu');
    expect(html).toContain('ИС-21');
    expect(html).toContain('В системе с');
    expect(html).toContain('Открыть афишу мероприятий');
    expect(html).toContain('Мои регистрации');
  });

  it('renders an explicit fallback when the profile has no registered group', () => {
    mockedAuth.mockReturnValue({
      user: { ...student, group: null },
      role: 'student',
      csrfToken: 'csrf-current',
    } as ReturnType<typeof useOptionalAuth>);

    expect(renderStudentPage()).toContain('Не указана');
  });

  it('renders the loading state for the own-registration list', () => {
    mockedAuth.mockReturnValue({
      user: student,
      role: 'student',
      csrfToken: 'csrf-current',
    } as ReturnType<typeof useOptionalAuth>);

    expect(renderStudentPage()).toContain('Загрузка регистраций');
  });

  it.each([
    ['active', 'Активных регистраций пока нет'],
    ['cancelled', 'История отмен пуста'],
    ['', 'Регистраций пока нет'],
  ] as const)('provides an explicit empty-list state for status=%s', (status, title) => {
    expect(getRegistrationEmptyState(status).title).toBe(title);
    expect(getRegistrationEmptyState(status).description).not.toBe('');
  });
});
