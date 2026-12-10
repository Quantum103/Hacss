import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, Clock3, MapPin, XCircle, CalendarDays, History, ShieldCheck, Users } from 'lucide-react';
import { ApiError } from '@/shared/api/errors';
import { useOptionalAuth } from '@/app/providers/auth-provider';
import type { CampusEvent, EventCategory, EventStatus, ModerationLog } from '@/shared/types/common';
import {
  approveAdminEvent,
  getAdminEvent,
  getModerationLogs,
  listAdminEvents,
  rejectAdminEvent,
} from '@/features/admin/api';
import { formatEventDate, formatEventRange } from '@/features/events/date-utils';
import { ParticipantsDialog } from '@/features/registrations/components/participants-dialog';
import { AdminManagementPanel } from '@/features/admin/components/admin-management-panel';
import { AdminAttendancePanel } from '@/features/admin/components/admin-attendance-panel';
import { OrganizerInvitesPanel } from '@/features/admin/components/organizer-invites-panel';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { EmptyState } from '@/shared/ui/empty-state';
import { ErrorState } from '@/shared/ui/error-state';
import { LoadingState } from '@/shared/ui/loading-state';

const statuses: Array<{ value: EventStatus; label: string }> = [
  { value: 'pending', label: 'На модерации' },
  { value: 'draft', label: 'Черновик' },
  { value: 'approved', label: 'Одобрено' },
  { value: 'rejected', label: 'Отклонено' },
];

const statusLabels: Record<EventStatus, string> = {
  draft: 'Черновик',
  pending: 'На модерации',
  approved: 'Одобрено',
  rejected: 'Отклонено',
};

const roleLabels = { student: 'Студент', organizer: 'Организатор', curator: 'Куратор', admin: 'Администратор' } as const;

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'invalid_event_transition') return 'Мероприятие уже обработано или больше не ожидает модерации. Обновите список.';
    if (error.code === 'csrf_failed') return 'Не удалось подтвердить действие. Обновите сессию и попробуйте снова.';
    return error.message;
  }
  return error instanceof Error ? error.message : 'Не удалось выполнить запрос.';
}

