import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, LoaderCircle } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { useOptionalAuth } from '@/app/providers/auth-provider';
import { getRoleHomePath } from '@/app/route-access';
import { authErrorMessage, SessionEstablishmentError } from '@/features/auth/auth-session';
import {
  serverFieldErrors,
  validateLogin,
  type FieldErrors,
  type LoginField,
  type LoginValues,
} from '@/features/auth/validation';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/ui/card';
import { Input } from '@/shared/ui/input';

const initialValues: LoginValues = { email: '', password: '' };

export function LoginPage() {
  const auth = useOptionalAuth();
  const isLoading = auth?.isLoading ?? false;
  const navigate = useNavigate();
  const [values, setValues] = useState(initialValues);
  const [errors, setErrors] = useState<FieldErrors<LoginField>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const updateField = (field: LoginField, value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
    setFormError(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isSubmitting || isLoading) return;

    const validationErrors = validateLogin(values);
    setErrors(validationErrors);
    setFormError(null);
    if (Object.keys(validationErrors).length > 0) return;

    setIsSubmitting(true);
    try {
      if (!auth) {
        setFormError('Сервис авторизации недоступен. Обновите страницу и попробуйте ещё раз.');
        return;
      }
      const user = await auth.login(values.email.trim().toLowerCase(), values.password);
      navigate(getRoleHomePath(user.role), { replace: true });
    } catch (error) {
      if (error instanceof SessionEstablishmentError) {
        setFormError('Вход выполнен, но не удалось получить защитный токен. Проверьте соединение и обновите страницу.');
      } else {
        const serverErrors = serverFieldErrors<LoginField>(error, ['email', 'password']);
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
      <Card className="w-full max-w-md border-border/70 shadow-soft">
        <CardHeader className="space-y-3 pb-5">
          <Badge variant="secondary" className="w-fit">Аккаунт CAMPUS</Badge>
          <CardTitle className="text-2xl sm:text-3xl">Вход</CardTitle>
          <CardDescription className="text-sm leading-6">
            Войдите, чтобы открыть личный кабинет и продолжить пользоваться CAMPUS.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form className="grid gap-4" onSubmit={handleSubmit} noValidate>
            <div>
              <label htmlFor="login-email" className="text-sm font-medium">Email или ФИО куратора</label>
              <Input
                id="login-email"
                className="mt-1.5"
                type="text"
                autoComplete="username"
                placeholder="name@example.com или Иванов Иван Иванович"
                value={values.email}
                onChange={(event) => updateField('email', event.target.value)}
                aria-invalid={Boolean(errors.email)}
                aria-describedby={errors.email ? 'login-email-error' : undefined}
                disabled={submitting}
                required
              />
              {errors.email && <p id="login-email-error" className="mt-1 text-xs text-destructive" role="alert">{errors.email}</p>}
            </div>

            <div>
              <label htmlFor="login-password" className="text-sm font-medium">Пароль</label>
              <div className="relative">
                <Input
                  id="login-password"
                  className="mt-1.5 pr-12"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  placeholder="Ваш пароль"
                  value={values.password}
                  onChange={(event) => updateField('password', event.target.value)}
                  aria-invalid={Boolean(errors.password)}
                  aria-describedby={errors.password ? 'login-password-error' : undefined}
                  disabled={submitting}
                  required
                />
                <button
                  type="button"
                  className="absolute inset-y-0 right-2 mt-1.5 grid w-9 place-items-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
                  onClick={() => setShowPassword((shown) => !shown)}
                  aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                  aria-pressed={showPassword}
                  disabled={submitting}
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
              {errors.password && <p id="login-password-error" className="mt-1 text-xs text-destructive" role="alert">{errors.password}</p>}
            </div>

            {formError && (
              <p className="rounded-xl border border-destructive/20 bg-destructive/5 px-3.5 py-3 text-sm text-destructive" role="alert" aria-live="polite">
                {formError}
              </p>
            )}

            <Button className="mt-1 w-full" size="lg" type="submit" disabled={submitting}>
              {submitting && <LoaderCircle className="mr-2 size-4 animate-spin" aria-hidden="true" />}
              {submitting ? 'Выполняем вход…' : 'Войти'}
            </Button>
          </form>

          <p className="mt-6 text-center text-sm text-muted-foreground">
            Ещё нет аккаунта?{' '}
            <Link className="font-semibold text-primary underline-offset-4 hover:underline" to="/register">
              Зарегистрироваться
            </Link>
          </p>
          <p className="mt-3 text-center text-sm text-muted-foreground">
            Вернуться на{' '}
            <Link className="font-semibold text-primary underline-offset-4 hover:underline" to="/">
              главную страницу
            </Link>
          </p>
        </CardContent>
      </Card>
    </section>
  );
}
