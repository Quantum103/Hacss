export type DateRange = { dateFrom: string; dateTo: string };

export function toRFC3339(date: Date): string {
  return date.toISOString();
}

export function getLocalDateRange(period: 'today' | 'week', now = new Date()): DateRange {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(start);

  if (period === 'today') {
    end.setHours(23, 59, 59, 999);
  } else {
    const daysSinceMonday = (start.getDay() + 6) % 7;
    start.setDate(start.getDate() - daysSinceMonday);
    end.setTime(start.getTime());
    end.setDate(end.getDate() + 6);
    end.setHours(23, 59, 59, 999);
  }

  return { dateFrom: toRFC3339(start), dateTo: toRFC3339(end) };
}

export function toDateTimeLocal(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60_000);
  return local.toISOString().slice(0, 16);
}

export function fromDateTimeLocal(value: string): string {
  const date = new Date(value);
  if (!value || Number.isNaN(date.getTime())) {
    throw new Error('Укажите корректные дату и время.');
  }
  return date.toISOString();
}

export function formatEventDate(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Дата не указана';
  return new Intl.DateTimeFormat('ru-RU', {
    dateStyle: 'long',
    timeStyle: 'short',
  }).format(date);
}

export function formatEventRange(startsAt: string, endsAt: string): string {
  const start = new Date(startsAt);
  const end = new Date(endsAt);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return 'Дата не указана';
  const date = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long' }).format(start);
  const times = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });
  return date + ' · ' + times.format(start) + '–' + times.format(end);
}
