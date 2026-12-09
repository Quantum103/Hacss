import { useEffect, useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { CalendarDays, MapPin, Star } from 'lucide-react';
import { ApiError } from '@/shared/api/errors';
import type { RegistrationStatus, StudentRegistration } from '@/shared/types/common';
import {
  cancelMyEventRegistration,
  listMyRegistrations,
  markMyEventAttendance,
  submitMyEventReview,
} from '@/features/registrations/api';
import { formatEventDate, formatEventRange } from '@/features/events/date-utils';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/shared/ui/dialog';
import { EmptyState } from '@/shared/ui/empty-state';
import { ErrorState } from '@/shared/ui/error-state';
import { Skeleton } from '@/shared/ui/skeleton';
import { useOptionalAuth } from '@/app/providers/auth-provider';

const statusLabels: Record<RegistrationStatus, string> = {
  active: 'Активна',
  cancelled: 'Отменена',
};

export function getRegistrationEmptyState(status: RegistrationStatus | ''): { title: string; description: string } {
  if (status === 'active') {
    return {
      title: 'Активных регистраций пока нет',
      description: 'Откройте афишу и выберите мероприятие, в котором хотите принять участие.',
    };
  }
  if (status === 'cancelled') {
    return {
      title: 'История отмен пуста',
      description: 'Здесь появятся записи после регистрации на мероприятия.',
    };
  }
  return {
    title: 'Регистраций пока нет',
    description: 'Здесь появятся записи после регистрации на мероприятия.',
  };
}

function errorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'registration_not_found') return 'Активная регистрация уже отсутствует. Обновите список.';
    if (error.code === 'event_not_available') return 'Отменить регистрацию больше нельзя: мероприятие уже началось.';
    if (error.code === 'event_not_finished') return 'Подтвердить посещение можно только после окончания мероприятия.';
    if (error.code === 'attendance_required') return 'Сначала подтвердите, что вы присутствовали на мероприятии.';
    if (error.code === 'review_already_submitted') return 'Отзыв на это мероприятие уже сохранён.';
    if (error.code === 'csrf_failed') return 'Не удалось подтвердить отмену. Обновите сессию и повторите попытку.';
    return error.message;
  }
  return error instanceof Error ? error.message : 'Не удалось выполнить запрос.';
}

