import { useEffect, useState } from 'react';
import { Users, UsersRound } from 'lucide-react';
import { ApiError } from '@/shared/api/errors';
import { getCuratorDashboard, type CuratorDashboard } from '@/features/curator/api';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { EmptyState } from '@/shared/ui/empty-state';
import { ErrorState } from '@/shared/ui/error-state';
import { LoadingState } from '@/shared/ui/loading-state';

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  return error instanceof Error ? error.message : 'Не удалось загрузить данные куратора.';
}

function formatDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('ru-RU');
}

function formatPercent(value: number): string {
  return `${new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 }).format(value)}%`;
}

type CuratorDashboardViewProps = {
  dashboard: CuratorDashboard | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
};

export function CuratorDashboardView({
  dashboard,
  loading,
  error,
  onRetry,
}: CuratorDashboardViewProps) {
  return (
    <section className="container py-8 sm:py-12">
      <div className="mx-auto max-w-5xl">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <Badge variant="secondary" className="mb-3">Рабочее пространство</Badge>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Панель куратора</h1>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">
              Данные и статистика только по закреплённым за вами учебным группам.
            </p>
          </div>
          <Button size="sm" variant="outline" onClick={onRetry} disabled={loading}>
            Обновить данные
          </Button>
        </div>

        {loading ? (
          <div className="mt-6">
            <LoadingState label="Загрузка данных куратора…" />
          </div>
        ) : error ? (
          <div className="mt-6">
            <ErrorState
              title="Не удалось загрузить панель куратора"
              description={error}
              onRetry={onRetry}
            />
          </div>
        ) : !dashboard ? (
          <div className="mt-6">
            <ErrorState
              title="Данные не получены"
              description="Сервер не вернул данные панели куратора. Попробуйте загрузить их ещё раз."
              onRetry={onRetry}
            />
          </div>
        ) : (
          <>
            <Card className="mt-6 border-border/70">
              <CardContent className="flex flex-col gap-1 p-5 sm:p-6">
                <h2 className="font-semibold">{dashboard.curator.fullName}</h2>
                {dashboard.curator.email && <p className="text-sm text-muted-foreground">{dashboard.curator.email}</p>}
                <p className="text-xs text-muted-foreground">
                  Аккаунт создан: {formatDate(dashboard.curator.createdAt)}
                </p>
              </CardContent>
            </Card>

            <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Card className="border-border/70">
                <CardContent className="flex items-center gap-3 p-5">
                  <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted">
                    <UsersRound className="size-5 text-primary" aria-hidden="true" />
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">Закреплённые группы</p>
                    <p className="text-2xl font-semibold tabular-nums">{dashboard.statistics.groupCount}</p>
                  </div>
                </CardContent>
              </Card>
              <Card className="border-border/70">
                <CardContent className="flex items-center gap-3 p-5">
                  <div className="grid size-10 shrink-0 place-items-center rounded-lg bg-muted">
                    <Users className="size-5 text-primary" aria-hidden="true" />
                  </div>
                  <div>
                    <p className="text-sm text-muted-foreground">Студенты в этих группах</p>
                    <p className="text-2xl font-semibold tabular-nums">{dashboard.statistics.studentCount}</p>
                  </div>
                </CardContent>
              </Card>
              <Card className="border-border/70">
                <CardContent className="p-5">
                  <p className="text-sm text-muted-foreground">Регистрации на мероприятия</p>
                  <p className="text-2xl font-semibold tabular-nums">{dashboard.statistics.registeredCount}</p>
                </CardContent>
              </Card>
              <Card className="border-border/70">
                <CardContent className="p-5">
                  <p className="text-sm text-muted-foreground">Подтверждённые посещения</p>
                  <p className="text-2xl font-semibold tabular-nums">{dashboard.statistics.attendedCount}</p>
                </CardContent>
              </Card>
              <Card className="border-border/70">
                <CardContent className="p-5">
                  <p className="text-sm text-muted-foreground">Посещаемость</p>
                  <p className="text-2xl font-semibold tabular-nums">{formatPercent(dashboard.statistics.attendanceRate)}</p>
                </CardContent>
              </Card>
            </div>

            <p className="mt-4 text-xs leading-5 text-muted-foreground">
              В расчёт входят только завершённые одобренные мероприятия и действующие регистрации.
              Посещение учитывается по отметкам, которые студенты подтверждают после мероприятия.
              Отменённые регистрации не учитываются.
            </p>

            <div className="mt-8">
              <h2 className="text-xl font-semibold">Мои группы</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Состав групп формируется по назначениям администратора.
              </p>
            </div>

            {dashboard.groups.length === 0 ? (
              <div className="mt-4">
                <EmptyState
                  title="За вами пока не закреплены группы"
                  description="Когда администратор назначит вам группу, она появится здесь."
                />
              </div>
            ) : (
              <div className="mt-4 space-y-3">
                {dashboard.groups.map((group) => (
                  <Card key={group.id} className="border-border/70">
                    <CardContent className="p-5 sm:p-6">
                      <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between">
                        <h3 className="font-semibold">{group.name}</h3>
                        <span className="text-sm text-muted-foreground">
                          Студентов: {group.studentCount}
                        </span>
                      </div>

                      <div className="mt-3 rounded-md bg-muted/50 p-3 text-sm">
                        <span className="font-medium">Регистрации: {group.registeredCount}</span>
                        <span className="mx-2 text-muted-foreground">·</span>
                        <span className="font-medium">Пришли: {group.attendedCount}</span>
                        <span className="mx-2 text-muted-foreground">·</span>
                        <span className="font-medium">Посещаемость: {formatPercent(group.attendanceRate)}</span>
                      </div>

                      <div className="mt-4">
                        <h4 className="text-sm font-semibold">Посещаемость по мероприятиям</h4>
                        {group.events.length === 0 ? (
                          <p className="mt-2 text-sm text-muted-foreground">
                            Пока нет завершённых мероприятий с регистрациями этой группы.
                          </p>
                        ) : (
                          <ul className="mt-2 divide-y divide-border/70">
                            {group.events.map((event) => (
                              <li key={event.eventId} className="flex flex-col gap-1 py-3 first:pt-0 sm:flex-row sm:items-center sm:justify-between">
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
                      </div>

                      <div className="mt-5 border-t border-border/70 pt-4">
                        <h4 className="text-sm font-semibold">Студенты</h4>
                        {group.students.length === 0 ? (
                          <p className="mt-2 text-sm text-muted-foreground">В этой группе пока нет студентов.</p>
                        ) : (
                          <ul className="mt-2 divide-y divide-border/70">
                            {group.students.map((student) => (
                              <li key={student.id} className="flex flex-col gap-1 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                                <span className="text-sm font-medium">{student.fullName}</span>
                                <span className="text-xs text-muted-foreground">
                                  В системе с {formatDate(student.createdAt)}
                                </span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}

export function CuratorPage() {
  const [dashboard, setDashboard] = useState<CuratorDashboard | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);

    void getCuratorDashboard(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setDashboard(result);
      })
      .catch((requestError: unknown) => {
        if (!controller.signal.aborted) setError(errorMessage(requestError));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [reload]);

  const retry = () => setReload((value) => value + 1);

  return (
    <CuratorDashboardView
      dashboard={dashboard}
      loading={loading}
      error={error}
      onRetry={retry}
    />
  );
}
