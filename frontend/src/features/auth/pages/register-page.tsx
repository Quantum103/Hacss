import { useEffect, useState, type FormEvent } from 'react';
import { Eye, EyeOff, LoaderCircle } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { useOptionalAuth } from '@/app/providers/auth-provider';
import { getRoleHomePath } from '@/app/route-access';
import { authErrorMessage, SessionEstablishmentError } from '@/features/auth/auth-session';
import { listStudentGroups, type StudentGroupOption } from '@/features/auth/api';
import {
  serverFieldErrors,
  toRegisterPayload,
  validateRegistration,
  type FieldErrors,
  type RegistrationField,
  type RegistrationValues,
} from '@/features/auth/validation';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/ui/card';
import { Input } from '@/shared/ui/input';

const initialValues: RegistrationValues = {
  fullName: '',
  group: '',
  email: '',
  password: '',
  passwordConfirmation: '',
};

const inputClass = 'mt-1.5';

export function RegisterPage() {
  const auth = useOptionalAuth();
  const isLoading = auth?.isLoading ?? false;
  const navigate = useNavigate();
  const [values, setValues] = useState(initialValues);
  const [groups, setGroups] = useState<StudentGroupOption[]>([]);
  const [groupsLoading, setGroupsLoading] = useState(true);
  const [groupsError, setGroupsError] = useState<string | null>(null);
  const [groupsReload, setGroupsReload] = useState(0);
  const [errors, setErrors] = useState<FieldErrors<RegistrationField>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setGroupsLoading(true);
    setGroupsError(null);
    void listStudentGroups(controller.signal)
      .then((items) => {
        if (controller.signal.aborted) return;
        setGroups(items);
        setValues((current) => ({
          ...current,
          group: items.some((item) => item.name === current.group) ? current.group : (items[0]?.name ?? ''),
        }));
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setGroupsError(authErrorMessage(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setGroupsLoading(false);
      });
    return () => controller.abort();
  }, [groupsReload]);

  const updateField = (field: RegistrationField, value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
    setFormError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting || isLoading) return;

    const validationErrors = validateRegistration(values);
    setErrors(validationErrors);
    setFormError(null);
    if (Object.keys(validationErrors).length > 0) return;

    setIsSubmitting(true);
    try {
      if (!auth) {
        setFormError('Сервис авторизации недоступен. Обновите страницу и попробуйте ещё раз.');
        return;
      }
      const user = await auth.register(toRegisterPayload(values));
      navigate(getRoleHomePath(user.role), { replace: true });
    } catch (error) {
      if (error instanceof SessionEstablishmentError) {
        setFormError('Аккаунт создан, но не удалось получить защитный токен. Проверьте соединение и обновите страницу.');
      } else {
        const serverErrors = serverFieldErrors<RegistrationField>(
          error,
          ['fullName', 'group', 'email', 'password', 'passwordConfirmation'],
        );
        if (Object.keys(serverErrors).length > 0) setErrors(serverErrors);
        setFormError(authErrorMessage(error));
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const submitting = isSubmitting || isLoading;

  return (
    <section className="container flex min-h-[70vh] items-center justify-center py-10 sm:py-14">
      <Card className="w-full max-w-xl border-border/70 shadow-soft">
        <CardHeader className="space-y-3 pb-5">
          <Badge variant="secondary" className="w-fit">Новый участник</Badge>
          <CardTitle className="text-2xl sm:text-3xl">Регистрация</CardTitle>
          <CardDescription className="text-sm leading-6">
            Зарегистрируйтесь, чтобы записываться на мероприятия колледжа и следить за своей активностью.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="grid gap-4" onSubmit={handleSubmit} noValidate>
            <div>
              <label htmlFor="register-full-name" className="text-sm font-medium">ФИО</label>
              <Input
                id="register-full-name"
                className={inputClass}
                autoComplete="name"
                placeholder="Иван Иванов"
                value={values.fullName}
                onChange={(event) => updateField('fullName', event.target.value)}
                aria-invalid={Boolean(errors.fullName)}
                aria-describedby={errors.fullName ? 'register-full-name-error' : undefined}
                disabled={submitting}
                required
              />
              {errors.fullName && <p id="register-full-name-error" className="mt-1 text-xs text-destructive" role="alert">{errors.fullName}</p>}
            </div>

            <div>
              <label htmlFor="register-group" className="text-sm font-medium">Группа</label>
              <select
                id="register-group"
                className="mt-1.5 flex h-11 w-full rounded-xl border border-input bg-background px-3.5 py-2 text-sm shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
                value={values.group}
                onChange={(event) => updateField('group', event.target.value)}
                aria-invalid={Boolean(errors.group)}
                aria-describedby={errors.group ? 'register-group-error' : undefined}
                disabled={submitting || groupsLoading || groups.length === 0}
                required
              >
                <option value="" disabled>Выберите учебную группу</option>
                {groups.map((group) => <option key={group.id} value={group.name}>{group.name}</option>)}
              </select>
              {groupsLoading && <p className="mt-1 text-xs text-muted-foreground">Загружаем список учебных групп…</p>}
              {groupsError && (
                <div className="mt-1 flex items-center justify-between gap-3 text-xs text-destructive" role="alert">
                  <span>{groupsError}</span>
                  <button type="button" className="font-semibold underline underline-offset-2" onClick={() => setGroupsReload((value) => value + 1)}>
                    Повторить
                  </button>
                </div>
              )}
              {!groupsLoading && !groupsError && groups.length === 0 && (
                <p className="mt-1 text-xs text-muted-foreground">Администратор ещё не добавил учебные группы.</p>
              )}
              {errors.group && <p id="register-group-error" className="mt-1 text-xs text-destructive" role="alert">{errors.group}</p>}
            </div>

            <div>
              <label htmlFor="register-email" className="text-sm font-medium">Email</label>
              <Input
                id="register-email"
                className={inputClass}
                type="email"
                autoComplete="email"
                placeholder="name@example.com"
                value={values.email}
                onChange={(event) => updateField('email', event.target.value)}
                aria-invalid={Boolean(errors.email)}
                aria-describedby={errors.email ? 'register-email-error' : undefined}
                disabled={submitting}
                required
              />
              {errors.email && <p id="register-email-error" className="mt-1 text-xs text-destructive" role="alert">{errors.email}</p>}
            </div>

            <div>
              <label htmlFor="register-password" className="text-sm font-medium">Пароль</label>
              <div className="relative">
                <Input
                  id="register-password"
                  className={`pr-12 ${inputClass}`}
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="Не менее 12 символов"
                  value={values.password}
                  onChange={(event) => updateField('password', event.target.value)}
                  aria-invalid={Boolean(errors.password)}
                  aria-describedby={errors.password ? 'register-password-error' : 'register-password-hint'}
                  disabled={submitting}
                  required
                />
                <button
                  type="button"
                  className="absolute inset-y-0 right-2 grid w-9 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
                  onClick={() => setShowPassword((shown) => !shown)}
                  aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                  aria-pressed={showPassword}
                  tabIndex={submitting ? -1 : 0}
                  disabled={submitting}
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              <p id="register-password-hint" className="mt-1 text-xs text-muted-foreground">От 12 до 128 символов.</p>
              {errors.password && <p id="register-password-error" className="mt-1 text-xs text-destructive" role="alert">{errors.password}</p>}
            </div>

            <div>
              <label htmlFor="register-password-confirmation" className="text-sm font-medium">Повторите пароль</label>
              <div className="relative">
                <Input
                  id="register-password-confirmation"
                  className={`pr-12 ${inputClass}`}
                  type={showConfirmation ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="Введите пароль ещё раз"
                  value={values.passwordConfirmation}
                  onChange={(event) => updateField('passwordConfirmation', event.target.value)}
                  aria-invalid={Boolean(errors.passwordConfirmation)}
                  aria-describedby={errors.passwordConfirmation ? 'register-password-confirmation-error' : undefined}
                  disabled={submitting}
                  required
                />
                <button
                  type="button"
                  className="absolute inset-y-0 right-2 grid w-9 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
                  onClick={() => setShowConfirmation((shown) => !shown)}
                  aria-label={showConfirmation ? 'Скрыть подтверждение пароля' : 'Показать подтверждение пароля'}
                  aria-pressed={showConfirmation}
                  disabled={submitting}
                >
                  {showConfirmation ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              {errors.passwordConfirmation && <p id="register-password-confirmation-error" className="mt-1 text-xs text-destructive" role="alert">{errors.passwordConfirmation}</p>}
            </div>

            {formError && (
              <p className="rounded-xl border border-destructive/20 bg-destructive/5 px-3.5 py-3 text-sm text-destructive" role="alert" aria-live="polite">
                {formError}
              </p>
            )}

            <Button className="mt-1 w-full" size="lg" type="submit" disabled={submitting || groupsLoading || Boolean(groupsError) || groups.length === 0}>
              {submitting && <LoaderCircle className="mr-2 size-4 animate-spin" aria-hidden="true" />}
              {submitting ? 'Создаём аккаунт…' : 'Зарегистрироваться'}
            </Button>
          </form>

          <p className="mt-6 text-center text-sm text-muted-foreground">
            Уже есть аккаунт?{' '}
            <Link className="font-semibold text-primary underline-offset-4 hover:underline" to="/login">
              Войти
            </Link>
          </p>
        </CardContent>
      </Card>
    </section>
  );
}