function RegistrationSkeleton() {
  return (
    <div className="space-y-3" aria-label="Загрузка регистраций">
      {[0, 1, 2].map((item) => (
        <Card key={item} className="border-border/70">
          <CardContent className="space-y-3 p-5">
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-4 w-1/2" />
            <Skeleton className="h-9 w-32" />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

type AttendanceFeedbackProps = {
  registration: StudentRegistration;
  csrfToken: string | null;
  onChanged: () => void;
};

function AttendanceFeedback({ registration, csrfToken, onChanged }: AttendanceFeedbackProps) {
  const [attendanceMarked, setAttendanceMarked] = useState(false);
  const [markingAttendance, setMarkingAttendance] = useState(false);
  const [attendanceError, setAttendanceError] = useState<string | null>(null);
  const [rating, setRating] = useState(0);
  const [advantages, setAdvantages] = useState('');
  const [disadvantages, setDisadvantages] = useState('');
  const [wishes, setWishes] = useState('');
  const [savingReview, setSavingReview] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [reviewSubmitted, setReviewSubmitted] = useState(registration.reviewSubmitted);

  const eventHasEnded = Date.parse(registration.event.endsAt) <= Date.now();
  const attended = registration.attended || attendanceMarked;

  useEffect(() => {
    setReviewSubmitted(registration.reviewSubmitted);
  }, [registration.reviewSubmitted]);

  if (registration.status !== 'active' || !eventHasEnded) return null;

  const confirmAttendance = async () => {
    if (!csrfToken || markingAttendance) return;
    setMarkingAttendance(true);
    setAttendanceError(null);
    try {
      await markMyEventAttendance(registration.eventId, csrfToken);
      setAttendanceMarked(true);
      onChanged();
    } catch (requestError) {
      setAttendanceError(errorMessage(requestError));
    } finally {
      setMarkingAttendance(false);
    }
  };

  const saveReview = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!csrfToken || savingReview || rating < 1 || rating > 5) return;
    setSavingReview(true);
    setReviewError(null);
    try {
      await submitMyEventReview(registration.eventId, {
        rating,
        advantages,
        disadvantages,
        wishes,
      }, csrfToken);
      setReviewSubmitted(true);
      onChanged();
    } catch (requestError) {
      setReviewError(errorMessage(requestError));
    } finally {
      setSavingReview(false);
    }
  };

  return (
    <div className="mt-4 rounded-xl border border-border/70 bg-muted/20 p-4">
      {!attended ? (
        <div>
          <p className="text-sm font-medium">Вы были на этом мероприятии?</p>
          <p className="mt-1 text-xs text-muted-foreground">Подтвердите посещение, чтобы оставить отзыв.</p>
          <Button type="button" size="sm" className="mt-3" onClick={() => void confirmAttendance()} disabled={!csrfToken || markingAttendance}>
            {markingAttendance ? 'Сохраняем…' : 'Я присутствовал'}
          </Button>
          {attendanceError && <p className="mt-2 text-sm text-destructive" role="alert">{attendanceError}</p>}
        </div>
      ) : reviewSubmitted ? (
        <p className="text-sm font-medium text-foreground" role="status">Посещение отмечено. Ваш отзыв сохранён.</p>
      ) : (
        <form className="space-y-4" onSubmit={(event) => void saveReview(event)}>
          <div>
            <p className="text-sm font-medium">Оцените мероприятие</p>
            <div className="mt-2 flex items-center gap-1" role="group" aria-label="Оценка от 1 до 5 звёзд">
              {[1, 2, 3, 4, 5].map((value) => (
                <button
                  key={value}
                  type="button"
                  className="rounded-md p-1 transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  onClick={() => setRating(value)}
                  aria-label={value + ' из 5 звёзд'}
                  aria-pressed={rating === value}
                  disabled={savingReview}
                >
                  <Star className={'size-6 ' + (value <= rating ? 'fill-amber-400 text-amber-400' : 'text-muted-foreground')} aria-hidden="true" />
                </button>
              ))}
              <span className="ml-2 text-xs text-muted-foreground">{rating > 0 ? rating + ' из 5' : 'Выберите оценку'}</span>
            </div>
          </div>

          <label className="block text-sm font-medium">
            Преимущества
            <textarea
              className="mt-1.5 min-h-20 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm font-normal outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
              rows={3}
              maxLength={5000}
              placeholder="Что вам понравилось?"
              value={advantages}
              onChange={(event) => setAdvantages(event.target.value)}
              disabled={savingReview}
            />
          </label>
          <label className="block text-sm font-medium">
            Минусы
            <textarea
              className="mt-1.5 min-h-20 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm font-normal outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
              rows={3}
              maxLength={5000}
              placeholder="Что можно было бы улучшить?"
              value={disadvantages}
              onChange={(event) => setDisadvantages(event.target.value)}
              disabled={savingReview}
            />
          </label>
          <label className="block text-sm font-medium">
            Пожелания
            <textarea
              className="mt-1.5 min-h-20 w-full rounded-xl border border-input bg-background px-3 py-2 text-sm font-normal outline-none transition focus-visible:ring-2 focus-visible:ring-ring"
              rows={3}
              maxLength={5000}
              placeholder="Ваши идеи и пожелания"
              value={wishes}
              onChange={(event) => setWishes(event.target.value)}
              disabled={savingReview}
            />
          </label>
          <p className="text-xs text-muted-foreground">Текстовые поля необязательны. Можно оставить их пустыми и отправить только оценку.</p>
          {reviewError && <p className="text-sm text-destructive" role="alert">{reviewError}</p>}
          <Button type="submit" size="sm" disabled={!csrfToken || savingReview || rating === 0}>
            {savingReview ? 'Сохраняем отзыв…' : 'Отправить отзыв'}
          </Button>
        </form>
      )}
    </div>
  );
}

export function StudentPage() {
  const auth = useOptionalAuth();
  const csrfToken = auth?.csrfToken ?? null;
  const [registrations, setRegistrations] = useState<StudentRegistration[]>([]);
  const [status, setStatus] = useState<RegistrationStatus | ''>('active');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [selected, setSelected] = useState<StudentRegistration | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void listMyRegistrations({ status, page, pageSize: 10, order: 'desc' }, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        setRegistrations(result.items);
        setTotalPages(result.pagination?.totalPages ?? 0);
      })
      .catch((requestError: unknown) => {
        if (!controller.signal.aborted) setError(errorMessage(requestError));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [status, page, reload]);

  const changeStatus = (next: RegistrationStatus | '') => {
    setStatus(next);
    setPage(1);
    setNotice(null);
    setError(null);
  };

  const cancelRegistration = async () => {
    if (!selected || !csrfToken || cancelling) return;
    setCancelling(true);
    setCancelError(null);
    try {
      await cancelMyEventRegistration(selected.eventId, csrfToken);
      setSelected(null);
      setNotice('Регистрация на мероприятие отменена. Запись сохранена в истории.');
      setPage(1);
      setReload((value) => value + 1);
    } catch (requestError) {
      setCancelError(errorMessage(requestError));
    } finally {
      setCancelling(false);
    }
  };

  return (
    <section className="container py-8 sm:py-12">
      <div className="mx-auto max-w-5xl">
        <Badge variant="secondary" className="mb-3">Личный кабинет студента</Badge>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Личный кабинет</h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground">
              Ваш профиль и регистрации на мероприятия.
            </p>
          </div>
          <Button asChild>
            <Link to="/">Открыть афишу мероприятий</Link>
          </Button>
        </div>

        <Card className="mt-6 border-border/70">
          <CardContent className="p-5">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
              <div>
                <h2 className="text-lg font-semibold">Мои данные</h2>
                <p className="mt-1 text-sm text-muted-foreground">Информация из вашей учётной записи.</p>
              </div>
              <Badge variant="secondary" className="w-fit">Студент</Badge>
            </div>
            {auth?.user ? (
              <dl className="mt-5 grid gap-4 sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-medium text-muted-foreground">ФИО</dt>
                  <dd className="mt-1 break-words text-sm font-medium">{auth.user.fullName}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-muted-foreground">Электронная почта</dt>
                  <dd className="mt-1 break-all text-sm font-medium">{auth.user.email}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-muted-foreground">Учебная группа</dt>
                  <dd className="mt-1 text-sm font-medium">{auth.user.group ?? 'Не указана'}</dd>
                </div>
                <div>
                  <dt className="text-xs font-medium text-muted-foreground">В системе с</dt>
                  <dd className="mt-1 text-sm font-medium">{formatEventDate(auth.user.createdAt)}</dd>
                </div>
              </dl>
            ) : (
              <p className="mt-4 text-sm text-muted-foreground">Данные профиля пока недоступны.</p>
            )}
          </CardContent>
        </Card>

        <div className="mt-8 border-t border-border/70 pt-6">
          <h2 className="text-xl font-semibold">Мои регистрации</h2>
          <p className="mt-1 text-sm text-muted-foreground">Активные записи и история отмен.</p>
        </div>

        <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-border/70 bg-card p-4 sm:flex-row sm:items-center sm:justify-between">
          <label className="flex items-center gap-3 text-sm">
            <span className="font-medium">Показать</span>
            <select
              value={status}
              onChange={(change) => changeStatus(change.target.value as RegistrationStatus | '')}
              className="h-10 min-w-40 rounded-lg border border-input bg-background px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="active">Активные</option>
              <option value="cancelled">Отменённые</option>
              <option value="">Все регистрации</option>
            </select>
          </label>
          <Button size="sm" variant="outline" onClick={() => setReload((value) => value + 1)} disabled={loading}>
            Обновить список
          </Button>
        </div>

        {notice && <p className="mt-4 rounded-xl border border-primary/20 bg-primary/5 px-4 py-3 text-sm" role="status">{notice}</p>}
        {error ? (
          <div className="mt-5">
            <ErrorState title="Не удалось загрузить регистрации" description={error} onRetry={() => setReload((value) => value + 1)} />
          </div>
        ) : (
          <div className="mt-5">
            {loading ? (
              <RegistrationSkeleton />
            ) : registrations.length === 0 ? (
              <EmptyState
                title={getRegistrationEmptyState(status).title}
                description={getRegistrationEmptyState(status).description}
              />
            ) : (
              <div className="space-y-3">
                {registrations.map((registration) => (
                  <Card key={registration.id} className="border-border/70">
                    <CardContent className="flex flex-col gap-4 p-5 sm:flex-row sm:items-start sm:justify-between sm:p-6">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant={registration.status === 'active' ? 'default' : 'secondary'}>
                            {statusLabels[registration.status]}
                          </Badge>
                        </div>
                        <h2 className="mt-3 text-lg font-semibold">{registration.event.title}</h2>
                        <div className="mt-2 flex flex-col gap-1.5 text-sm text-muted-foreground sm:flex-row sm:flex-wrap sm:gap-4">
                          <span className="flex items-center gap-1.5"><CalendarDays className="size-4 text-primary" aria-hidden="true" />{formatEventRange(registration.event.startsAt, registration.event.endsAt)}</span>
                          <span className="flex items-center gap-1.5"><MapPin className="size-4 text-primary" aria-hidden="true" />{registration.event.location}</span>
                        </div>
                        <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1 border-t border-border/70 pt-3 text-xs text-muted-foreground">
                          <span>Дата регистрации: {formatEventDate(registration.createdAt)}</span>
                          {registration.cancelledAt && <span>Отменена: {formatEventDate(registration.cancelledAt)}</span>}
                        </div>
                        <AttendanceFeedback
                          registration={registration}
                          csrfToken={csrfToken}
                          onChanged={() => setReload((value) => value + 1)}
                        />
                      </div>
                      {registration.status === 'active' && (
                        <Button size="sm" variant="outline" className="shrink-0" onClick={() => { setSelected(registration); setCancelError(null); }}>
                          Отменить регистрацию
                        </Button>
                      )}
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </div>
        )}

        {!loading && !error && totalPages > 1 && (
          <div className="mt-6 flex items-center justify-center gap-3">
            <Button size="sm" variant="outline" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Назад</Button>
            <span className="text-sm text-muted-foreground">{page} / {totalPages}</span>
            <Button size="sm" variant="outline" disabled={page >= totalPages} onClick={() => setPage((value) => value + 1)}>Далее</Button>
          </div>
        )}
      </div>

      <Dialog open={selected !== null} onOpenChange={(open) => { if (!open && !cancelling) { setSelected(null); setCancelError(null); } }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Отменить регистрацию?</DialogTitle>
            <DialogDescription>
              {selected
                ? 'Вы отменяете запись на «' + selected.event.title + '». Она останется в истории со статусом «Отменена».'
                : 'Регистрация останется в истории.'}
            </DialogDescription>
          </DialogHeader>
          {cancelError && <p className="text-sm text-destructive" role="alert">{cancelError}</p>}
          {!csrfToken && <p className="text-sm text-muted-foreground">CSRF-токен отсутствует. Обновите сессию.</p>}
          <DialogFooter>
            <Button variant="outline" onClick={() => setSelected(null)} disabled={cancelling}>Не отменять</Button>
            <Button variant="destructive" onClick={() => void cancelRegistration()} disabled={cancelling || !csrfToken}>
              {cancelling ? 'Отменяем…' : 'Да, отменить'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
