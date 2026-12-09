import { useEffect, useState, type FormEvent } from 'react';
import {
  Building2,
  GraduationCap,
  LoaderCircle,
  Pencil,
  RefreshCw,
  Save,
  ShieldCheck,
  UserRound,
  UsersRound,
  X,
} from 'lucide-react';
import { useOptionalAuth } from '@/app/providers/auth-provider';
import {
  assignAdminGroupCurator,
  assignAdminOrganizerOrganization,
  createAdminGroup,
  createAdminOrganization,
  listAdminCurators,
  listAdminGroups,
  listAdminOrganizers,
  listAdminOrganizations,
  removeAdminGroupCurator,
  updateAdminGroup,
  updateAdminOrganization,
  type AdminCurator,
  type AdminOrganizer,
  type AdminOrganization,
  type AdminStudentGroup,
} from '@/features/admin/api';
import { ApiError } from '@/shared/api/errors';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/shared/ui/card';
import { EmptyState } from '@/shared/ui/empty-state';
import { ErrorState } from '@/shared/ui/error-state';
import { Input } from '@/shared/ui/input';
import { LoadingState } from '@/shared/ui/loading-state';

const inputClassName = 'h-10 w-full rounded-xl border border-input bg-background px-3 text-sm shadow-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
const selectClassName = 'h-10 w-full min-w-0 rounded-xl border border-input bg-background px-3 text-sm shadow-sm outline-none transition focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50';
const csrfMessage = 'CSRF-токен отсутствует. Обновите страницу и войдите снова.';

export function canManageAdminDictionaries(role: string | null | undefined): boolean {
  return role === 'admin';
}

function getErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === 'csrf_failed') return 'Сессия устарела. Обновите страницу и повторите действие.';
    if (error.code === 'organization_not_found') return 'Организация не найдена. Обновите список.';
    if (error.code === 'group_not_found') return 'Учебная группа не найдена. Обновите список.';
    if (error.code === 'curator_not_found') return 'Куратор не найден. Обновите список.';
    if (error.code === 'organizer_not_found') return 'Организатор не найден. Обновите список.';
    return error.message;
  }
  return error instanceof Error ? error.message : 'Не удалось выполнить операцию.';
}

function adjustCuratorGroupCount(
  curators: AdminCurator[],
  previousId: string | null,
  nextId: string | null,
): AdminCurator[] {
  if (previousId === nextId) return curators;
  return curators.map((curator) => ({
    ...curator,
    assignedGroupCount: Math.max(
      0,
      curator.assignedGroupCount + (curator.id === nextId ? 1 : 0) - (curator.id === previousId ? 1 : 0),
    ),
  }));
}

function adjustOrganizationOrganizerCount(
  organizations: AdminOrganization[],
  previousId: string | null,
  nextId: string | null,
): AdminOrganization[] {
  if (previousId === nextId) return organizations;
  return organizations.map((organization) => ({
    ...organization,
    organizerCount: Math.max(
      0,
      organization.organizerCount + (organization.id === nextId ? 1 : 0) - (organization.id === previousId ? 1 : 0),
    ),
  }));
}

