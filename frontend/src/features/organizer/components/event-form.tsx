import { useRef, useState, type FormEvent } from 'react';
import { CalendarClock, Save } from 'lucide-react';
import type { CampusEvent, EventCategory, EventInput } from '@/shared/types/common';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Card, CardContent } from '@/shared/ui/card';
import { fromDateTimeLocal, toDateTimeLocal } from '@/features/events/date-utils';

type FormValues = {
  title: string;
  description: string;
  category: EventCategory;
  location: string;
  startsAt: string;
  endsAt: string;
  capacity: string;
};

type EventFormProps = {
  event?: CampusEvent | null;
  busy?: boolean;
  error?: string | null;
  onCancel: () => void;
  onSave: (payload: EventInput) => Promise<void>;
};

function initialValues(event?: CampusEvent | null): FormValues {
  return {
    title: event?.title ?? '',
    description: event?.description ?? '',
    category: event?.category ?? 'educational',
    location: event?.location ?? '',
    startsAt: toDateTimeLocal(event?.startsAt),
    endsAt: toDateTimeLocal(event?.endsAt),
    capacity: event?.capacity === null || event?.capacity === undefined ? '' : String(event.capacity),
  };
}

export function EventForm({ event, busy = false, error, onCancel, onSave }: EventFormProps) {
  const [values, setValues] = useState<FormValues>(() => initialValues(event));
  const [validationError, setValidationError] = useState<string | null>(null);
  const submissionInProgress = useRef(false);

  const update = <K extends keyof FormValues>(key: K, value: FormValues[K]) => {
    setValues((current) => ({ ...current, [key]: value }));
    setValidationError(null);
  };

  const handleSubmit = async (submitEvent: FormEvent<HTMLFormElement>) => {
    submitEvent.preventDefault();
    if (busy || submissionInProgress.current) return;
    submissionInProgress.current = true;
    setValidationError(null);
    try {
      const capacity = values.capacity.trim() === '' ? null : Number(values.capacity);
      if (capacity !== null && (!Number.isInteger(capacity) || capacity < 1)) {
        setValidationError('Вместимость должна быть положительным целым числом.');
        return;
      }
      const startsAt = fromDateTimeLocal(values.startsAt);
      const endsAt = fromDateTimeLocal(values.endsAt);
      if (new Date(endsAt) <= new Date(startsAt)) {
        setValidationError('Время окончания должно быть позже времени начала.');
        return;
      }
      await onSave({
        title: values.title.trim(),
        description: values.description.trim(),
        category: values.category,
        location: values.location.trim(),
        startsAt,
        endsAt,
        capacity,
      });
    } catch (submitError) {
      setValidationError(submitError instanceof Error ? submitError.message : 'Проверьте введённые данные.');
    } finally {
      submissionInProgress.current = false;
    }
  };

  return (
    <Card className="border-primary/20 shadow-soft">
      <CardContent className="p-5 sm:p-7">
        <div className="mb-6 flex items-start gap-3">
          <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-primary/10 text-primary">
            <CalendarClock className="size-5" aria-hidden="true" />
          </div>
          <div>
            <h2 className="text-xl font-semibold">{event ? 'Редактировать мероприятие' : 'Новое мероприятие'}</h2>
            <p className="mt-1 text-sm text-muted-foreground">Сохранение создаёт или обновляет мероприятие. Статус и отправка на модерацию контролируются отдельными действиями сервера.</p>
          </div>
        </div>

        <form className="space-y-5" onSubmit={(submitEvent) => void handleSubmit(submitEvent)} aria-busy={busy}>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block sm:col-span-2">
              <span className="mb-1.5 block text-sm font-medium">Название</span>
              <Input required minLength={1} maxLength={160} value={values.title} onChange={(event) => update('title', event.target.value)} placeholder="Например, День открытых дверей" />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium">Категория</span>
              <select required value={values.category} onChange={(event) => update('category', event.target.value as EventCategory)} className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <option value="educational">Учебные</option>
                <option value="sports">Спортивные</option>
                <option value="cultural">Культурные</option>
                <option value="career">Карьерные</option>
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium">Место проведения</span>
              <Input required maxLength={255} value={values.location} onChange={(event) => update('location', event.target.value)} placeholder="Корпус, аудитория или адрес" />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium">Дата и время начала</span>
              <Input required type="datetime-local" value={values.startsAt} onChange={(event) => update('startsAt', event.target.value)} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium">Дата и время окончания</span>
              <Input required type="datetime-local" value={values.endsAt} onChange={(event) => update('endsAt', event.target.value)} />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-sm font-medium">Вместимость</span>
              <Input type="number" min={1} step={1} value={values.capacity} onChange={(event) => update('capacity', event.target.value)} placeholder="Не ограничена" />
              <span className="mt-1 block text-xs text-muted-foreground">Оставьте пустым, если лимита нет.</span>
            </label>
            <label className="block sm:col-span-2">
              <span className="mb-1.5 block text-sm font-medium">Описание</span>
              <textarea required minLength={1} maxLength={10000} rows={6} value={values.description} onChange={(event) => update('description', event.target.value)} placeholder="Расскажите, что ждёт участников…" className="w-full resize-y rounded-xl border border-input bg-background px-3.5 py-3 text-sm leading-6 shadow-sm outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring" />
            </label>
          </div>

          {(validationError || error) && (
            <p className="rounded-xl border border-destructive/20 bg-destructive/5 px-3.5 py-3 text-sm text-destructive" role="alert">{validationError ?? error}</p>
          )}

          <div className="flex flex-col-reverse gap-2 border-t border-border/70 pt-4 sm:flex-row sm:justify-end">
            <Button type="button" variant="outline" onClick={onCancel} disabled={busy}>Отмена</Button>
            <Button type="submit" disabled={busy} className="gap-2">
              <Save className="size-4" aria-hidden="true" /> {busy ? 'Сохраняем…' : 'Сохранить'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
