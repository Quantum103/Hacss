import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { AdminPage } from '@/features/admin/pages/admin-page';
import { LoginPage } from '@/features/auth/pages/login-page';
import { RegisterPage } from '@/features/auth/pages/register-page';
import { HomePage } from '@/features/events/pages/home-page';
import { CuratorPage } from '@/features/curator/pages/curator-page';
import { OrganizerPage } from '@/features/organizer/pages/organizer-page';
import { StudentPage } from '@/features/student/pages/student-page';

function renderPage(page: ReactNode): string {
  return renderToStaticMarkup(
    createElement(MemoryRouter, { initialEntries: ['/'] }, page),
  );
}

describe('CAMPUS pages', () => {
  it('renders the public landing page and its registration/login links', () => {
    const html = renderPage(createElement(HomePage));

    expect(html).toContain('Твоя студенческая жизнь');
    expect(html).toContain('Больше, чем просто расписание');
    expect(html).toContain('href="/register"');
    expect(html).toContain('href="/login"');
    expect(html).toContain('Важные даты');
    expect(html).toContain('Новые впечатления');
    expect(html).toContain('Твоя активность');
  });

  it('renders the login page with a return link to the landing page', () => {
    const html = renderPage(createElement(LoginPage));

    expect(html).toContain('>Вход</h2>');
    expect(html).toContain('href="/"');
    expect(html).toContain('главную страницу');
  });

  it('renders the registration page with a link to login', () => {
    const html = renderPage(createElement(RegisterPage));

    expect(html).toContain('>Регистрация</h2>');
    expect(html).toContain('href="/login"');
    expect(html).toContain('Уже есть аккаунт?');
  });

  it('renders the student profile and registration workspace', () => {
    const html = renderPage(createElement(StudentPage));

    expect(html).toContain('Личный кабинет');
    expect(html).toContain('Мои данные');
    expect(html).toContain('Мои регистрации');
  });

  it.each([
    [OrganizerPage, 'Панель координатора'],
    [AdminPage, 'Порядок в афише начинается здесь'],
  ])('renders the %s workspace', (Page, heading) => {
    const html = renderPage(createElement(Page));

    expect(html).toContain(heading);
  });
 
  it('renders the organization assignment requirement for the coordinator workspace', () => {
    const html = renderPage(createElement(OrganizerPage));

    expect(html).toContain('Управляйте своими мероприятиями');
    expect(html).toContain('Организация не назначена. Обратитесь к администратору.');
    expect(html).toContain('До назначения недоступны управление мероприятиями');
    expect(html).not.toContain('Загружаем доступные мероприятия');
    expect(html).not.toContain('Создать мероприятие');
  });

  it('renders the curator dashboard with its loading state', () => {
    const html = renderPage(createElement(CuratorPage));

    expect(html).toContain('Панель куратора');
    expect(html).toContain('Загрузка данных куратора');
    expect(html).toContain('Обновить данные');
  });
});

