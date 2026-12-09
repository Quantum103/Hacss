import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { ArrowLeft, CalendarDays, CheckCircle2, LoaderCircle, MapPin, Users } from 'lucide-react';
import { ApiError } from '@/shared/api/errors';
import { useOptionalAuth } from '@/app/providers/auth-provider';
import type { CampusEvent, EventCategory, Registration } from '@/shared/types/common';
import { getMyEventRegistration, registerForEvent } from '@/features/registrations/api';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent } from '@/shared/ui/card';
import { ErrorState } from '@/shared/ui/error-state';
import { LoadingState } from '@/shared/ui/loading-state';
import { getPublicEvent } from '@/features/events/api';
import { formatEventDate, formatEventRange } from '@/features/events/date-utils';

const categoryNames: Record<EventCategory, string> = {
  educational: 'Учебные',
  sports: 'Спортивные',
  cultural: 'Культурные',
  career: 'Карьерные',
};

export function isRegistrationTimeOpen(startsAt: string, now = Date.now()): boolean {
  const startTime = Date.parse(startsAt);
  return Number.isFinite(startTime) && startTime > now;
}

function registrationErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    switch (error.code) {
      case 'capacity_reached':
        return 'Свободные места закончились. Зарегистрироваться на это мероприятие больше нельзя.';
      case 'event_not_available':
        return 'Регистрация закрыта: мероприятие уже началось или больше недоступно.';
      case 'already_registered':
        return 'У вас уже есть активная регистрация на это мероприятие.';
      case 'csrf_failed':
        return 'Не удалось подтвердить действие. Обновите сессию и повторите попытку.';
      default:
        return error.message;
    }
  }
  return error instanceof Error ? error.message : 'Не удалось выполнить регистрацию.';
}

