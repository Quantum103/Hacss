import { useEffect, useState } from 'react';
import { Copy, Link2, LoaderCircle, Plus, RefreshCw, ShieldCheck, XCircle } from 'lucide-react';
import { useOptionalAuth } from '@/app/providers/auth-provider';
import {
  createAdminOrganization,
  createAdminOrganizerInvite,
  listAdminOrganizations,
  listAdminOrganizerInvites,
  revokeAdminOrganizerInvite,
  type AdminOrganization,
  type AdminOrganizerInvite,
} from '@/features/admin/api';
import { ApiError } from '@/shared/api/errors';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/ui/card';
import { Input } from '@/shared/ui/input';

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

function statusLabel(status: AdminOrganizerInvite['status']): string {
  switch (status) {
    case 'active': return 'Активна';
    case 'used': return 'Использована';
    case 'expired': return 'Истекла';
    case 'revoked': return 'Отозвана';
  }
}

function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'invite_not_active') return 'Приглашение уже использовано, отозвано или истекло.';
    if (error.code === 'organization_not_found') return 'Выбранная организация больше не существует.';
    if (error.code === 'csrf_failed') return 'Сессия устарела. Обновите страницу и повторите действие.';
    return error.message;
  }
  return error instanceof Error ? error.message : 'Не удалось выполнить операцию.';
}

