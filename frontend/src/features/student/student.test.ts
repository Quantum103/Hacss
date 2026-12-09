import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { StudentPage } from '@/features/student/pages/student-page';

describe('student registration workspace', () => {
  it('renders the registration history and filters', () => {
    const html = renderToStaticMarkup(createElement(StudentPage));
    expect(html).toContain('Мои регистрации');
    expect(html).toContain('Активные');
    expect(html).toContain('Отменённые');
    expect(html).toContain('Все регистрации');
    expect(html).toContain('Загрузка регистраций');
  });
});
