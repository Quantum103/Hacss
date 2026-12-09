import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/shared/ui/card';
import { EmptyState } from '@/shared/ui/empty-state';
import { ErrorState } from '@/shared/ui/error-state';
import { Input } from '@/shared/ui/input';
import { LoadingState } from '@/shared/ui/loading-state';

function render(node: ReactNode): string {
  return renderToStaticMarkup(node);
}

describe('shared UI components', () => {
  it('renders button variants and forwards native button attributes', () => {
    const html = render(
      createElement(
        Button,
        {
          variant: 'outline',
          size: 'sm',
          type: 'submit',
          disabled: true,
          'aria-label': 'Save changes',
        },
        'Save',
      ),
    );

    expect(html).toContain('<button');
    expect(html).toContain('type="submit"');
    expect(html).toContain('disabled=""');
    expect(html).toContain('aria-label="Save changes"');
    expect(html).toContain('border-input');
    expect(html).toContain('Save');
  });

  it('renders a badge with the requested variant', () => {
    const html = render(createElement(Badge, { variant: 'destructive' }, 'Rejected'));

    expect(html).toContain('bg-destructive');
    expect(html).toContain('Rejected');
  });

  it('renders card subcomponents and their children', () => {
    const html = render(
      createElement(
        Card,
        { 'data-testid': 'event-card' },
        createElement(
          CardHeader,
          null,
          createElement(CardTitle, null, 'Campus event'),
          createElement(CardDescription, null, 'Event details'),
        ),
        createElement(CardContent, null, 'Registration is open'),
        createElement(CardFooter, null, 'More information'),
      ),
    );

    expect(html).toContain('data-testid="event-card"');
    expect(html).toContain('<h2');
    expect(html).toContain('Campus event');
    expect(html).toContain('Event details');
    expect(html).toContain('Registration is open');
    expect(html).toContain('More information');
  });

  it('renders accessible loading and empty states', () => {
    const loading = render(createElement(LoadingState, { label: 'Loading events' }));
    const empty = render(
      createElement(EmptyState, {
        title: 'No events yet',
        description: 'Approved events will appear here.',
      }),
    );

    expect(loading).toContain('role="status"');
    expect(loading).toContain('aria-live="polite"');
    expect(loading).toContain('Loading events');
    expect(empty).toContain('<h3');
    expect(empty).toContain('No events yet');
    expect(empty).toContain('Approved events will appear here.');
  });

  it('renders the error state with an optional retry action', () => {
    const withoutRetry = render(createElement(ErrorState));
    const withRetry = render(createElement(ErrorState, { onRetry: () => undefined }));

    expect(withoutRetry).toContain('Что-то пошло не так');
    expect(withoutRetry).not.toContain('Повторить');
    expect(withRetry).toContain('Повторить');
    expect(withRetry).toContain('<button');
  });

  it('forwards input type, name, required state and accessible label', () => {
    const html = render(
      createElement(Input, {
        type: 'email',
        name: 'email',
        required: true,
        'aria-label': 'Email address',
        placeholder: 'name@example.edu',
      }),
    );

    expect(html).toContain('type="email"');
    expect(html).toContain('name="email"');
    expect(html).toContain('required=""');
    expect(html).toContain('aria-label="Email address"');
    expect(html).toContain('placeholder="name@example.edu"');
  });
});
