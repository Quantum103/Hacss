import { useEffect, useState } from 'react';
import { CalendarPlus, Edit3, Send, MapPin, CalendarDays, RefreshCw, Users } from 'lucide-react';
import { ApiError } from '@/shared/api/errors';
import { useOptionalAuth } from '@/app/providers/auth-provider';
import type { CampusEvent, EventCategory, EventInput, EventStatus } from '@/shared/types/common';
import { EventForm } from '@/features/organizer/components/event-form';
import { ParticipantsDialog } from '@/features/registrations/components/participants-dialog';
import {
  createOrganizerEvent,
  getOrganizerEvent,
  listOrganizerEvents,
  submitOrganizerEvent,
  updateOrganizerEvent,
} from '@/features/organizer/api';
import { formatEventRange } from '@/features/events/date-utils';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { EmptyState } from '@/shared/ui/empty-state';
import { ErrorState } from '@/shared/ui/error-state';
import { LoadingState } from '@/shared/ui/loading-state';

const statusLabels: Record<EventStatus, string> = {
  draft: 'Черновик',
  pending: 'На модерации',
  approved: 'Одобрено',
  rejected: 'Отклонено',
};

const statusVariants: Record<EventStatus, 'default' | 'secondary' | 'destructive' | 'outline'> = {
  draft: 'secondary',
  pending: 'outline',
  approved: 'default',
  rejected: 'destructive',
};

const categoryLabels: Record<EventCategory, string> = {
  educational: 'Учебные',
  sports: 'Спортивные',
  cultural: 'Культурные',
  career: 'Карьерные',
};

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'csrf_failed') return 'Не удалось подтвердить действие. Обновите сессию и попробуйте снова.';
    if (error.code === 'invalid_event_transition') return 'Статус мероприятия изменился. Обновите список.';
    if (error.code === 'capacity_below_active_registrations') return 'Новая вместимость меньше текущего числа зарегистрированных участников.';
    return error.message;
  }
  return error instanceof Error ? error.message : 'Не удалось выполнить запрос.';
}

