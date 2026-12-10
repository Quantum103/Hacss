import { describe, expect, it } from 'vitest';
import { getRoleHomePath, resolveProtectedRoute } from '@/app/route-access';

describe('role landing pages', () => {
  it.each([
    ['student', '/student'],
    ['organizer', '/organizer'],
    ['curator', '/curator'],
    ['admin', '/admin'],
  ] as const)('maps %s to %s', (role, path) => {
    expect(getRoleHomePath(role)).toBe(path);
  });
});

const roleHomes = [
  ['student', '/student'],
  ['organizer', '/organizer'],
  ['curator', '/curator'],
  ['admin', '/admin'],
] as const;

describe('complete four-role workspace matrix', () => {
  it.each(roleHomes)('allows only %s to open its protected workspace', (requiredRole) => {
    for (const [currentRole] of roleHomes) {
      const decision = resolveProtectedRoute(false, null, currentRole, requiredRole);
      if (currentRole === requiredRole) {
        expect(decision).toEqual({ kind: 'allow' });
      } else {
        expect(decision).toEqual({
          kind: 'redirect',
          to: getRoleHomePath(currentRole),
        });
      }
    }
  });
});

describe('protected route decisions', () => {
  it('waits for session initialization before rendering or redirecting', () => {
    expect(resolveProtectedRoute(true, null, null, 'student')).toEqual({ kind: 'loading' });
  });

  it('shows a retryable error instead of treating a network failure as guest', () => {
    expect(resolveProtectedRoute(false, 'Backend unavailable', null, 'student')).toEqual({ kind: 'error' });
  });

  it('redirects a guest to login', () => {
    expect(resolveProtectedRoute(false, null, null, 'student')).toEqual({ kind: 'login' });
  });

  it('allows only the matching role', () => {
    expect(resolveProtectedRoute(false, null, 'student', 'student')).toEqual({ kind: 'allow' });
  });

  it.each([
    ['organizer', '/organizer'],
    ['curator', '/curator'],
    ['admin', '/admin'],
  ] as const)('denies the student workspace to %s users', (role, homePath) => {
    expect(resolveProtectedRoute(false, null, role, 'student')).toEqual({
      kind: 'redirect',
      to: homePath,
    });
  });
});

 
describe('curator route access', () => {
  it.each([
    ['student', '/student'],
    ['organizer', '/organizer'],
    ['admin', '/admin'],
  ] as const)('redirects %s away from the curator workspace', (role, homePath) => {
    expect(resolveProtectedRoute(false, null, role, 'curator')).toEqual({
      kind: 'redirect',
      to: homePath,
    });
  });
});


describe('coordinator route access', () => {
  it('allows the existing organizer role to open the coordinator workspace', () => {
    expect(resolveProtectedRoute(false, null, 'organizer', 'organizer')).toEqual({ kind: 'allow' });
  });

  it.each([
    ['student', '/student'],
    ['curator', '/curator'],
    ['admin', '/admin'],
  ] as const)('redirects %s away from the coordinator workspace', (role, homePath) => {
    expect(resolveProtectedRoute(false, null, role, 'organizer')).toEqual({
      kind: 'redirect',
      to: homePath,
    });
  });
});
