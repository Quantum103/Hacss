import { useEffect, useState } from 'react';
import { Building2, CalendarDays, CalendarPlus, Clock3, Edit3, Eye, MapPin, RefreshCw, Send, Users } from 'lucide-react';
import { useOptionalAuth } from '@/app/providers/auth-provider';
import { ApiError } from '@/shared/api/errors';
import type { CampusEvent, EventCategory, EventInput, EventStatus } from '@/shared/types/common';
import { EventForm } from '@/features/organizer/components/event-form';
import {
  createOrganizerEvent,
  getOrganizerEvent,
  listOrganizerEvents,
  submitOrganizerEvent,
  updateOrganizerEvent,
} from '@/features/organizer/api';
import { ParticipantsDialog } from '@/features/registrations/components/participants-dialog';
import { formatEventDate, formatEventRange } from '@/features/events/date-utils';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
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
    if (error.code === 'not_found') return 'Мероприятие не найдено или у вас нет доступа к нему.';
    return error.message;
  }
  return error instanceof Error ? error.message : 'Не удалось выполнить запрос.';
}

// The existing Backend role `organizer` powers the coordinator workspace; its role ID is unchanged.
export function OrganizerPage() {
  const auth = useOptionalAuth();
  const csrfToken = auth?.csrfToken ?? null;
  const organizationID = auth?.user?.organizationId ?? null;
  const [events, setEvents] = useState<CampusEvent[]>([]);
  const [status, setStatus] = useState<EventStatus | ''>('');
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<CampusEvent | null>(null);
  const [formLoading, setFormLoading] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [actionID, setActionID] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [participantsEvent, setParticipantsEvent] = useState<CampusEvent | null>(null);
  const [detailsID, setDetailsID] = useState<string | null>(null);
  const [details, setDetails] = useState<CampusEvent | null>(null);
  const [detailsLoading, setDetailsLoading] = useState(false);
  const [detailsError, setDetailsError] = useState<string | null>(null);
  const [detailsReload, setDetailsReload] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    if (!organizationID) {
      setEvents([]);
      setTotalPages(1);
      setListError(null);
      setLoading(false);
      return () => controller.abort();
    }

    setLoading(true);
    setListError(null);
    void listOrganizerEvents({ status, page, pageSize: 10, sort: 'updatedAt', order: 'desc' }, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setEvents(result.items);
        setTotalPages(result.pagination?.totalPages ?? 1);
      })
      .catch((requestError: unknown) => {
        if (!controller.signal.aborted) {
          setEvents([]);
          setListError(errorMessage(requestError));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [organizationID, status, page, reload]);

  useEffect(() => {
    if (!detailsID) return;
    const controller = new AbortController();
    setDetailsLoading(true);
    setDetailsError(null);
    void getOrganizerEvent(detailsID, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setDetails(result);
      })
      .catch((requestError: unknown) => {
        if (!controller.signal.aborted) setDetailsError(errorMessage(requestError));
      })
      .finally(() => {
        if (!controller.signal.aborted) setDetailsLoading(false);
      });
    return () => controller.abort();
  }, [detailsID, detailsReload]);

  const openCreate = () => {
    if (!organizationID) return;
    setEditing(null);
    setFormError(null);
    setFormOpen(true);
  };

  const openEdit = async (eventID: string) => {
    if (!organizationID) return;
    setFormError(null);
    setEditing(null);
    setFormLoading(true);
    setFormOpen(true);
    try {
      setEditing(await getOrganizerEvent(eventID));
    } catch (requestError) {
      setFormOpen(false);
      setListError(errorMessage(requestError));
    } finally {
      setFormLoading(false);
    }
  };

  const openDetails = (eventID: string) => {
    setDetails(null);
    setDetailsLoading(true);
    setDetailsError(null);
    setDetailsID(eventID);
  };

  const saveEvent = async (payload: EventInput) => {
    if (!organizationID) throw new Error('Организация не назначена. Обратитесь к администратору.');
    if (!csrfToken) throw new Error('CSRF-токен отсутствует. Обновите страницу и войдите снова.');
    if (formLoading) return;
    setFormLoading(true);
    setFormError(null);
    setActionError(null);
    try {
      if (editing) {
        await updateOrganizerEvent(editing.id, payload, csrfToken);
        setNotice('Изменения сохранены. Статус мероприятия определяет сервер; изменение одобренного мероприятия отправляет его на повторную модерацию.');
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
    if (!organizationID || !csrfToken || actionID !== null) {
      if (!organizationID) setActionError('Организация не назначена. Обратитесь к администратору.');
      else if (!csrfToken) setActionError('CSRF-токен отсутствует. Обновите страницу и войдите снова.');
      return;
    }
    setActionID(event.id);
    setActionError(null);
    setNotice(null);
    try {
      await submitOrganizerEvent(event.id, csrfToken);
      setNotice('Мероприятие отправлено на модерацию.');
      setReload((value) => value + 1);
    } catch (requestError) {
      setActionError(errorMessage(requestError));
    } finally {
      setActionID(null);
    }
  };

  const closeDetails = (open: boolean) => {
    if (!open) {
      setDetailsID(null);
      setDetails(null);
      setDetailsError(null);
    }
  };

  return (
    <section className="container py-8 sm:py-12">
      <div className="mx-auto max-w-5xl">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Badge variant="secondary" className="mb-3">Рабочее пространство</Badge>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Панель координатора</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Управляйте своими мероприятиями, проверяйте их статусы и работайте со списками участников.
            </p>
          </div>
          {organizationID && !formOpen && (
            <Button onClick={openCreate} disabled={loading || formLoading || actionID !== null} className="gap-2">
              <CalendarPlus className="size-4" aria-hidden="true" /> Создать мероприятие
            </Button>
          )}
        </div>

        <Card className="mt-6 border-border/70">
          <CardContent className="flex flex-col gap-3 p-5 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0">
              <p className="font-semibold">{auth?.user?.fullName ?? 'Учётная запись координатора'}</p>
              {auth?.user?.email && <p className="mt-0.5 text-sm text-muted-foreground">{auth.user.email}</p>}
              <p className="mt-2 text-sm text-muted-foreground">
                {organizationID
                  ? 'Привязка к организации подтверждена администратором.'
                  : 'Организация не назначена. Обратитесь к администратору.'}
              </p>
            </div>
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Building2 className="size-4 text-primary" aria-hidden="true" />
              {organizationID ? 'Организация назначена' : 'Нет организации'}
            </div>
          </CardContent>
        </Card>
        <p className="mt-3 text-xs text-muted-foreground">
          Список ниже содержит мероприятия, которыми ваша учётная запись имеет право управлять.
        </p>

        {notice && <p className="mt-5 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm" role="status">{notice}</p>}
        {actionError && (
          <div className="mt-5 rounded-xl border border-destructive/20 bg-destructive/5 px-4 py-3" role="alert">
            <p className="text-sm text-destructive">{actionError}</p>
            <Button size="sm" variant="outline" className="mt-3" onClick={() => setReload((value) => value + 1)}>
              Обновить список
            </Button>
          </div>
        )}

        {!organizationID && (
          <div className="mt-7 rounded-2xl border border-destructive/20 bg-destructive/5 p-5" role="alert">
            <h2 className="font-semibold">Организация не назначена</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Администратор должен назначить вашей учётной записи организацию. До назначения недоступны управление мероприятиями и списками участников.
            </p>
          </div>
        )}

        {formOpen && organizationID && (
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

        {!formOpen && organizationID && (
          <>
            <div className="mt-7 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/70 bg-card p-4">
              <label className="flex items-center gap-3 text-sm">
                <span className="font-medium">Статус</span>
                <select
                  value={status}
                  disabled={loading || actionID !== null}
                  onChange={(event) => { setStatus(event.target.value as EventStatus | ''); setPage(1); }}
                  className="h-10 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <option value="">Все мероприятия</option>
                  <option value="draft">Черновики</option>
                  <option value="pending">На модерации</option>
                  <option value="approved">Одобренные</option>
                  <option value="rejected">Отклонённые</option>
                </select>
              </label>
              <Button size="sm" variant="outline" onClick={() => setReload((value) => value + 1)} disabled={loading || actionID !== null} className="gap-2">
                <RefreshCw className="size-3.5" aria-hidden="true" /> Обновить
              </Button>
            </div>

            <div className="mt-5">
              {loading ? (
                <LoadingState label="Загружаем доступные мероприятия…" />
              ) : listError ? (
                <ErrorState title="Не удалось загрузить мероприятия" description={listError} onRetry={() => setReload((value) => value + 1)} />
              ) : events.length === 0 ? (
                <EmptyState
                  title={status ? 'Мероприятий с таким статусом нет' : 'Мероприятий пока нет'}
                  description={status
                    ? 'Выберите другой статус или обновите список.'
                    : 'Создайте первое мероприятие. Оно сохранится как черновик и не появится в публичной афише до одобрения.'}
                />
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
                            <span className="flex items-center gap-1.5"><Users className="size-3.5" aria-hidden="true" />{event.capacity === null ? 'Без лимита участников' : 'Лимит: ' + event.capacity}</span>
                          </div>
                          {event.status === 'rejected' && <p className="mt-2 text-xs text-destructive">Мероприятие отклонено. Исправьте данные и отправьте его повторно.</p>}
                          {event.status === 'approved' && <p className="mt-2 text-xs text-muted-foreground">Изменение данных отправит событие на повторную модерацию.</p>}
                          <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                            <Clock3 className="size-3.5" aria-hidden="true" /> Обновлено: {formatEventDate(event.updatedAt)}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-wrap gap-2">
                          <Button size="sm" variant="outline" onClick={() => openDetails(event.id)} disabled={actionID === event.id || formLoading} className="gap-1.5">
                            <Eye className="size-3.5" aria-hidden="true" /> Подробнее
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => setParticipantsEvent(event)} disabled={actionID === event.id || formLoading} className="gap-1.5">
                            <Users className="size-3.5" aria-hidden="true" /> Участники
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => void openEdit(event.id)} disabled={actionID !== null || formLoading} className="gap-1.5">
                            <Edit3 className="size-3.5" aria-hidden="true" /> Изменить
                          </Button>
                          {(event.status === 'draft' || event.status === 'rejected') && (
                            <Button size="sm" onClick={() => void submitEvent(event)} disabled={actionID !== null || formLoading} className="gap-1.5">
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

            {!loading && !listError && totalPages > 1 && (
              <div className="mt-6 flex items-center justify-center gap-3">
                <Button size="sm" variant="outline" disabled={page <= 1 || loading || actionID !== null} onClick={() => setPage((value) => value - 1)}>Назад</Button>
                <span className="text-sm text-muted-foreground">{page} / {totalPages}</span>
                <Button size="sm" variant="outline" disabled={page >= totalPages || loading || actionID !== null} onClick={() => setPage((value) => value + 1)}>Далее</Button>
              </div>
            )}
          </>
        )}
      </div>

      <Dialog open={detailsID !== null} onOpenChange={closeDetails}>
        <DialogContent className="max-h-[88vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Информация о мероприятии</DialogTitle>
            <DialogDescription>Подробности мероприятия, доступного вашей учётной записи.</DialogDescription>
          </DialogHeader>
          {detailsLoading ? (
            <LoadingState label="Загружаем информацию…" />
          ) : detailsError ? (
            <ErrorState title="Не удалось загрузить мероприятие" description={detailsError} onRetry={() => setDetailsReload((value) => value + 1)} />
          ) : details ? (
            <div className="space-y-5">
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant={statusVariants[details.status]}>{statusLabels[details.status]}</Badge>
                <span className="text-xs text-muted-foreground">{categoryLabels[details.category]}</span>
              </div>
              <div>
                <h3 className="text-xl font-semibold">{details.title}</h3>
                <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">{details.description}</p>
              </div>
              <dl className="grid gap-3 rounded-xl border border-border/70 p-4 text-sm sm:grid-cols-2">
                <div><dt className="text-muted-foreground">Место</dt><dd className="mt-1 font-medium">{details.location}</dd></div>
                <div><dt className="text-muted-foreground">Даты</dt><dd className="mt-1 font-medium">{formatEventRange(details.startsAt, details.endsAt)}</dd></div>
                <div><dt className="text-muted-foreground">Вместимость</dt><dd className="mt-1 font-medium">{details.capacity === null ? 'Без ограничения' : details.capacity}</dd></div>
                <div><dt className="text-muted-foreground">Создано</dt><dd className="mt-1 font-medium">{formatEventDate(details.createdAt)}</dd></div>
                <div><dt className="text-muted-foreground">Последнее изменение</dt><dd className="mt-1 font-medium">{formatEventDate(details.updatedAt)}</dd></div>
              </dl>
              <DialogFooter>
                <Button variant="outline" onClick={() => closeDetails(false)}>Закрыть</Button>
                <Button onClick={() => { const eventID = details.id; closeDetails(false); void openEdit(eventID); }}>Изменить мероприятие</Button>
              </DialogFooter>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <ParticipantsDialog
        event={participantsEvent}
        scope="organizer"
        open={participantsEvent !== null}
        onOpenChange={(open) => { if (!open) setParticipantsEvent(null); }}
      />
    </section>
  );
}