export function OrganizerPage() {
  const auth = useOptionalAuth();
  const csrfToken = auth?.csrfToken ?? null;
  const [events, setEvents] = useState<CampusEvent[]>([]);
  const [status, setStatus] = useState<EventStatus | ''>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CampusEvent | null>(null);
  const [formLoading, setFormLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionID, setActionID] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [participantsEvent, setParticipantsEvent] = useState<CampusEvent | null>(null);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void listOrganizerEvents({ status, page, pageSize: 10, sort: 'updatedAt', order: 'desc' }, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setEvents(result.items);
        setTotalPages(result.pagination?.totalPages ?? 1);
      })
      .catch((requestError: unknown) => {
        if (!controller.signal.aborted) setError(errorMessage(requestError));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [status, page, reload]);

  const openCreate = () => {
    setEditing(null);
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = async (eventID: string) => {
    setFormError(null);
    setFormLoading(true);
    setFormOpen(true);
    try {
      setEditing(await getOrganizerEvent(eventID));
    } catch (requestError) {
      setFormOpen(false);
      setError(errorMessage(requestError));
      setFormError(null);
    } finally {
      setFormLoading(false);
    }
  };

  const saveEvent = async (payload: EventInput) => {
    if (!csrfToken) throw new Error('CSRF-токен отсутствует. Обновите страницу и войдите снова.');
    setFormLoading(true);
    setFormError(null);
    try {
      if (editing) {
        await updateOrganizerEvent(editing.id, payload, csrfToken);
        setNotice('Изменения сохранены. Статус мероприятия определяет сервер; одобренное событие после изменения отправляется на повторную модерацию.');
      } else {
        await createOrganizerEvent(payload, csrfToken);
        setNotice('Черновик создан. Отправьте его на модерацию отдельной кнопкой, когда он будет готов.');
      }
      setFormOpen(false);
      setEditing(null);
      setPage(1);
      setReload((value) => value + 1);
    } catch (requestError) {
      const message = errorMessage(requestError);
      setFormError(message);
      throw new Error(message, { cause: requestError });
    } finally {
      setFormLoading(false);
    }
  };

  const submitEvent = async (event: CampusEvent) => {
    if (!csrfToken) {
      setError('CSRF-токен отсутствует. Обновите страницу и войдите снова.');
      return;
    }
    setActionID(event.id);
    setError(null);
    setNotice(null);
    try {
      await submitOrganizerEvent(event.id, csrfToken);
      setNotice('Мероприятие отправлено на модерацию.');
      setReload((value) => value + 1);
    } catch (requestError) {
      setError(errorMessage(requestError));
    } finally {
      setActionID(null);
    }
  };

  return (
    <section className="container py-8 sm:py-12">
      <div className="mx-auto max-w-5xl">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Badge variant="secondary" className="mb-3">Пространство организатора</Badge>
            <p className="mb-1 text-sm font-semibold text-primary">Создавай события, которые объединяют</p>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Мои мероприятия</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">Создавайте события, сохраняйте черновики и отправляйте готовые мероприятия на проверку.</p>
          </div>
          {!formOpen && (
            <Button onClick={openCreate} className="gap-2">
              <CalendarPlus className="size-4" aria-hidden="true" /> Создать мероприятие
            </Button>
          )}
        </div>

        {notice && <p className="mt-5 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm" role="status">{notice}</p>}
        {error && <div className="mt-5"><ErrorState title="Не удалось выполнить действие" description={error} onRetry={() => setReload((value) => value + 1)} /></div>}

        {formOpen && (
          <div className="mt-7">
            {formLoading && !editing ? (
              <LoadingState label="Загружаем мероприятие…" />
            ) : (
              <EventForm
                key={editing?.id ?? 'new-event'}
                event={editing}
                busy={formLoading}
                error={formError}
                onCancel={() => { setFormOpen(false); setEditing(null); setFormError(null); }}
                onSave={saveEvent}
              />
            )}
          </div>
        )}

        {!formOpen && (
          <>
            <div className="mt-7 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/70 bg-card p-4">
              <label className="flex items-center gap-3 text-sm">
                <span className="font-medium">Статус</span>
                <select value={status} onChange={(event) => { setStatus(event.target.value as EventStatus | ''); setPage(1); }} className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <option value="">Все мероприятия</option>
                  <option value="draft">Черновики</option>
                  <option value="pending">На модерации</option>
                  <option value="approved">Одобренные</option>
                  <option value="rejected">Отклонённые</option>
                </select>
              </label>
              <Button size="sm" variant="outline" onClick={() => setReload((value) => value + 1)} className="gap-2">
                <RefreshCw className="size-3.5" aria-hidden="true" /> Обновить
              </Button>
            </div>

            <div className="mt-5">
              {loading ? (
                <LoadingState label="Загружаем ваши мероприятия…" />
              ) : events.length === 0 ? (
                <EmptyState title="Мероприятий пока нет" description="Создайте первое мероприятие. Оно сохранится как черновик и не появится в публичной афише до одобрения." />
              ) : (
                <div className="space-y-3">
                  {events.map((event) => (
                    <Card key={event.id} className="border-border/70">
                      <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge variant={statusVariants[event.status]}>{statusLabels[event.status]}</Badge>
                            <span className="text-xs text-muted-foreground">{categoryLabels[event.category]}</span>
                          </div>
                          <h2 className="mt-2 text-lg font-semibold">{event.title}</h2>
                          <div className="mt-2 flex flex-col gap-1.5 text-xs text-muted-foreground sm:flex-row sm:flex-wrap sm:gap-4">
                            <span className="flex items-center gap-1.5"><CalendarDays className="size-3.5" aria-hidden="true" />{formatEventRange(event.startsAt, event.endsAt)}</span>
                            <span className="flex items-center gap-1.5"><MapPin className="size-3.5" aria-hidden="true" />{event.location}</span>
                          </div>
                          {event.status === 'rejected' && <p className="mt-2 text-xs text-destructive">Мероприятие отклонено. Исправьте данные и отправьте его повторно.</p>}
                          {event.status === 'approved' && <p className="mt-2 text-xs text-muted-foreground">Изменение данных отправит событие на повторную модерацию.</p>}
                        </div>
                        <div className="flex shrink-0 flex-wrap gap-2">
                          <Button size="sm" variant="outline" onClick={() => setParticipantsEvent(event)} disabled={actionID === event.id} className="gap-1.5">
                            <Users className="size-3.5" aria-hidden="true" /> Участники
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => void openEdit(event.id)} disabled={actionID === event.id} className="gap-1.5">
                            <Edit3 className="size-3.5" aria-hidden="true" /> Изменить
                          </Button>
                          {(event.status === 'draft' || event.status === 'rejected') && (
                            <Button size="sm" onClick={() => void submitEvent(event)} disabled={actionID === event.id} className="gap-1.5">
                              <Send className="size-3.5" aria-hidden="true" /> {actionID === event.id ? 'Отправляем…' : 'На модерацию'}
                            </Button>
                          )}
                        </div>
                      </CardContent>
                    </Card>
                  ))}
                </div>
              )}
            </div>

            {totalPages > 1 && (
              <div className="mt-6 flex items-center justify-center gap-3">
                <Button size="sm" variant="outline" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>Назад</Button>
                <span className="text-sm text-muted-foreground">{page} / {totalPages}</span>
                <Button size="sm" variant="outline" disabled={page >= totalPages || loading} onClick={() => setPage((value) => value + 1)}>Далее</Button>
              </div>
            )}
          </>
        )}
      </div>
      <ParticipantsDialog
        event={participantsEvent}
        scope="organizer"
        open={participantsEvent !== null}
        onOpenChange={(open) => { if (!open) setParticipantsEvent(null); }}
      />
    </section>
  );
}
