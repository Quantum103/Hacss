import { Navigate, Outlet } from 'react-router';
import { getRoleHomePath, resolveProtectedRoute } from '@/app/route-access';
import { useAuth } from '@/app/providers/auth-provider';
import type { UserRole } from '@/shared/types/common';
import { ErrorState } from '@/shared/ui/error-state';
import { LoadingState } from '@/shared/ui/loading-state';

export function ProtectedRoute({ role }: { role: UserRole }) {
  const { role: currentRole, isLoading, authError, refreshUser } = useAuth();
  const decision = resolveProtectedRoute(isLoading, authError, currentRole, role);

  switch (decision.kind) {
    case 'loading':
      return <main className="container flex min-h-[65vh] items-center justify-center"><LoadingState label="Проверяем сессию…" /></main>;
    case 'error':
      return (
        <main className="container flex min-h-[65vh] items-center justify-center py-10">
          <div className="w-full max-w-lg">
            <ErrorState
              title="Не удалось проверить сессию"
              description={authError ?? 'Сервер временно недоступен. Повторите попытку.'}
              onRetry={() => void refreshUser()}
            />
          </div>
        </main>
      );
    case 'login':
      return <Navigate to="/login" replace />;
    case 'redirect':
      return <Navigate to={decision.to} replace />;
    case 'allow':
      return <Outlet />;
    default:
      return null;
  }
}

export function GuestOnlyRoute() {
  const { user, isLoading, authError, refreshUser } = useAuth();

  if (isLoading) {
    return <main className="container flex min-h-[65vh] items-center justify-center"><LoadingState label="Проверяем сессию…" /></main>;
  }
  if (!user && authError) {
    return (
      <main className="container flex min-h-[65vh] items-center justify-center py-10">
        <div className="w-full max-w-lg">
          <ErrorState
            title="Не удалось проверить сессию"
            description={authError}
            onRetry={() => void refreshUser()}
          />
        </div>
      </main>
    );
  }
  if (user) return <Navigate to={getRoleHomePath(user.role)} replace />;
  return <Outlet />;
}
