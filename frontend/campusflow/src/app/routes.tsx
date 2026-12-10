import { Navigate, useLocation, type RouteObject } from 'react-router-dom'
import { Loading } from '../components/ui'
import { Forbidden, Layout, NotFound, RequireRole, RouteFailure, Workspace } from './layout'
import { boardPath, isLegacyBoardUrl } from './paths'

export function createRouteDefinitions(mockMode: boolean): RouteObject[] {
  return [{
  path: '/',
  Component: Layout,
  ErrorBoundary: RouteFailure,
  HydrateFallback: () => <main className="container page-space"><Loading kind="hero" /></main>,
  children: [
    {
      index: true,
      lazy: async () => {
        const { ActivityDrum } = await import('../features/home/ActivityDrum')
        return {
          Component: function HomeRoute() {
            const { search, hash } = useLocation()
            return isLegacyBoardUrl(search, hash)
              ? <Navigate to={{ pathname: boardPath, search, hash }} replace />
              : <ActivityDrum />
          },
        }
      },
    },
    { path: boardPath, lazy: async () => ({ Component: (await import('../features/events/Board')).Board }) },
    { path: 'events/:id', lazy: async () => ({ Component: (await import('../features/events/Detail')).EventDetails }) },
    { path: 'login', lazy: async () => ({ Component: (await import('../features/auth/Auth')).Login }) },
    { path: 'register', lazy: async () => ({ Component: (await import('../features/auth/Auth')).Register }) },
    ...(!mockMode ? [{ path: 'organizer/register', lazy: async () => ({ Component: (await import('../features/auth/OrganizerInviteRegister')).OrganizerInviteRegister }) }] : []),
    {
      path: 'student', element: <RequireRole role="student" />, children: [{
        element: <Workspace role="student" />, children: [
          { index: true, lazy: async () => ({ Component: (await import('../features/student/Student')).StudentHome }) },
          { path: 'registrations', lazy: async () => ({ Component: (await import('../features/student/Student')).StudentRegistrations }) },
          { path: 'profile', lazy: async () => ({ Component: (await import('../features/student/Student')).StudentProfile }) },
        ],
      }],
    },
    {
      path: 'curator', element: <RequireRole role="curator" />, children: [{
        element: <Workspace role="curator" />, children: [
          { index: true, lazy: async () => ({ Component: (await import('../features/analytics/Dashboards')).CuratorHome }) },
          { path: 'groups/:groupId/students/:studentId', lazy: async () => mockMode
            ? ({ Component: (await import('../features/analytics/Dashboards')).CuratorStudent })
            : ({ Component: (await import('../features/analytics/StudentDetails')).CuratorStudentDetails }) },
          { path: 'students/:studentId', lazy: async () => mockMode
            ? ({ Component: (await import('../features/analytics/Dashboards')).CuratorStudent })
            : ({ Component: (await import('../features/analytics/StudentDetails')).CuratorStudentDetails }) },
        ],
      }],
    },
    {
      path: 'organizer', element: <RequireRole role="organizer" />, children: [{
        element: <Workspace role="organizer" />, children: [
          { index: true, element: <Navigate to="/organizer/events" replace /> },
          ...(!mockMode ? [{ path: 'qwen', lazy: async () => ({ Component: (await import('../features/admin/ReviewReports')).ReviewReports }) }] : []),
          { path: 'events', lazy: async () => ({ Component: (await import('../features/admin/Events')).AdminEvents }) },
          { path: 'events/new', lazy: async () => ({ Component: (await import('../features/admin/Events')).AdminEditor }) },
          { path: 'events/:id/edit', lazy: async () => ({ Component: (await import('../features/admin/Events')).AdminEditor }) },
          { path: 'events/:id/participants', lazy: async () => ({ Component: (await import('../features/admin/Participants')).EventParticipants }) },
        ],
      }],
    },
    {
      path: 'admin', element: <RequireRole role="admin" />, children: [{
        element: <Workspace role="admin" />, children: [
          { index: true, lazy: async () => ({ Component: (await import('../features/analytics/Dashboards')).AdminHome }) },
          { path: 'groups', lazy: async () => ({ Component: (await import('../features/analytics/Dashboards')).AdminGroups }) },
          { path: 'groups/:groupId', lazy: async () => ({ Component: (await import('../features/analytics/Dashboards')).AdminGroup }) },
          { path: 'groups/:groupId/students/:studentId', lazy: async () => mockMode
            ? ({ Component: (await import('../features/analytics/Dashboards')).AdminStudent })
            : ({ Component: (await import('../features/analytics/StudentDetails')).AdminStudentDetails }) },
          { path: 'events', lazy: async () => ({ Component: (await import('../features/admin/Events')).AdminEvents }) },
          ...(!mockMode ? [{ path: 'management', lazy: async () => ({ Component: (await import('../features/admin/Management')).AdminManagement }) }] : []),
          { path: 'events/new', lazy: async () => ({ Component: (await import('../features/admin/Events')).AdminEditor }) },
          ...(mockMode ? [
            { path: 'events/:id/edit', lazy: async () => ({ Component: (await import('../features/admin/Events')).AdminEditor }) },

          ] : []),
          ...(!mockMode ? [{ path: 'qwen', lazy: async () => ({ Component: (await import('../features/admin/ReviewReports')).ReviewReports }) }] : []),
          { path: 'ai', lazy: async () => mockMode
            ? ({ Component: (await import('../features/admin/AI')).AdminAI })
            : ({ Component: (await import('../features/admin/AI.live')).AdminAILive }) },
          { path: 'events/:id/participants', lazy: async () => ({ Component: (await import('../features/admin/Participants')).EventParticipants }) },
          { path: 'moderation', lazy: async () => ({ Component: (await import('../features/admin/Moderation')).ModerationQueue }) },
          { path: 'moderation/:id', lazy: async () => ({ Component: (await import('../features/admin/Moderation')).ModerationDetail }) },
        ],
      }],
    },
    { path: '403', Component: Forbidden },
    { path: '*', Component: NotFound },
  ],
  },
  ]
}
