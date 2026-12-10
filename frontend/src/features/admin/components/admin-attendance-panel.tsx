import { useEffect, useState } from 'react';
import { ApiError } from '@/shared/api/errors';
import {
  getAdminAttendanceDashboard,
  type AdminAttendanceDashboard,
} from '@/features/admin/api';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { EmptyState } from '@/shared/ui/empty-state';
import { ErrorState } from '@/shared/ui/error-state';
import { LoadingState } from '@/shared/ui/loading-state';

function attendanceErrorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return error instanceof Error ? error.message : 'Не удалось загрузить статистику посещаемости.';
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('ru-RU');
}

function formatPercent(value: number): string {
  return `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(value)}%`;
}

type AdminAttendanceViewProps = {
  dashboard: AdminAttendanceDashboard | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
};

export function AdminAttendanceView({
  dashboard,
  loading,
  error,
  onRetry,
}: AdminAttendanceViewProps) {
  return (
    <section className="mt-8 space-y-4" aria-labelledby="admin-attendance-heading">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Badge variant="secondary" className="mb-2">Вся система</Badge>
          <h2 id="admin-attendance-heading" className="text-2xl font-semibold tracking-tight">
            Статистика посещаемости
          </h2>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">
            Сводные данные по всем студентам и всем учебным группам, без ограничения по куратору или организатору.
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={onRetry} disabled={loading}>
          Обновить статистику
        </Button>
      </div>

      {loading ? (
        <Card className="border-border/70">
          <CardContent className="p-6"><LoadingState label="Загружаем общую статистику…" /></CardContent>
        </Card>
      ) : error ? (
        <ErrorState
          title="Не удалось загрузить статистику посещаемости"
          description={error}
          onRetry={onRetry}
        />
      ) : !dashboard ? (
        <ErrorState
          title="Статистика не получена"
          description="Сервер не вернул данные. Попробуйте загрузить статистику ещё раз."
          onRetry={onRetry}
        />
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Card className="border-border/70">
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Учебные группы</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{dashboard.statistics.groupCount}</p>
              </CardContent>
            </Card>
            <Card className="border-border/70">
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Все студенты</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{dashboard.statistics.studentCount}</p>
              </CardContent>
            </Card>
            <Card className="border-border/70">
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Регистрации</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{dashboard.statistics.registeredCount}</p>
              </CardContent>
            </Card>
            <Card className="border-border/70">
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Пришли</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{dashboard.statistics.attendedCount}</p>
              </CardContent>
            </Card>
            <Card className="border-border/70">
              <CardContent className="p-4">
                <p className="text-xs text-muted-foreground">Посещаемость</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">{formatPercent(dashboard.statistics.attendanceRate)}</p>
              </CardContent>
            </Card>
          </div>

          <p className="text-xs leading-5 text-muted-foreground">
            Учитываются действующие регистрации на завершённые одобренные мероприятия. Отменённые регистрации,
            будущие и неодобренные мероприятия исключены. Посещение берётся из подтверждения студента после мероприятия.
            При отсутствии регистраций процент равен 0%.
          </p>

          <Card className="border-border/70">
            <CardContent className="p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-semibold">Все мероприятия</h3>
                <Badge variant="secondary">{dashboard.events.length}</Badge>
              </div>
              {dashboard.events.length === 0 ? (
                <p className="mt-3 text-sm text-muted-foreground">
                  Пока нет завершённых одобренных мероприятий с действующими регистрациями студентов.
                </p>
              ) : (
                <ul className="mt-3 divide-y divide-border/70">
                  {dashboard.events.map((event) => (
                    <li key={event.eventId} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <p className="text-sm font-medium">{event.eventTitle}</p>
                        <p className="text-xs text-muted-foreground">{formatDate(event.eventStartsAt)}</p>
                      </div>
                      <p className="text-sm text-muted-foreground">
                        Записались: {event.registeredCount} · Пришли: {event.attendedCount} · {formatPercent(event.attendanceRate)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>

          <div>
            <h3 className="text-xl font-semibold">Посещаемость по группам</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              В списке отображаются все группы из реестра, в том числе пока без студентов.
            </p>
          </div>

          {dashboard.groups.length === 0 ? (
            <EmptyState
              title="Учебных групп пока нет"
              description="Когда группы появятся в реестре, их статистика будет отображаться здесь."
            />
          ) : (
            <div className="space-y-3">
              {dashboard.groups.map((group) => (
                <Card key={group.id} className="border-border/70">
                  <CardContent className="p-5 sm:p-6">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div>
                        <h4 className="font-semibold">{group.name}</h4>
                        <p className="mt-1 text-xs text-muted-foreground">Студентов: {group.studentCount}</p>
                      </div>
                      <p className="text-sm text-muted-foreground">
                        Записались: {group.registeredCount} · Пришли: {group.attendedCount} · {formatPercent(group.attendanceRate)}
                      </p>
                    </div>
                    {group.events.length === 0 ? (
                      <p className="mt-4 text-sm text-muted-foreground">
                        У группы пока нет регистраций на завершённые мероприятия.
                      </p>
                    ) : (
                      <ul className="mt-4 divide-y divide-border/70 border-t border-border/70">
                        {group.events.map((event) => (
                          <li key={event.eventId} className="flex flex-col gap-1 py-3 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                            <div>
                              <p className="text-sm font-medium">{event.eventTitle}</p>
                              <p className="text-xs text-muted-foreground">{formatDate(event.eventStartsAt)}</p>
                            </div>
                            <p className="text-sm text-muted-foreground">
                              Записались: {event.registeredCount} · Пришли: {event.attendedCount} · {formatPercent(event.attendanceRate)}
                            </p>
                          </li>
                        ))}
                      </ul>
                    )}
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
}

export function AdminAttendancePanel() {
  const [dashboard, setDashboard] = useState<AdminAttendanceDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    void getAdminAttendanceDashboard(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setDashboard(result);
      })
      .catch((requestError: unknown) => {
        if (!controller.signal.aborted) setError(attendanceErrorMessage(requestError));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [reload]);

  const retry = () => setReload((value) => value + 1);

  return (
    <AdminAttendanceView
      dashboard={dashboard}
      loading={loading}
      error={error}
      onRetry={retry}
    />
  );
}