export function AdminPage() {
  const auth = useOptionalAuth();
  const csrfToken = auth?.csrfToken ?? null;
  const [events, setEvents] = useState<CampusEvent[]>([]);
  const [status, setStatus] = useState<EventStatus>('pending');
  const [category, setCategory] = useState<EventCategory | ''>('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [selected, setSelected] = useState<CampusEvent | null>(null);
  const [selectedID, setSelectedID] = useState<string | null>(null);
  const detailController = useRef<AbortController | null>(null);
  const [logs, setLogs] = useState<ModerationLog[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [confirmApprove, setConfirmApprove] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState('');
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [participantsOpen, setParticipantsOpen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setListError(null);
    void listAdminEvents({ status, category, page, pageSize: 10, sort: 'createdAt', order: 'asc' }, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setEvents(result.items);
        setTotalPages(result.pagination?.totalPages ?? 1);
      })
      .catch((requestError: unknown) => {
        if (!controller.signal.aborted) setListError(errorMessage(requestError));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [status, category, page, reload]);

  const openDetails = async (eventID: string) => {
    detailController.current?.abort();
    const controller = new AbortController();
    detailController.current = controller;
    setSelectedID(eventID);
    setSelected(null);
    setLogs([]);
    setDetailLoading(true);
    setDetailError(null);
    setActionError(null);
    setConfirmApprove(false);
    setRejectOpen(false);
    try {
      const [event, history] = await Promise.all([
        getAdminEvent(eventID, controller.signal),
        getModerationLogs(eventID, controller.signal),
      ]);
      if (controller.signal.aborted) return;
      setSelected(event);
      setLogs(history.items);
    } catch (requestError) {
      if (!controller.signal.aborted) setDetailError(errorMessage(requestError));
    } finally {
      if (!controller.signal.aborted) setDetailLoading(false);
    }
  };

  useEffect(() => () => detailController.current?.abort(), []);

  const refreshSelected = async (eventID: string) => {
    try {
      const [event, history] = await Promise.all([getAdminEvent(eventID), getModerationLogs(eventID)]);
      setSelected(event);
      setLogs(history.items);
    } catch (requestError) {
      setDetailError(errorMessage(requestError));
    }
  };

  const approve = async () => {
    if (!selected) return;
    if (!csrfToken) {
      setActionError('CSRF-токен отсутствует. Обновите страницу и войдите снова.');
      return;
    }
    setActionLoading(true);
    setActionError(null);
    try {
      const updated = await approveAdminEvent(selected.id, csrfToken);
      setSelected(updated);
      setNotice('Мероприятие одобрено и опубликовано в афише.');
      setConfirmApprove(false);
      setRejectOpen(false);
      setReload((value) => value + 1);
      await refreshSelected(selected.id);
    } catch (requestError) {
      setActionError(errorMessage(requestError));
    } finally {
      setActionLoading(false);
    }
  };

  const reject = async () => {
    if (!selected) return;
    if (!csrfToken) {
      setActionError('CSRF-токен отсутствует. Обновите страницу и войдите снова.');
      return;
    }
    if (!rejectReason.trim()) {
      setActionError('Укажите причину отклонения.');
      return;
    }
    setActionLoading(true);
    setActionError(null);
    try {
      const updated = await rejectAdminEvent(selected.id, rejectReason, csrfToken);
      setSelected(updated);
      setNotice('Мероприятие отклонено. Организатор увидит статус в своей панели.');
      setRejectOpen(false);
      setRejectReason('');
      setConfirmApprove(false);
      setReload((value) => value + 1);
      await refreshSelected(selected.id);
    } catch (requestError) {
      setActionError(errorMessage(requestError));
    } finally {
      setActionLoading(false);
    }
  };

  return (
    <section className="container py-8 sm:py-12">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Badge variant="secondary" className="mb-3 gap-1.5"><ShieldCheck className="size-3.5" aria-hidden="true" /> Администрирование</Badge>
            <p className="mb-1 text-sm font-semibold text-primary">Порядок в афише начинается здесь</p>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Модерация мероприятий</h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">Проверяйте материалы, принимайте решения и просматривайте историю изменений.</p>
          </div>
          <div className="flex items-center gap-2 text-xs text-muted-foreground"><Clock3 className="size-4 text-primary" aria-hidden="true" /> Очередь модерации</div>
        </div>

        <AdminAttendancePanel />
        <AdminManagementPanel />
        <OrganizerInvitesPanel />

        {notice && <p className="mt-5 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm" role="status">{notice}</p>}
        <div className="mt-7 grid gap-5 lg:grid-cols-[minmax(0,0.95fr)_minmax(0,1.05fr)]">
          <div className="min-w-0">
            <Card className="border-border/70">
              <CardContent className="grid gap-3 p-4 sm:grid-cols-2">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium text-muted-foreground">Статус</span>
                  <select value={status} onChange={(event) => { setStatus(event.target.value as EventStatus); setPage(1); }} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    {statuses.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
                  </select>
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-medium text-muted-foreground">Категория</span>
                  <select value={category} onChange={(event) => { setCategory(event.target.value as EventCategory | ''); setPage(1); }} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring">
                    <option value="">Все категории</option>
                    <option value="educational">Учебные</option>
                    <option value="sports">Спортивные</option>
                    <option value="cultural">Культурные</option>
                    <option value="career">Карьерные</option>
                  </select>
                </label>
              </CardContent>
            </Card>

            <div className="mt-4">
              {loading ? <LoadingState label="Загружаем мероприятия…" /> : listError ? (
                <ErrorState title="Не удалось загрузить список" description={listError} onRetry={() => setReload((value) => value + 1)} />
              ) : events.length === 0 ? (
                <EmptyState title="В этом списке пока пусто" description="Измените фильтры или вернитесь к очереди модерации." />
              ) : (
                <div className="space-y-3">
                  {events.map((event) => (
                    <button
                      type="button"
                      key={event.id}
                      onClick={() => void openDetails(event.id)}
                      className={'w-full rounded-2xl border p-4 text-left transition-colors hover:border-primary/40 hover:bg-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ' + (selected?.id === event.id ? 'border-primary/50 bg-primary/5' : 'border-border/70 bg-card')}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <Badge variant={event.status === 'rejected' ? 'destructive' : event.status === 'approved' ? 'default' : 'secondary'}>{statusLabels[event.status]}</Badge>
                        <span className="text-[11px] text-muted-foreground">{event.category}</span>
                      </div>
                      <h2 className="mt-3 font-semibold">{event.title}</h2>
                      <p className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground"><CalendarDays className="size-3.5" aria-hidden="true" />{formatEventRange(event.startsAt, event.endsAt)}</p>
                    </button>
                  ))}
                </div>
              )}
              {totalPages > 1 && (
                <div className="mt-4 flex items-center justify-center gap-3">
                  <Button size="sm" variant="outline" disabled={page <= 1 || loading} onClick={() => setPage((value) => value - 1)}>Назад</Button>
                  <span className="text-xs text-muted-foreground">{page} / {totalPages}</span>
                  <Button size="sm" variant="outline" disabled={page >= totalPages || loading} onClick={() => setPage((value) => value + 1)}>Далее</Button>
                </div>
              )}
            </div>
          </div>

          <div className="min-w-0">
            {detailLoading ? <Card><CardContent className="p-6"><LoadingState label="Загружаем подробности и историю…" /></CardContent></Card> : detailError ? (
              <ErrorState title="Не удалось открыть мероприятие" description={detailError} onRetry={() => selectedID && void openDetails(selectedID)} />
            ) : selected ? (
              <div className="space-y-4">
                <Card className="border-border/70">
                  <CardContent className="p-5 sm:p-6">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Badge variant={selected.status === 'rejected' ? 'destructive' : selected.status === 'approved' ? 'default' : 'secondary'}>{statusLabels[selected.status]}</Badge>
                      <span className="text-xs text-muted-foreground">ID: {selected.id}</span>
                    </div>
                    <h2 className="mt-4 text-xl font-semibold">{selected.title}</h2>
                    <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-muted-foreground">{selected.description}</p>
                    <div className="mt-5 space-y-2 border-t border-border/70 pt-4 text-sm">
                      <p className="flex items-start gap-2"><CalendarDays className="mt-0.5 size-4 text-primary" aria-hidden="true" />{formatEventRange(selected.startsAt, selected.endsAt)}</p>
                      <p className="flex items-start gap-2"><MapPin className="mt-0.5 size-4 text-primary" aria-hidden="true" />{selected.location}</p>
                      <p className="text-muted-foreground">Категория: {selected.category}</p>
                      <p className="text-muted-foreground">Вместимость: {selected.capacity === null ? 'без ограничений' : selected.capacity}</p>
                      <p className="text-muted-foreground">Создано: {formatEventDate(selected.createdAt)}</p>
                      <div className="pt-2">
                        <Button size="sm" variant="outline" onClick={() => setParticipantsOpen(true)} className="gap-1.5">
                          <Users className="size-3.5" aria-hidden="true" /> Участники
                        </Button>
                      </div>
                    </div>

                    {selected.status === 'pending' && (
                      <div className="mt-6 border-t border-border/70 pt-4">
                        {!confirmApprove && !rejectOpen && (
                          <div className="flex flex-wrap gap-2">
                            <Button onClick={() => setConfirmApprove(true)} className="gap-1.5"><CheckCircle2 className="size-4" aria-hidden="true" /> Одобрить</Button>
                            <Button variant="destructive" onClick={() => setRejectOpen(true)} className="gap-1.5"><XCircle className="size-4" aria-hidden="true" /> Отклонить</Button>
                          </div>
                        )}
                        {confirmApprove && (
                          <div className="rounded-xl border border-primary/20 bg-primary/5 p-4">
                            <p className="text-sm font-medium">Подтвердить одобрение мероприятия?</p>
                            <p className="mt-1 text-xs text-muted-foreground">После подтверждения мероприятие станет доступно в публичной афише.</p>
                            <div className="mt-3 flex gap-2">
                              <Button size="sm" onClick={() => void approve()} disabled={actionLoading}>{actionLoading ? 'Обрабатываем…' : 'Подтвердить'}</Button>
                              <Button size="sm" variant="outline" onClick={() => setConfirmApprove(false)} disabled={actionLoading}>Отмена</Button>
                            </div>
                          </div>
                        )}
                        {rejectOpen && (
                          <div className="rounded-xl border border-destructive/20 bg-destructive/5 p-4">
                            <label className="block text-sm font-medium" htmlFor="reject-reason">Причина отклонения</label>
                            <textarea id="reject-reason" required minLength={1} rows={4} value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} className="mt-2 w-full rounded-xl border border-input bg-background px-3 py-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" placeholder="Укажите, что необходимо исправить…" />
                            <div className="mt-3 flex gap-2">
                              <Button size="sm" variant="destructive" onClick={() => void reject()} disabled={actionLoading || !rejectReason.trim()}>{actionLoading ? 'Отклоняем…' : 'Подтвердить отклонение'}</Button>
                              <Button size="sm" variant="outline" onClick={() => setRejectOpen(false)} disabled={actionLoading}>Отмена</Button>
                            </div>
                          </div>
                        )}
                        {actionError && <p className="mt-3 text-sm text-destructive" role="alert">{actionError}</p>}
                      </div>
                    )}
                    {selected.status !== 'pending' && <p className="mt-5 rounded-xl bg-muted/50 px-3 py-2.5 text-xs text-muted-foreground">Модерировать можно только мероприятия со статусом «На модерации».</p>}
                  </CardContent>
                </Card>

                <Card className="border-border/70">
                  <CardContent className="p-5 sm:p-6">
                    <h3 className="flex items-center gap-2 font-semibold"><History className="size-4 text-primary" aria-hidden="true" /> История модерации</h3>
                    {logs.length === 0 ? (
                      <p className="mt-3 text-sm text-muted-foreground">Записей пока нет.</p>
                    ) : (
                      <ol className="mt-4 space-y-4">
                        {logs.map((log) => (
                          <li key={log.id} className="border-l-2 border-primary/25 pl-4">
                            <p className="text-sm font-medium">{statusLabels[log.fromStatus]} → {statusLabels[log.toStatus]}</p>
                            <p className="mt-1 text-xs text-muted-foreground">{formatEventDate(log.createdAt)} · {roleLabels[log.actorRole]}</p>
                            {log.comment && <p className="mt-2 text-sm leading-6 text-muted-foreground">{log.comment}</p>}
                          </li>
                        ))}
                      </ol>
                    )}
                  </CardContent>
                </Card>
              </div>
            ) : (
              <Card className="border-dashed border-border/80">
                <CardContent className="p-8"><EmptyState title="Выберите мероприятие" description="Подробная информация, действия и журнал модерации появятся здесь." /></CardContent>
              </Card>
            )}
          </div>
        </div>
      </div>
      <ParticipantsDialog
        event={selected}
        scope="admin"
        open={participantsOpen && selected !== null}
        onOpenChange={setParticipantsOpen}
      />
    </section>
  );
}
