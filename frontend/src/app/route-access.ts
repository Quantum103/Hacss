import type { UserRole } from '@/shared/types/common';

export type ProtectedRouteDecision =
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'login' }
  | { kind: 'allow' }
  | { kind: 'redirect'; to: string };

export function getRoleHomePath(role: UserRole): string {
  switch (role) {
    case 'student':
      return '/student';
    case 'organizer':
      return '/organizer';
    case 'curator':
      return '/curator';
    case 'admin':
      return '/admin';
    default:
      return '/';
  }
}

export function resolveProtectedRoute(
  isLoading: boolean,
  authError: string | null,
  currentRole: UserRole | null,
  requiredRole: UserRole,
): ProtectedRouteDecision {
  if (isLoading) return { kind: 'loading' };
  if (!currentRole && authError) return { kind: 'error' };
  if (!currentRole) return { kind: 'login' };
  if (currentRole !== requiredRole) return { kind: 'redirect', to: getRoleHomePath(currentRole) };
  return { kind: 'allow' };
}
