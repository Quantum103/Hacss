import { createBrowserRouter } from 'react-router';
import { PublicLayout } from '@/app/layouts/public-layout';
import { WorkspacePlaceholder } from '@/app/layouts/workspace-placeholder';
import { ProtectedRoute, GuestOnlyRoute } from '@/app/protected-route';
import { AdminPage } from '@/features/admin/pages/admin-page';
import { LoginPage } from '@/features/auth/pages/login-page';
import { RegisterPage } from '@/features/auth/pages/register-page';
import { OrganizerInviteRegisterPage } from '@/features/auth/pages/organizer-invite-register-page';
import { EventDetailPage } from '@/features/events/pages/event-detail-page';
import { HomePage } from '@/features/events/pages/home-page';
import { OrganizerPage } from '@/features/organizer/pages/organizer-page';
import { StudentPage } from '@/features/student/pages/student-page';
import { ErrorState } from '@/shared/ui/error-state';

export const router = createBrowserRouter([
  {
    path: '/',
    element: <PublicLayout />,
    errorElement: (
      <main className="container flex min-h-screen items-center justify-center py-16">
        <ErrorState
          title="Не удалось открыть страницу"
          description="Произошла непредвиденная ошибка. Попробуйте обновить страницу."
        />
      </main>
    ),
    children: [
      { index: true, element: <HomePage /> },
      { path: 'events/:eventID', element: <EventDetailPage /> },
      {
        element: <GuestOnlyRoute />,
        children: [
          { path: 'login', element: <LoginPage /> },
          { path: 'register', element: <RegisterPage /> },
          { path: 'organizer/register', element: <OrganizerInviteRegisterPage /> },
        ],
      },
      {
        element: <ProtectedRoute role="student" />,
        children: [{ path: 'student', element: <StudentPage /> }],
      },
      {
        element: <ProtectedRoute role="organizer" />,
        children: [{ path: 'organizer', element: <OrganizerPage /> }],
      },
      {
        element: <ProtectedRoute role="curator" />,
        children: [{
          path: 'curator',
          element: (
            <WorkspacePlaceholder
              eyebrow="Куратор"
              title="Статистика учебных групп"
              description="Здесь будет доступна статистика только назначенных администратором учебных групп."
            />
          ),
        }],
      },
      {
        element: <ProtectedRoute role="admin" />,
        children: [{ path: 'admin', element: <AdminPage /> }],
      },
    ],
  },
]);
