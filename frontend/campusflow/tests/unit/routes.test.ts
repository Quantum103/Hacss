import { createElement, isValidElement, type ReactElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { matchRoutes, MemoryRouter, Route, Routes } from 'react-router-dom'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useSession } from '../../src/app/data'
import { RequireRole } from '../../src/app/layout'
import { adminEventsPath, submissionFollowUp } from '../../src/app/paths'
import { createRouteDefinitions } from '../../src/app/routes'
import type { Role } from '../../src/domain/model'

vi.mock('../../src/app/data', () => ({
  accountPath: {
    student: '/student',
    curator: '/curator',
    organizer: '/organizer/events',
    admin: '/admin',
  },
  establishSession: vi.fn(),
  useSession: vi.fn(),
}))

const roles: Role[] = ['student', 'curator', 'organizer', 'admin']

const integrationRoutes: Record<Role, string[]> = {
  student: ['/student', '/student/registrations', '/student/profile'],
  curator: ['/curator'],
  organizer: [
    '/organizer/events',
    '/organizer/events/new',
    '/organizer/events/event-1/edit',
    '/organizer/events/event-1/participants',
  ],
  admin: [
    '/admin',
    '/admin/groups',
    '/admin/groups/group-1',
    '/admin/events',
    '/admin/events/event-1/participants',
    '/admin/management',
    '/admin/moderation',
    '/admin/moderation/event-1',
  ],
}

function requiredRoleAt(path: string, demoMode = false): Role | null {
  const matches = matchRoutes(createRouteDefinitions(demoMode), path) ?? []
  const guarded = matches.find(({ route }) =>
    isValidElement(route.element) && route.element.type === RequireRole)
  return guarded && isValidElement(guarded.route.element)
    ? (guarded.route.element as ReactElement<{ role: Role }>).props.role
    : null
}

function renderProtectedPage(requiredRole: Role, actualRole: Role) {
  vi.mocked(useSession).mockReturnValue({
    data: { id: 'user-1', fullName: 'Тестовый пользователь', role: actualRole },
    isPending: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  } as unknown as ReturnType<typeof useSession>)

  const page = createElement(MemoryRouter, null,
    createElement(Routes, null,
      createElement(Route, { element: createElement(RequireRole, { role: requiredRole }) },
        createElement(Route, { path: '/', element: createElement('p', null, 'protected content') }),
      ),
    ),
  )
  return renderToStaticMarkup(page)
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('маршруты и разграничение ролей CampusFlow', () => {
  it('регистрирует основные маршруты каждой роли в integration-режиме', () => {
    for (const role of roles) {
      for (const path of integrationRoutes[role]) {
        expect(requiredRoleAt(path, false), path).toBe(role)
      }
    }
  })

  it('организатор не может открыть административную модерацию', () => {
    expect(requiredRoleAt('/admin/moderation/event-1', false)).toBe('admin')
    const markup = renderProtectedPage('admin', 'organizer')
    expect(markup).toContain('Доступ ограничен')
    expect(markup).not.toContain('protected content')
  })

  it('после отправки мероприятия организатор возвращается к своим мероприятиям', () => {
    const target = submissionFollowUp('organizer', 'event-1')
    expect(target).toEqual({ to: '/organizer/events', label: 'Мои мероприятия' })
    expect(requiredRoleAt(target.to, false)).toBe('organizer')
  })

  it('после рассмотрения события администратор получает существующий список событий, а не редактор', () => {
    expect(adminEventsPath).toBe('/admin/events')
    expect(requiredRoleAt(adminEventsPath, false)).toBe('admin')
    expect(requiredRoleAt('/admin/events/event-1/edit', false)).toBeNull()
  })

  it('student и curator не получают доступ к маршрутам остальных ролей', () => {
    for (const actualRole of roles) {
      for (const requiredRole of roles) {
        const markup = renderProtectedPage(requiredRole, actualRole)
        if (actualRole === requiredRole) {
          expect(markup).toContain('protected content')
        } else {
          expect(markup).toContain('Доступ ограничен')
          expect(markup).not.toContain('protected content')
        }
      }
    }
  })

  it('сохраняет demo-маршруты и не регистрирует integration-only маршруты в demo', () => {
    expect(requiredRoleAt('/admin/ai', true)).toBe('admin')
    expect(requiredRoleAt('/admin/events/new', true)).toBe('admin')
    expect(requiredRoleAt('/admin/events/event-1/edit', true)).toBe('admin')
    expect(requiredRoleAt('/curator/students/student-1', true)).toBe('curator')
    expect(requiredRoleAt('/admin/management', true)).toBeNull()
  })

  it('неизвестный адрес попадает на маршрут NotFound', () => {
    const matches = matchRoutes(createRouteDefinitions(false), '/not-a-campusflow-route') ?? []
    expect(matches[matches.length - 1]?.route.path).toBe('*')
  })
})