export function EventDetailPage() {
  const { eventID } = useParams();
  const auth = useOptionalAuth();
  const [event, setEvent] = useState<CampusEvent | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const [registration, setRegistration] = useState<Registration | null>(null);
  const [registrationLoading, setRegistrationLoading] = useState(false);
  const [registrationError, setRegistrationError] = useState<string | null>(null);
  const [registrationNotice, setRegistrationNotice] = useState<string | null>(null);
  const [registering, setRegistering] = useState(false);
  const [registrationRetry, setRegistrationRetry] = useState(0);

  useEffect(() => {
    if (!eventID) {
      setError('Не указан идентификатор мероприятия.');
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void getPublicEvent(eventID, controller.signal).then(setEvent).catch((requestError: unknown) => {
      if (controller.signal.aborted) return;
      if (requestError instanceof ApiError && requestError.status === 404) {
        setError('Мероприятие не найдено или больше недоступно в публичной афише.');
      } else {
        setError(requestError instanceof Error ? requestError.message : 'Не удалось загрузить мероприятие.');
      }
      setEvent(null);
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [eventID, retry]);

  useEffect(() => {
    if (!eventID || auth?.isLoading || auth?.user?.role !== 'student') {
      setRegistration(null);
      setRegistrationLoading(false);
      setRegistrationError(null);
      return;
    }
    const controller = new AbortController();
    setRegistrationLoading(true);
    setRegistrationError(null);
    void getMyEventRegistration(eventID, controller.signal).then((value) => {
      if (!controller.signal.aborted) setRegistration(value);
    }).catch((requestError: unknown) => {
      if (!controller.signal.aborted) {
        setRegistrationError(registrationErrorMessage(requestError));
        setRegistration(null);
      }
    }).finally(() => {
      if (!controller.signal.aborted) setRegistrationLoading(false);
    });
    return () => controller.abort();
  }, [eventID, auth?.isLoading, auth?.user?.id, auth?.user?.role, registrationRetry]);

  const handleRegister = async () => {
    if (!eventID || !auth?.csrfToken || registering) return;
    setRegistering(true);
    setRegistrationError(null);
    setRegistrationNotice(null);
    try {
      const created = await registerForEvent(eventID, auth.csrfToken);
      setRegistration(created);
      setRegistrationNotice('Вы успешно зарегистрировались на мероприятие.');
    } catch (requestError) {
      if (requestError instanceof ApiError && requestError.code === 'already_registered') {
        try {
          const current = await getMyEventRegistration(eventID);
          setRegistration(current);
          setRegistrationNotice('У вас уже есть активная регистрация на это мероприятие.');
        } catch (refreshError) {
          setRegistrationError(registrationErrorMessage(refreshError));
        }
      } else {
        setRegistrationError(registrationErrorMessage(requestError));
      }
    } finally {
      setRegistering(false);
    }
  };

  const hasActiveRegistration = registration?.status === 'active';
  const registrationTimeOpen = event ? isRegistrationTimeOpen(event.startsAt) : false;

  return (
    <section className="container py-8 sm:py-12">
      <div className="mx-auto max-w-4xl">
        <Button asChild size="sm" variant="ghost" className="-ml-2 mb-6 gap-2">
          <Link to="/"><ArrowLeft className="size-4" aria-hidden="true" /> Назад к афише</Link>
        </Button>
        {loading ? (
          <LoadingState label="Загружаем мероприятие…" />
        ) : error ? (
          <ErrorState title="Не удалось открыть мероприятие" description={error} onRetry={() => setRetry((value) => value + 1)} />
        ) : event ? (
          <Card className="overflow-hidden border-border/70 shadow-soft">
            <div className="bg-hero-glow px-6 py-8 sm:px-10 sm:py-10">
              <Badge variant="secondary">{categoryNames[event.category]}</Badge>
              <h1 className="mt-5 max-w-3xl text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">{event.title}</h1>
              <div className="mt-6 grid gap-3 text-sm sm:grid-cols-2">
                <p className="flex items-start gap-2 text-foreground/85">
                  <CalendarDays className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>{formatEventRange(event.startsAt, event.endsAt)}</span>
                </p>
                <p className="flex items-start gap-2 text-foreground/85">
                  <MapPin className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                  <span>{event.location}</span>
                </p>
              </div>
            </div>
            <CardContent className="space-y-8 p-6 sm:p-10">
              <div>
                <h2 className="text-lg font-semibold">О мероприятии</h2>
                <p className="mt-3 whitespace-pre-wrap text-sm leading-7 text-muted-foreground">{event.description}</p>
              </div>
              <div className="grid gap-4 border-t border-border/70 pt-6 sm:grid-cols-2">
                <div className="rounded-xl bg-muted/50 p-4">
                  <div className="flex items-center gap-2 text-sm font-medium">
                    <CalendarDays className="size-4 text-primary" aria-hidden="true" /> Начало и окончание
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">Начало: {formatEventDate(event.startsAt)}</p>
                  <p className="mt-1 text-sm text-muted-foreground">Окончание: {formatEventDate(event.endsAt)}</p>
                </div>
                <div className="rounded-xl bg-muted/50 p-4">
                  <div className="flex items-center gap-2 text-sm font-medium">
                    <Users className="size-4 text-primary" aria-hidden="true" /> Вместимость
                  </div>
                  <p className="mt-2 text-sm text-muted-foreground">{event.capacity === null ? 'Без ограничения количества участников' : event.capacity + ' участников'}</p>
                </div>
              </div>

              {auth?.user?.role === 'student' && (
                <div className="space-y-3 border-t border-border/70 pt-6">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <h2 className="font-semibold">Регистрация на мероприятие</h2>
                      <p className="mt-1 text-sm text-muted-foreground">Запись будет закреплена за вашей учётной записью.</p>
                    </div>
                    {registrationLoading ? (
                      <span className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                        <LoaderCircle className="size-4 animate-spin" aria-hidden="true" /> Проверяем регистрацию…
                      </span>
                    ) : registrationError ? (
                      <Badge variant="secondary">Статус регистрации не проверен</Badge>
                    ) : hasActiveRegistration ? (
                      <Badge className="gap-1.5 px-3 py-1.5"><CheckCircle2 className="size-4" aria-hidden="true" /> Вы зарегистрированы</Badge>
                    ) : !registrationTimeOpen ? (
                      <Badge variant="secondary">Регистрация закрыта</Badge>
                    ) : (
                      <Button onClick={() => void handleRegister()} disabled={registering || !auth.csrfToken || registrationLoading} className="sm:min-w-48">
                        {registering ? 'Регистрируем…' : registration?.status === 'cancelled' ? 'Записаться снова' : 'Зарегистрироваться'}
                      </Button>
                    )}
                  </div>
                  {!registrationError && !registrationLoading && !hasActiveRegistration && (
                    <p className="text-xs text-muted-foreground">
                      {registrationTimeOpen
                        ? 'Регистрация открыта до начала мероприятия. Наличие свободных мест проверяется сервером при записи.'
                        : 'Регистрация закрыта: время начала мероприятия уже прошло.'}
                    </p>
                  )}
                  {registration?.status === 'cancelled' && !hasActiveRegistration && registrationTimeOpen && (
                    <p className="text-xs text-muted-foreground">Предыдущая регистрация была отменена. Вы можете создать новую регистрацию.</p>
                  )}
                  {!auth.csrfToken && !registrationLoading && (
                    <p className="text-sm text-muted-foreground">Сессия ещё не готова для защищённых действий. Обновите проверку входа.</p>
                  )}
                  {registrationNotice && <p className="rounded-xl border border-primary/20 bg-primary/5 px-3.5 py-3 text-sm" role="status">{registrationNotice}</p>}
                  {registrationError && (
                    <div className="space-y-2" role="alert">
                      <p className="text-sm text-destructive">{registrationError}</p>
                      <Button size="sm" variant="outline" onClick={() => setRegistrationRetry((value) => value + 1)}>Проверить ещё раз</Button>
                    </div>
                  )}
                </div>
              )}

              {!auth?.isLoading && !auth?.user && (
                <div className="flex flex-col gap-3 rounded-xl border border-border/70 bg-muted/40 p-4 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2 className="font-semibold">Хотите принять участие?</h2>
                    <p className="mt-1 text-sm text-muted-foreground">Войдите как студент, чтобы зарегистрироваться на мероприятие.</p>
                  </div>
                  <Button asChild><Link to="/login">Войти в аккаунт</Link></Button>
                </div>
              )}
            </CardContent>
          </Card>
        ) : null}
      </div>
    </section>
  );
}
