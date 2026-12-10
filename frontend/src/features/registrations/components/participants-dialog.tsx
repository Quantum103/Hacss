import { useEffect, useRef, useState } from 'react';
import { Download, Users } from 'lucide-react';
import { ApiError } from '@/shared/api/errors';
import type { CampusEvent, RegistrationParticipant, RegistrationStatus } from '@/shared/types/common';
import {
  downloadEventParticipantsCsv,
  listEventParticipants,
  type ParticipantScope,
} from '@/features/registrations/api';
import { formatEventDate } from '@/features/events/date-utils';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { EmptyState } from '@/shared/ui/empty-state';
import { ErrorState } from '@/shared/ui/error-state';
import { LoadingState } from '@/shared/ui/loading-state';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';

type ParticipantsDialogProps = {
  event: Pick<CampusEvent, 'id' | 'title'> | null;
  scope: ParticipantScope;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

const statusLabel: Record<RegistrationStatus, string> = {
  active: 'Активна',
  cancelled: 'Отменена',
};

function errorMessage(error: unknown): string {
  if (error instanceof ApiError && error.code === 'not_found') {
    return 'Мероприятие не найдено или у вас нет доступа к его участникам.';
  }
  return error instanceof Error ? error.message : 'Не удалось загрузить список участников.';
}

function ParticipantCard({ participant }: { participant: RegistrationParticipant }) {
  return (
    <Card className="border-border/70">
      <CardContent className="space-y-2.5 p-4">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate font-semibold">{participant.student.fullName}</p>
            <p className="mt-0.5 break-all text-xs text-muted-foreground">{participant.student.email}</p>
          </div>
          <Badge variant={participant.status === 'active' ? 'default' : 'secondary'}>
            {statusLabel[participant.status]}
          </Badge>
        </div>
        <div className="grid grid-cols-2 gap-3 border-t border-border/70 pt-3 text-xs">
          <div>
            <p className="text-muted-foreground">Группа</p>
            <p className="mt-1 font-medium">{participant.student.group || 'Не указана'}</p>
          </div>
          <div>
            <p className="text-muted-foreground">Дата регистрации</p>
            <p className="mt-1 font-medium">{formatEventDate(participant.createdAt)}</p>
          </div>
          {participant.cancelledAt && (
            <div className="col-span-2">
              <p className="text-muted-foreground">Дата отмены</p>
              <p className="mt-1 font-medium">{formatEventDate(participant.cancelledAt)}</p>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export function ParticipantsDialog({
  event,
  scope,
  open,
  onOpenChange,
}: ParticipantsDialogProps) {
  const [status, setStatus] = useState<RegistrationStatus>('active');
  const [page, setPage] = useState(1);
  const [participants, setParticipants] = useState<RegistrationParticipant[]>([]);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState<string | null>(null);
  const [downloadNotice, setDownloadNotice] = useState<string | null>(null);
  const downloadInProgress = useRef(false);
  const eventID = event?.id;

  useEffect(() => {
    if (!open) return;
    setStatus('active');
    setPage(1);
    setDownloadError(null);
    setDownloadNotice(null);
  }, [open, eventID]);

  useEffect(() => {
    if (!open || !eventID) return;
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void listEventParticipants(scope, eventID, {
      status,
      page,
      pageSize: 10,
      order: 'asc',
    }, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setParticipants(result.items);
        setTotalPages(result.pagination?.totalPages ?? 0);
      })
      .catch((requestError: unknown) => {
        if (!controller.signal.aborted) {
          setParticipants([]);
          setError(errorMessage(requestError));
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [open, eventID, scope, status, page, reload]);

  const changeStatus = (next: RegistrationStatus) => {
    setStatus(next);
    setPage(1);
    setDownloadError(null);
    setDownloadNotice(null);
  };

  const downloadCsv = async () => {
    if (!event || downloadInProgress.current) return;
    downloadInProgress.current = true;
    setDownloading(true);
    setDownloadError(null);
    setDownloadNotice(null);
    try {
      const filename = await downloadEventParticipantsCsv(scope, event.id, status);
      setDownloadNotice('Файл ' + filename + ' подготовлен к скачиванию.');
    } catch (requestError) {
      setDownloadError(errorMessage(requestError));
    } finally {
      downloadInProgress.current = false;
      setDownloading(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[88vh] max-w-4xl overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 pr-7">
            <Users className="size-5 text-primary" aria-hidden="true" />
            Участники мероприятия
          </DialogTitle>
          <DialogDescription>{event?.title ?? 'Мероприятие'}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-3 border-y border-border/70 py-4 sm:flex-row sm:items-center sm:justify-between">
          <label className="flex items-center gap-3 text-sm">
            <span className="font-medium">Статус</span>
            <select
              value={status}
              disabled={loading || downloading}
              onChange={(change) => changeStatus(change.target.value as RegistrationStatus)}
              className="h-10 min-w-36 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-60"
            >
              <option value="active">Активные</option>
              <option value="cancelled">Отменённые</option>
            </select>
          </label>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="outline" onClick={() => setReload((value) => value + 1)} disabled={loading || downloading || !event} className="gap-2">
              Обновить список
            </Button>
            <Button size="sm" variant="outline" onClick={() => void downloadCsv()} disabled={downloading || !event} className="gap-2">
              <Download className="size-4" aria-hidden="true" />
              {downloading ? 'Готовим CSV…' : 'Скачать CSV'}
            </Button>
          </div>
        </div>

        {downloadError && <p className="text-sm text-destructive" role="alert">{downloadError}</p>}
        {downloadNotice && <p className="text-sm text-primary" role="status">{downloadNotice}</p>}

        {loading ? (
          <LoadingState label="Загружаем участников…" />
        ) : error ? (
          <ErrorState title="Не удалось загрузить участников" description={error} onRetry={() => setReload((value) => value + 1)} />
        ) : participants.length === 0 ? (
          <EmptyState
            title={status === 'active' ? 'Активных участников пока нет' : 'Отменённых регистраций пока нет'}
            description="Измените фильтр статуса или проверьте список позже."
          />
        ) : (
          <>
            <div className="space-y-3 md:hidden">
              {participants.map((participant) => (
                <ParticipantCard key={participant.id} participant={participant} />
              ))}
            </div>
            <div className="hidden overflow-x-auto rounded-xl border border-border/70 md:block">
              <table className="w-full min-w-[680px] text-left text-sm">
                <thead className="bg-muted/50 text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-3 font-medium">Студент</th>
                    <th className="px-4 py-3 font-medium">Группа</th>
                    <th className="px-4 py-3 font-medium">Дата регистрации</th>
                    <th className="px-4 py-3 font-medium">Статус</th>
                    <th className="px-4 py-3 font-medium">Дата отмены</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70">
                  {participants.map((participant) => (
                    <tr key={participant.id}>
                      <td className="max-w-64 px-4 py-3">
                        <p className="truncate font-medium">{participant.student.fullName}</p>
                        <p className="truncate text-xs text-muted-foreground">{participant.student.email}</p>
                      </td>
                      <td className="px-4 py-3">{participant.student.group || 'Не указана'}</td>
                      <td className="px-4 py-3 text-muted-foreground">{formatEventDate(participant.createdAt)}</td>
                      <td className="px-4 py-3">
                        <Badge variant={participant.status === 'active' ? 'default' : 'secondary'}>
                          {statusLabel[participant.status]}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{participant.cancelledAt ? formatEventDate(participant.cancelledAt) : '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {totalPages > 1 && (
              <div className="flex items-center justify-center gap-3 pt-1">
                <Button size="sm" variant="outline" disabled={page <= 1 || loading || downloading} onClick={() => setPage((value) => value - 1)}>Назад</Button>
                <span className="text-sm text-muted-foreground">{page} / {totalPages}</span>
                <Button size="sm" variant="outline" disabled={page >= totalPages || loading || downloading} onClick={() => setPage((value) => value + 1)}>Далее</Button>
              </div>
            )}
          </>
        )}

        <div className="flex justify-end border-t border-border/70 pt-3">
          <Button size="sm" variant="outline" onClick={() => onOpenChange(false)}>Закрыть</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