export function OrganizerInvitesPanel() {
  const csrfToken = useOptionalAuth()?.csrfToken ?? null;
  const [organizations, setOrganizations] = useState<AdminOrganization[]>([]);
  const [invites, setInvites] = useState<AdminOrganizerInvite[]>([]);
  const [organizationId, setOrganizationId] = useState('');
  const [expiresInHours, setExpiresInHours] = useState('168');
  const [newOrganizationName, setNewOrganizationName] = useState('');
  const [inviteUrl, setInviteUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [creatingOrganization, setCreatingOrganization] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    void Promise.all([
      listAdminOrganizations(controller.signal),
      listAdminOrganizerInvites(controller.signal),
    ]).then(([nextOrganizations, nextInvites]) => {
      if (controller.signal.aborted) return;
      setOrganizations(nextOrganizations);
      setInvites(nextInvites);
      setOrganizationId((current) => current && nextOrganizations.some((item) => item.id === current)
        ? current
        : (nextOrganizations[0]?.id ?? ''));
    }).catch((requestError: unknown) => {
      if (!controller.signal.aborted) setError(getErrorMessage(requestError));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [reload]);

  const createOrganization = async () => {
    if (!csrfToken || !newOrganizationName.trim()) {
      setError(!csrfToken ? 'CSRF-токен отсутствует. Обновите страницу.' : 'Введите название организации.');
      return;
    }
    setCreatingOrganization(true);
    setError(null);
    try {
      const organization = await createAdminOrganization(newOrganizationName, csrfToken);
      setOrganizations((current) => [...current, organization].sort((a, b) => a.name.localeCompare(b.name, 'ru')));
      setOrganizationId(organization.id);
      setNewOrganizationName('');
      setNotice('Организация создана.');
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setCreatingOrganization(false);
    }
  };

  const createInvite = async () => {
    if (!csrfToken) {
      setError('CSRF-токен отсутствует. Обновите страницу.');
      return;
    }
    const lifetime = Number(expiresInHours);
    if (!organizationId || !Number.isInteger(lifetime) || lifetime < 1 || lifetime > 720) {
      setError('Выберите организацию и укажите срок действия от 1 до 720 часов.');
      return;
    }
    setCreating(true);
    setError(null);
    setNotice(null);
    setInviteUrl('');
    setCopied(false);
    try {
      const created = await createAdminOrganizerInvite(organizationId, lifetime, csrfToken);
      const url = new URL('/organizer/register', window.location.origin);
      url.hash = new URLSearchParams({ token: created.token }).toString();
      setInviteUrl(url.toString());
      setInvites((current) => [created.invite, ...current]);
      setNotice('Приглашение создано. Скопируйте ссылку и передайте её организатору. Токен будет показан только сейчас.');
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setCreating(false);
    }
  };

  const copyInvite = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
    } catch {
      setError('Не удалось автоматически скопировать ссылку. Выделите её и скопируйте вручную.');
    }
  };

  const revokeInvite = async (invite: AdminOrganizerInvite) => {
    if (!csrfToken) {
      setError('CSRF-токен отсутствует. Обновите страницу.');
      return;
    }
    setRevokingId(invite.id);
    setError(null);
    try {
      await revokeAdminOrganizerInvite(invite.id, csrfToken);
      setInvites((current) => current.map((item) => item.id === invite.id
        ? { ...item, revokedAt: new Date().toISOString(), status: 'revoked' }
        : item));
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setRevokingId(null);
    }
  };

  return (
    <Card className="mt-7 border-border/70 shadow-soft">
      <CardHeader className="pb-4">
        <Badge variant="secondary" className="w-fit"><ShieldCheck className="mr-1 size-3" aria-hidden="true" /> Доступ организаторов</Badge>
        <CardTitle className="text-xl">Приглашения организаторов</CardTitle>
        <CardDescription className="leading-6">
          Выберите организацию и создайте персональную одноразовую ссылку. После регистрации роль и организация назначаются сервером.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-5">
        <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_180px_auto] md:items-end">
          <div>
            <label htmlFor="invite-organization" className="text-sm font-medium">Организация</label>
            <select
              id="invite-organization"
              className="mt-1.5 flex h-11 w-full rounded-xl border border-input bg-background px-3.5 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              value={organizationId}
              onChange={(event) => setOrganizationId(event.target.value)}
              disabled={loading || organizations.length === 0 || creating}
            >
              <option value="" disabled>Выберите организацию</option>
              {organizations.map((organization) => (
                <option key={organization.id} value={organization.id}>{organization.name}</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="invite-expiry" className="text-sm font-medium">Срок действия, часов</label>
            <Input id="invite-expiry" className="mt-1.5" inputMode="numeric" value={expiresInHours} onChange={(event) => setExpiresInHours(event.target.value)} disabled={creating} />
          </div>
          <Button type="button" onClick={createInvite} disabled={loading || creating || !organizationId || !csrfToken}>
            {creating ? <LoaderCircle className="mr-2 size-4 animate-spin" /> : <Link2 className="mr-2 size-4" />}
            Создать ссылку
          </Button>
        </div>

        {organizations.length === 0 && !loading && (
          <div className="grid gap-2 rounded-xl border border-dashed border-border p-4">
            <p className="text-sm font-medium">Сначала создайте организацию</p>
            <p className="text-xs leading-5 text-muted-foreground">Организация будет автоматически назначена пользователю, который зарегистрируется по приглашению.</p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input aria-label="Название новой организации" placeholder="Например, Студенческий союз" value={newOrganizationName} onChange={(event) => setNewOrganizationName(event.target.value)} disabled={creatingOrganization} />
              <Button type="button" variant="outline" onClick={createOrganization} disabled={creatingOrganization || !newOrganizationName.trim() || !csrfToken}>
                {creatingOrganization ? <LoaderCircle className="mr-2 size-4 animate-spin" /> : <Plus className="mr-2 size-4" />}
                Добавить организацию
              </Button>
            </div>
          </div>
        )}

        {inviteUrl && (
          <div className="grid gap-2 rounded-xl border border-primary/20 bg-primary/5 p-4">
            <p className="text-sm font-semibold">Новая ссылка готова</p>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input aria-label="Ссылка приглашения" value={inviteUrl} readOnly onFocus={(event) => event.currentTarget.select()} />
              <Button type="button" variant="outline" onClick={copyInvite}>
                <Copy className="mr-2 size-4" /> {copied ? 'Скопировано' : 'Копировать'}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">После использования или окончания срока ссылка перестанет работать. Повторно посмотреть токен нельзя.</p>
          </div>
        )}

        {error && <p className="rounded-lg border border-destructive/20 bg-destructive/5 px-3 py-2 text-sm text-destructive" role="alert">{error}</p>}
        {notice && <p className="rounded-lg border border-border px-3 py-2 text-sm" role="status">{notice}</p>}

        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold">История приглашений</h3>
          <Button type="button" size="sm" variant="ghost" onClick={() => setReload((value) => value + 1)} disabled={loading}>
            <RefreshCw className="mr-2 size-3.5" /> Обновить
          </Button>
        </div>
        {loading ? (
          <p className="text-sm text-muted-foreground">Загружаем приглашения…</p>
        ) : invites.length === 0 ? (
          <p className="text-sm text-muted-foreground">Приглашений пока нет.</p>
        ) : (
          <div className="divide-y divide-border rounded-xl border border-border">
            {invites.map((invite) => (
              <div key={invite.id} className="flex flex-col gap-3 p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{invite.organizationName}</p>
                  <p className="mt-1 text-xs text-muted-foreground">Создано: {formatDate(invite.createdAt)} · Действует до: {formatDate(invite.expiresAt)}</p>
                  <p className="mt-1 text-xs text-muted-foreground">Статус: {statusLabel(invite.status)}</p>
                </div>
                {invite.status === 'active' && (
                  <Button type="button" size="sm" variant="outline" disabled={revokingId === invite.id} onClick={() => void revokeInvite(invite)}>
                    {revokingId === invite.id ? <LoaderCircle className="mr-2 size-3.5 animate-spin" /> : <XCircle className="mr-2 size-3.5" />}
                    Отозвать
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </CardContent>
    </Card>
  );
}