export function AdminManagementPanel() {
  const auth = useOptionalAuth();
  const canManage = canManageAdminDictionaries(auth?.role);
  const csrfToken = auth?.csrfToken?.trim() || null;
  const [organizations, setOrganizations] = useState<AdminOrganization[]>([]);
  const [groups, setGroups] = useState<AdminStudentGroup[]>([]);
  const [curators, setCurators] = useState<AdminCurator[]>([]);
  const [organizers, setOrganizers] = useState<AdminOrganizer[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [newOrganizationName, setNewOrganizationName] = useState('');
  const [editingOrganizationId, setEditingOrganizationId] = useState<string | null>(null);
  const [organizationDraft, setOrganizationDraft] = useState('');
  const [newGroupName, setNewGroupName] = useState('');
  const [editingGroupId, setEditingGroupId] = useState<string | null>(null);
  const [groupDraft, setGroupDraft] = useState('');

  useEffect(() => {
    if (!canManage) return undefined;
    const controller = new AbortController();
    setLoading(true);
    setLoadError(null);
    void Promise.all([
      listAdminOrganizations(controller.signal),
      listAdminGroups(controller.signal),
      listAdminCurators(controller.signal),
      listAdminOrganizers(controller.signal),
    ]).then(([nextOrganizations, nextGroups, nextCurators, nextOrganizers]) => {
      if (controller.signal.aborted) return;
      setOrganizations(nextOrganizations);
      setGroups(nextGroups);
      setCurators(nextCurators);
      setOrganizers(nextOrganizers);
    }).catch((requestError: unknown) => {
      if (!controller.signal.aborted) setLoadError(getErrorMessage(requestError));
    }).finally(() => {
      if (!controller.signal.aborted) setLoading(false);
    });
    return () => controller.abort();
  }, [canManage, reload]);

  const requireCsrfToken = (): string | null => {
    if (!csrfToken) {
      setError(csrfMessage);
      return null;
    }
    return csrfToken;
  };

  const createOrganization = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const token = requireCsrfToken();
    if (!token) return;
    if (!newOrganizationName.trim()) {
      setError('Введите название организации.');
      return;
    }
    if (newOrganizationName.trim().length > 160) {
      setError('Название организации не должно превышать 160 символов.');
      return;
    }
    setBusyAction('organization:create');
    setError(null);
    setNotice(null);
    try {
      const created = await createAdminOrganization(newOrganizationName, token);
      setOrganizations((current) => [...current, created].sort((a, b) => a.name.localeCompare(b.name, 'ru')));
      setNewOrganizationName('');
      setNotice('Организация создана.');
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setBusyAction(null);
    }
  };

  const renameOrganization = async (event: FormEvent<HTMLFormElement>, organizationId: string) => {
    event.preventDefault();
    const token = requireCsrfToken();
    if (!token) return;
    if (!organizationDraft.trim()) {
      setError('Введите название организации.');
      return;
    }
    if (organizationDraft.trim().length > 160) {
      setError('Название организации не должно превышать 160 символов.');
      return;
    }
    setBusyAction('organization:update:' + organizationId);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateAdminOrganization(organizationId, organizationDraft, token);
      setOrganizations((current) => current.map((item) => item.id === organizationId ? updated : item));
      setEditingOrganizationId(null);
      setOrganizationDraft('');
      setNotice('Название организации обновлено.');
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setBusyAction(null);
    }
  };

  const createGroup = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const token = requireCsrfToken();
    if (!token) return;
    if (!newGroupName.trim()) {
      setError('Введите название учебной группы.');
      return;
    }
    if (newGroupName.trim().length > 64) {
      setError('Название учебной группы не должно превышать 64 символа.');
      return;
    }
    setBusyAction('group:create');
    setError(null);
    setNotice(null);
    try {
      const created = await createAdminGroup(newGroupName, token);
      setGroups((current) => [...current, created].sort((a, b) => a.name.localeCompare(b.name, 'ru')));
      setNewGroupName('');
      setNotice('Учебная группа создана.');
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setBusyAction(null);
    }
  };

  const renameGroup = async (event: FormEvent<HTMLFormElement>, groupId: string) => {
    event.preventDefault();
    const token = requireCsrfToken();
    if (!token) return;
    if (!groupDraft.trim()) {
      setError('Введите название учебной группы.');
      return;
    }
    if (groupDraft.trim().length > 64) {
      setError('Название учебной группы не должно превышать 64 символа.');
      return;
    }
    setBusyAction('group:update:' + groupId);
    setError(null);
    setNotice(null);
    try {
      const updated = await updateAdminGroup(groupId, groupDraft, token);
      setGroups((current) => current.map((item) => item.id === groupId ? updated : item));
      setEditingGroupId(null);
      setGroupDraft('');
      setNotice('Название учебной группы обновлено.');
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setBusyAction(null);
    }
  };

  const changeGroupCurator = async (group: AdminStudentGroup, curatorId: string) => {
    const token = requireCsrfToken();
    if (!token) return;
    const previousCuratorId = group.curator?.id ?? null;
    const nextCuratorId = curatorId || null;
    if (previousCuratorId === nextCuratorId) return;
    setBusyAction('group:curator:' + group.id);
    setError(null);
    setNotice(null);
    try {
      if (nextCuratorId) {
        const updated = await assignAdminGroupCurator(group.id, nextCuratorId, token);
        setGroups((current) => current.map((item) => item.id === group.id ? updated : item));
        setCurators((current) => adjustCuratorGroupCount(
          current,
          previousCuratorId,
          updated.curator?.id ?? nextCuratorId,
        ));
        setNotice(previousCuratorId ? 'Куратор группы заменён.' : 'Куратор назначен группе.');
      } else {
        await removeAdminGroupCurator(group.id, token);
        setGroups((current) => current.map((item) => item.id === group.id ? { ...item, curator: null } : item));
        setCurators((current) => adjustCuratorGroupCount(current, previousCuratorId, null));
        setNotice('Назначение куратора снято.');
      }
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setBusyAction(null);
    }
  };

  const changeOrganizerOrganization = async (organizer: AdminOrganizer, organizationId: string) => {
    const token = requireCsrfToken();
    if (!token) return;
    const previousOrganizationId = organizer.organizationId;
    if (!organizationId || previousOrganizationId === organizationId) return;
    setBusyAction('organizer:organization:' + organizer.id);
    setError(null);
    setNotice(null);
    try {
      const updated = await assignAdminOrganizerOrganization(organizer.id, organizationId, token);
      setOrganizers((current) => current.map((item) => item.id === organizer.id ? updated : item));
      setOrganizations((current) => adjustOrganizationOrganizerCount(
        current,
        previousOrganizationId,
        updated.organizationId ?? organizationId,
      ));
      setNotice('Организация организатора обновлена.');
    } catch (requestError) {
      setError(getErrorMessage(requestError));
    } finally {
      setBusyAction(null);
    }
  };

  if (!canManage) {
    return (
      <Card className="mt-8 border-border/70">
        <CardContent className="p-5">
          <p className="text-sm font-semibold">Недостаточно полномочий</p>
          <p className="mt-1 text-sm text-muted-foreground">Управление справочниками доступно только администраторам.</p>
        </CardContent>
      </Card>
    );
  }

  return (
    <section className="mt-8 space-y-4" aria-labelledby="admin-management-heading">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <Badge variant="secondary" className="mb-2 gap-1.5">
            <ShieldCheck className="size-3.5" aria-hidden="true" /> Управление доступом
          </Badge>
          <h2 id="admin-management-heading" className="text-2xl font-semibold tracking-tight">Управление справочниками</h2>
          <p className="mt-1 max-w-3xl text-sm leading-6 text-muted-foreground">
            Организации, учебные группы, кураторы и привязки организаторов. Изменения сохраняются на сервере.
          </p>
        </div>
        <Button type="button" size="sm" variant="outline" onClick={() => setReload((value) => value + 1)} disabled={loading || busyAction !== null}>
          <RefreshCw className="mr-2 size-3.5" /> Обновить данные
        </Button>
      </div>

      {error && <p className="rounded-xl border border-destructive/20 bg-destructive/5 px-4 py-3 text-sm text-destructive" role="alert">{error}</p>}
      {notice && <p className="rounded-xl border border-border bg-card px-4 py-3 text-sm" role="status">{notice}</p>}
      {!csrfToken && (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-4 py-3 text-sm" role="status">
          CSRF-токен отсутствует. Все операции изменения отключены до восстановления сессии.
        </p>
      )}

      {loading ? (
        <Card className="border-border/70"><CardContent className="p-6"><LoadingState label="Загружаем справочники…" /></CardContent></Card>
      ) : loadError ? (
        <ErrorState title="Не удалось загрузить справочники" description={loadError} onRetry={() => setReload((value) => value + 1)} />
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          <Card className="border-border/70 shadow-soft">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-3">
                <CardTitle className="flex items-center gap-2 text-lg"><Building2 className="size-5 text-primary" aria-hidden="true" /> Организации</CardTitle>
                <Badge variant="secondary">{organizations.length}</Badge>
              </div>
              <CardDescription>Название организации и число привязанных организаторов.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(event) => void createOrganization(event)}>
                <Input aria-label="Название новой организации" placeholder="Например, Студенческий союз" maxLength={160} value={newOrganizationName} onChange={(event) => setNewOrganizationName(event.target.value)} />
                <Button type="submit" className="shrink-0" disabled={busyAction !== null || !csrfToken || !newOrganizationName.trim()}>
                  {busyAction === 'organization:create' ? <LoaderCircle className="mr-2 size-4 animate-spin" /> : <Building2 className="mr-2 size-4" />}
                  Создать
                </Button>
              </form>

              {organizations.length === 0 ? (
                <EmptyState title="Организаций пока нет" description="Создайте первую организацию, чтобы назначать её организаторам." />
              ) : (
                <div className="space-y-2">
                  {organizations.map((organization) => (
                    <div key={organization.id} className="rounded-xl border border-border/70 p-3">
                      {editingOrganizationId === organization.id ? (
                        <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(event) => void renameOrganization(event, organization.id)}>
                          <Input aria-label="Новое название организации" maxLength={160} autoFocus value={organizationDraft} onChange={(event) => setOrganizationDraft(event.target.value)} />
                          <div className="flex gap-2">
                            <Button type="submit" size="sm" disabled={busyAction !== null || !csrfToken || !organizationDraft.trim()}>
                              {busyAction === 'organization:update:' + organization.id ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}
                              <span className="sr-only">Сохранить</span>
                            </Button>
                            <Button type="button" size="sm" variant="ghost" onClick={() => { setEditingOrganizationId(null); setOrganizationDraft(''); }} disabled={busyAction !== null}>
                              <X className="size-4" /><span className="sr-only">Отмена</span>
                            </Button>
                          </div>
                        </form>
                      ) : (
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                          <div className="min-w-0">
                            <p className="break-words text-sm font-semibold">{organization.name}</p>
                            <p className="mt-1 text-xs text-muted-foreground">Организаторов: {organization.organizerCount}</p>
                          </div>
                          <Button type="button" size="sm" variant="outline" onClick={() => { setEditingOrganizationId(organization.id); setOrganizationDraft(organization.name); }} disabled={busyAction !== null}>
                            <Pencil className="mr-2 size-3.5" /> Переименовать
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border-border/70 shadow-soft">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-3">
                <CardTitle className="flex items-center gap-2 text-lg"><GraduationCap className="size-5 text-primary" aria-hidden="true" /> Учебные группы</CardTitle>
                <Badge variant="secondary">{groups.length}</Badge>
              </div>
              <CardDescription>Количество студентов и действующее назначение куратора.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(event) => void createGroup(event)}>
                <Input aria-label="Название новой учебной группы" placeholder="Например, ИС-21" maxLength={64} value={newGroupName} onChange={(event) => setNewGroupName(event.target.value)} />
                <Button type="submit" className="shrink-0" disabled={busyAction !== null || !csrfToken || !newGroupName.trim()}>
                  {busyAction === 'group:create' ? <LoaderCircle className="mr-2 size-4 animate-spin" /> : <GraduationCap className="mr-2 size-4" />}
                  Создать
                </Button>
              </form>

              {groups.length === 0 ? (
                <EmptyState title="Учебных групп пока нет" description="Создайте группу, чтобы назначить ей куратора." />
              ) : (
                <div className="space-y-2">
                  {groups.map((group) => (
                    <div key={group.id} className="rounded-xl border border-border/70 p-3">
                      {editingGroupId === group.id ? (
                        <form className="flex flex-col gap-2 sm:flex-row" onSubmit={(event) => void renameGroup(event, group.id)}>
                          <Input aria-label="Новое название учебной группы" maxLength={64} autoFocus value={groupDraft} onChange={(event) => setGroupDraft(event.target.value)} />
                          <div className="flex gap-2">
                            <Button type="submit" size="sm" disabled={busyAction !== null || !csrfToken || !groupDraft.trim()}>
                              {busyAction === 'group:update:' + group.id ? <LoaderCircle className="size-4 animate-spin" /> : <Save className="size-4" />}
                              <span className="sr-only">Сохранить</span>
                            </Button>
                            <Button type="button" size="sm" variant="ghost" onClick={() => { setEditingGroupId(null); setGroupDraft(''); }} disabled={busyAction !== null}>
                              <X className="size-4" /><span className="sr-only">Отмена</span>
                            </Button>
                          </div>
                        </form>
                      ) : (
                        <>
                          <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                            <div className="min-w-0">
                              <p className="break-words text-sm font-semibold">{group.name}</p>
                              <p className="mt-1 text-xs text-muted-foreground">Студентов: {group.studentCount}</p>
                            </div>
                            <Button type="button" size="sm" variant="outline" onClick={() => { setEditingGroupId(group.id); setGroupDraft(group.name); }} disabled={busyAction !== null}>
                              <Pencil className="mr-2 size-3.5" /> Переименовать
                            </Button>
                          </div>
                          <div className="mt-3 grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                            <label className="min-w-0">
                              <span className="mb-1 block text-xs font-medium text-muted-foreground">Куратор: {group.curator?.fullName ?? 'не назначен'}</span>
                              <select
                                className={selectClassName}
                                aria-label={'Куратор группы ' + group.name}
                                value={group.curator?.id ?? ''}
                                disabled={busyAction !== null || !csrfToken || curators.length === 0}
                                onChange={(event) => void changeGroupCurator(group, event.target.value)}
                              >
                                <option value="">Без куратора</option>
                                {curators.map((curator) => <option key={curator.id} value={curator.id}>{curator.fullName} · {curator.email}</option>)}
                              </select>
                            </label>
                            {group.curator && (
                              <Button type="button" size="sm" variant="outline" onClick={() => void changeGroupCurator(group, '')} disabled={busyAction !== null || !csrfToken}>
                                Снять назначение
                              </Button>
                            )}
                          </div>
                          {curators.length === 0 && <p className="mt-2 text-xs text-muted-foreground">В системе пока нет кураторов.</p>}
                        </>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border-border/70 shadow-soft">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-3">
                <CardTitle className="flex items-center gap-2 text-lg"><ShieldCheck className="size-5 text-primary" aria-hidden="true" /> Кураторы</CardTitle>
                <Badge variant="secondary">{curators.length}</Badge>
              </div>
              <CardDescription>Число учебных групп, закреплённых за каждым куратором.</CardDescription>
            </CardHeader>
            <CardContent>
              {curators.length === 0 ? (
                <EmptyState title="Кураторов пока нет" description="После назначения роли куратора пользователь появится в этом списке." />
              ) : (
                <div className="space-y-2">
                  {curators.map((curator) => (
                    <div key={curator.id} className="flex flex-col gap-2 rounded-xl border border-border/70 p-3 sm:flex-row sm:items-center sm:justify-between">
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><UserRound className="size-4" aria-hidden="true" /></span>
                        <div className="min-w-0">
                          <p className="break-words text-sm font-semibold">{curator.fullName}</p>
                          <p className="break-all text-xs text-muted-foreground">{curator.email}</p>
                        </div>
                      </div>
                      <Badge variant="secondary">{curator.assignedGroupCount} групп</Badge>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <Card className="border-border/70 shadow-soft">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-3">
                <CardTitle className="flex items-center gap-2 text-lg"><UsersRound className="size-5 text-primary" aria-hidden="true" /> Организаторы</CardTitle>
                <Badge variant="secondary">{organizers.length}</Badge>
              </div>
              <CardDescription>Просмотр текущей организации и изменение привязки.</CardDescription>
            </CardHeader>
            <CardContent>
              {organizers.length === 0 ? (
                <EmptyState title="Организаторов пока нет" description="Зарегистрированные организаторы появятся здесь автоматически." />
              ) : (
                <div className="space-y-2">
                  {organizers.map((organizer) => (
                    <div key={organizer.id} className="flex flex-col gap-3 rounded-xl border border-border/70 p-3">
                      <div className="min-w-0">
                        <p className="break-words text-sm font-semibold">{organizer.fullName}</p>
                        <p className="break-all text-xs text-muted-foreground">{organizer.email}</p>
                        <p className="mt-1 text-xs text-muted-foreground">Сейчас: {organizer.organizationName ?? 'организация не назначена'}</p>
                      </div>
                      <label className="grid gap-1 text-xs font-medium text-muted-foreground sm:grid-cols-[130px_minmax(0,1fr)] sm:items-center">
                        <span>Назначить организацию</span>
                        <select
                          className={selectClassName}
                          aria-label={'Организация для ' + organizer.fullName}
                          value={organizer.organizationId ?? ''}
                          disabled={busyAction !== null || !csrfToken || organizations.length === 0}
                          onChange={(event) => void changeOrganizerOrganization(organizer, event.target.value)}
                        >
                          <option value="" disabled>Выберите организацию</option>
                          {organizations.map((organization) => <option key={organization.id} value={organization.id}>{organization.name}</option>)}
                        </select>
                      </label>
                      {organizations.length === 0 && <p className="text-xs text-muted-foreground">Сначала создайте организацию.</p>}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </section>
  );
}
