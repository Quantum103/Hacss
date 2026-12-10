import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { Eye, EyeOff, LoaderCircle, ShieldCheck } from 'lucide-react';
import { useOptionalAuth } from '@/app/providers/auth-provider';
import { acceptOrganizerInvite, inspectOrganizerInvite, type OrganizerInvitePreview } from '@/features/auth/api';
import { authErrorMessage } from '@/features/auth/auth-session';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/ui/card';
import { Input } from '@/shared/ui/input';

type FormValues = {
  fullName: string;
  email: string;
  password: string;
  passwordConfirmation: string;
};

const initialValues: FormValues = { fullName: '', email: '', password: '', passwordConfirmation: '' };

export function OrganizerInviteRegisterPage() {
  const auth = useOptionalAuth();
  const navigate = useNavigate();
  const [inviteToken] = useState(() => new URLSearchParams(window.location.hash.replace(/^#/, '')).get('token') ?? '');
  const [preview, setPreview] = useState<OrganizerInvitePreview | null>(null);
  const [values, setValues] = useState(initialValues);
  const [errors, setErrors] = useState<Partial<Record<keyof FormValues, string>>>({});
  const [loadingInvite, setLoadingInvite] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    // The bearer token lives in the URL fragment, which is not sent to the server.
    window.history.replaceState(window.history.state, '', window.location.pathname);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    if (!inviteToken) {
      setFormError('В ссылке отсутствует токен приглашения. Попросите администратора создать новую ссылку.');
      setLoadingInvite(false);
      return () => controller.abort();
    }
    void inspectOrganizerInvite(inviteToken, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setPreview(result);
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) setFormError(authErrorMessage(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoadingInvite(false);
      });
    return () => controller.abort();
  }, [inviteToken]);

  const updateField = (field: keyof FormValues, value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
    setFormError(null);
  };

  const validate = (): boolean => {
    const next: Partial<Record<keyof FormValues, string>> = {};
    const fullName = values.fullName.trim();
    const email = values.email.trim();
    const passwordLength = Array.from(values.password).length;
    if (Array.from(fullName).length < 1 || Array.from(fullName).length > 120) next.fullName = 'Введите ФИО длиной от 1 до 120 символов.';
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) next.email = 'Введите корректный email.';
    if (passwordLength < 12 || passwordLength > 128) next.password = 'Пароль должен содержать от 12 до 128 символов.';
    if (!values.passwordConfirmation) next.passwordConfirmation = 'Повторите пароль.';
    else if (values.password !== values.passwordConfirmation) next.passwordConfirmation = 'Пароли не совпадают.';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || !preview || !validate()) return;
    setSubmitting(true);
    setFormError(null);
    try {
      await acceptOrganizerInvite({
        inviteToken,
        fullName: values.fullName.trim(),
        email: values.email.trim().toLowerCase(),
        password: values.password,
      });
      const user = await auth?.refreshUser();
      if (!user || user.role !== 'organizer') {
        setFormError('Аккаунт создан. Не удалось обновить сессию автоматически — войдите с указанным email и паролем.');
        return;
      }
      navigate('/organizer', { replace: true });
    } catch (error) {
      setFormError(authErrorMessage(error));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section className="container flex min-h-[70vh] items-center justify-center py-10 sm:py-14">
      <Card className="w-full max-w-xl border-border/70 shadow-soft">
        <CardHeader className="space-y-3 pb-5">
          <Badge variant="secondary" className="w-fit"><ShieldCheck className="mr-1 size-3" aria-hidden="true" /> Приглашение организатора</Badge>
          <CardTitle className="text-2xl sm:text-3xl">Регистрация организатора</CardTitle>
          <CardDescription className="text-sm leading-6">
            Аккаунт будет привязан к организации, выбранной администратором. Самостоятельно изменить эту привязку при регистрации нельзя.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {loadingInvite ? (
            <p className="flex items-center gap-2 text-sm text-muted-foreground"><LoaderCircle className="size-4 animate-spin" /> Проверяем приглашение…</p>
          ) : preview ? (
            <div className="mb-5 rounded-xl border border-border bg-muted/30 p-3">
              <p className="text-xs text-muted-foreground">Вас пригласили в организацию</p>
              <p className="mt-1 font-semibold">{preview.organizationName}</p>
              <p className="mt-1 text-xs text-muted-foreground">Ссылка действует до {new Intl.DateTimeFormat('ru-RU', { dateStyle: 'long', timeStyle: 'short' }).format(new Date(preview.expiresAt))}.</p>
            </div>
          ) : null}

          {preview && (
            <form className="grid gap-4" onSubmit={handleSubmit} noValidate>
              <div>
                <label htmlFor="organizer-full-name" className="text-sm font-medium">ФИО</label>
                <Input id="organizer-full-name" className="mt-1.5" value={values.fullName} onChange={(event) => updateField('fullName', event.target.value)} disabled={submitting} autoComplete="name" required />
                {errors.fullName && <p className="mt-1 text-xs text-destructive" role="alert">{errors.fullName}</p>}
              </div>
              <div>
                <label htmlFor="organizer-email" className="text-sm font-medium">Email</label>
                <Input id="organizer-email" className="mt-1.5" type="email" autoComplete="email" value={values.email} onChange={(event) => updateField('email', event.target.value)} disabled={submitting} required />
                {errors.email && <p className="mt-1 text-xs text-destructive" role="alert">{errors.email}</p>}
              </div>
              <div>
                <label htmlFor="organizer-password" className="text-sm font-medium">Пароль</label>
                <div className="relative">
                  <Input id="organizer-password" className="mt-1.5 pr-12" type={showPassword ? 'text' : 'password'} autoComplete="new-password" value={values.password} onChange={(event) => updateField('password', event.target.value)} disabled={submitting} required />
                  <button type="button" className="absolute inset-y-0 right-2 grid w-9 place-items-center rounded-lg text-muted-foreground hover:bg-accent" onClick={() => setShowPassword((value) => !value)} aria-label={showPassword ? 'Скрыть пароль' : 'Показать пароль'} disabled={submitting}>
                    {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">От 12 до 128 символов.</p>
                {errors.password && <p className="mt-1 text-xs text-destructive" role="alert">{errors.password}</p>}
              </div>
              <div>
                <label htmlFor="organizer-password-confirmation" className="text-sm font-medium">Повторите пароль</label>
                <div className="relative">
                  <Input id="organizer-password-confirmation" className="mt-1.5 pr-12" type={showConfirmation ? 'text' : 'password'} autoComplete="new-password" value={values.passwordConfirmation} onChange={(event) => updateField('passwordConfirmation', event.target.value)} disabled={submitting} required />
                  <button type="button" className="absolute inset-y-0 right-2 grid w-9 place-items-center rounded-lg text-muted-foreground hover:bg-accent" onClick={() => setShowConfirmation((value) => !value)} aria-label={showConfirmation ? 'Скрыть подтверждение пароля' : 'Показать подтверждение пароля'} disabled={submitting}>
                    {showConfirmation ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                  </button>
                </div>
                {errors.passwordConfirmation && <p className="mt-1 text-xs text-destructive" role="alert">{errors.passwordConfirmation}</p>}
              </div>
              {formError && <p className="rounded-xl border border-destructive/20 bg-destructive/5 px-3.5 py-3 text-sm text-destructive" role="alert">{formError}</p>}
              <Button className="w-full" size="lg" type="submit" disabled={submitting}>
                {submitting && <LoaderCircle className="mr-2 size-4 animate-spin" />}
                {submitting ? 'Создаём аккаунт…' : 'Зарегистрироваться'}
              </Button>
            </form>
          )}

          {!preview && !loadingInvite && (
            <div className="grid gap-3">
              {formError && <p className="rounded-xl border border-destructive/20 bg-destructive/5 px-3.5 py-3 text-sm text-destructive" role="alert">{formError}</p>}
              <p className="text-sm text-muted-foreground">Проверьте ссылку или попросите администратора выдать новое приглашение.</p>
              <Button asChild variant="outline"><Link to="/">На главную</Link></Button>
            </div>
          )}
          <p className="mt-6 text-center text-sm text-muted-foreground">
            Уже есть аккаунт? <Link className="font-semibold text-primary underline-offset-4 hover:underline" to="/login">Войти</Link>
          </p>
        </CardContent>
      </Card>
    </section>
  );
}
