import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('@/app/providers/auth-provider', () => ({
  useOptionalAuth: vi.fn(),
}));

import { useOptionalAuth } from '@/app/providers/auth-provider';
import {
  AdminManagementPanel,
  canManageAdminDictionaries,
} from '@/features/admin/components/admin-management-panel';

const mockedAuth = vi.mocked(useOptionalAuth);

describe('admin dictionary management access and states', () => {
  afterEach(() => {
    mockedAuth.mockReset();
    vi.unstubAllGlobals();
  });

  it('allows management only for the administrator role', () => {
    expect(canManageAdminDictionaries('admin')).toBe(true);
    expect(canManageAdminDictionaries('student')).toBe(false);
    expect(canManageAdminDictionaries('organizer')).toBe(false);
    expect(canManageAdminDictionaries('curator')).toBe(false);
    expect(canManageAdminDictionaries(null)).toBe(false);
  });

  it('does not expose management UI or request data for a non-admin user', () => {
    mockedAuth.mockReturnValue({ role: 'organizer', csrfToken: null } as ReturnType<typeof useOptionalAuth>);
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const markup = renderToStaticMarkup(<AdminManagementPanel />);

    expect(markup).toContain('Недостаточно полномочий');
    expect(markup).not.toContain('Создать');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('renders the loading state while the admin dictionaries are being fetched', () => {
    mockedAuth.mockReturnValue({ role: 'admin', csrfToken: 'csrf-current' } as ReturnType<typeof useOptionalAuth>);

    const markup = renderToStaticMarkup(<AdminManagementPanel />);

    expect(markup).toContain('Загружаем справочники');
  });
});
