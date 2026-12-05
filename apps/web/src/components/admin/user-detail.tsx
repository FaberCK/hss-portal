'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import {
  eidSchema,
  globalRoleSchema,
  personNameSchema,
  type UpdateUserInput,
  type User,
} from '@portal/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, History } from 'lucide-react';
import Link from 'next/link';
import { useFormatter, useTranslations } from 'next-intl';
import { useId, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { ConfirmDialog } from '@/components/admin/confirm-dialog';
import { useEnabledLocales } from '@/components/admin/locales-context';
import { UserStatusBadge } from '@/components/admin/status-badge';
import { UserAdminScopes } from '@/components/admin/user-admin-scopes';
import { UserGrants } from '@/components/admin/user-grants';
import { UserMemberships } from '@/components/admin/user-memberships';
import { EmailChangeForm } from '@/components/email-change-form';
import { FormField } from '@/components/form-field';
import { autonym } from '@/components/language-switcher';
import { LoadError, PageSkeleton } from '@/components/portal/states';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { NativeSelect } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useAdminPermissions } from '@/lib/admin/permissions';
import { adminKeys, useUser } from '@/lib/admin/queries';
import { api, unwrap } from '@/lib/api/client';
import { useErrorMessage } from '@/lib/use-error-message';

/**
 * One user (plan.md section 11): account details, account actions, departments, Admin
 * scope (Super Admins, for Admin accounts) and module access. Sections an administrator
 * cannot change are shown read-only; the API enforces the same rules.
 */
export function UserDetail({ id }: { id: string }) {
  const t = useTranslations('admin.users');
  const roles = useTranslations('portal.roles');
  const errorMessage = useErrorMessage();
  const user = useUser(id);
  const permissions = useAdminPermissions();

  if (user.isPending || permissions.pending) return <PageSkeleton />;
  if (user.isError) {
    return <LoadError message={errorMessage(user.error)} onRetry={() => void user.refetch()} />;
  }
  const data = user.data;
  const editable = permissions.canEditUser(data);
  const isSelf = data.id === permissions.selfId;

  return (
    <div className="flex flex-col gap-6">
      <Link
        href="/admin/users"
        className="flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4 rtl:rotate-180" /> {t('detail.back')}
      </Link>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-bold tracking-tight">
            {data.firstName} {data.lastName}
          </h1>
          <p className="flex flex-wrap items-center gap-2 text-muted-foreground">
            <span>{data.eid ?? t('eidMissing')}</span>
            <span>{data.email}</span>
            <span>{roles(data.globalRole)}</span>
            <UserStatusBadge status={data.status} />
          </p>
        </div>
        <Button asChild variant="outline">
          <Link href={`/admin/audit?entityType=USER&entityId=${data.id}`}>
            <History /> {t('detail.history')}
          </Link>
        </Button>
      </div>
      {isSelf ? (
        <Alert>{t('detail.self')}</Alert>
      ) : !editable ? (
        <Alert>{t('detail.readOnly')}</Alert>
      ) : null}
      <AccountCard user={data} editable={editable} />
      {editable ? <ActionsCard user={data} /> : null}
      {editable ? (
        <Card className="flex flex-col gap-4">
          <div>
            <CardTitle>{t('emailChange.title')}</CardTitle>
            <CardDescription>{t('emailChange.description')}</CardDescription>
          </div>
          <EmailChangeForm target={{ userId: data.id }} currentEmail={data.email} />
        </Card>
      ) : null}
      <UserMemberships user={data} editable={editable} />
      {permissions.isSuperAdmin && data.globalRole === 'ADMIN' ? (
        <UserAdminScopes user={data} />
      ) : null}
      <UserGrants user={data} editable={editable} />
    </div>
  );
}

const accountSchema = z.object({
  eid: eidSchema,
  firstName: personNameSchema,
  lastName: personNameSchema,
  phone: z.union([
    z.literal(''),
    z
      .string()
      .trim()
      .regex(/^\+?[0-9 ()-]{3,}$/)
      .max(40),
  ]),
  globalRole: globalRoleSchema,
  locale: z.string(),
  timezone: z.string(),
});
type AccountValues = z.input<typeof accountSchema>;
type AccountOutput = z.output<typeof accountSchema>;

function AccountCard({ user, editable }: { user: User; editable: boolean }) {
  const t = useTranslations('admin.users');
  const common = useTranslations('admin.common');
  const roles = useTranslations('portal.roles');
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const permissions = useAdminPermissions();
  const locales = useEnabledLocales();
  const timeZones = useMemo(() => Intl.supportedValuesOf('timeZone'), []);
  const ids = { role: useId(), locale: useId(), timezone: useId() };
  const form = useForm<AccountValues, unknown, AccountOutput>({
    resolver: zodResolver(accountSchema),
    defaultValues: {
      eid: user.eid ?? '',
      firstName: user.firstName,
      lastName: user.lastName,
      phone: user.phone ?? '',
      globalRole: user.globalRole,
      locale: user.locale ?? '',
      timezone: user.timezone ?? '',
    },
  });
  const { errors, dirtyFields } = form.formState;
  const save = useMutation({
    mutationFn: (values: AccountOutput) => {
      const all: UpdateUserInput = {
        eid: values.eid,
        firstName: values.firstName,
        lastName: values.lastName,
        phone: values.phone === '' ? null : values.phone,
        globalRole: values.globalRole,
        locale: values.locale === '' ? null : (values.locale as UpdateUserInput['locale']),
        timezone: values.timezone === '' ? null : values.timezone,
      };
      // Only changed fields: an Admin must not even mention the role.
      const body = Object.fromEntries(
        Object.entries(all).filter(([key]) => dirtyFields[key as keyof AccountValues]),
      ) as UpdateUserInput;
      return unwrap(api.PATCH('/api/v1/users/{id}', { params: { path: { id: user.id } }, body }));
    },
    onSuccess: async (updated) => {
      form.reset({
        eid: updated.eid ?? '',
        firstName: updated.firstName,
        lastName: updated.lastName,
        phone: updated.phone ?? '',
        globalRole: updated.globalRole,
        locale: updated.locale ?? '',
        timezone: updated.timezone ?? '',
      });
      await queryClient.invalidateQueries({ queryKey: adminKeys.all });
    },
  });

  return (
    <Card className="flex flex-col gap-4">
      <div>
        <CardTitle>{t('detail.detailsTitle')}</CardTitle>
        <CardDescription>{t('detail.detailsDescription')}</CardDescription>
      </div>
      <p className="flex flex-wrap gap-x-4 text-sm text-muted-foreground">
        <span>
          {t('detail.lastLogin', {
            date: user.lastLoginAt
              ? format.dateTime(new Date(user.lastLoginAt), {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })
              : t('never'),
          })}
        </span>
        {user.lockedUntil ? (
          <span>
            {t('detail.lockedUntil', {
              date: format.dateTime(new Date(user.lockedUntil), { timeStyle: 'short' }),
            })}
          </span>
        ) : null}
      </p>
      <form
        method="post"
        noValidate
        className="flex max-w-xl flex-col gap-4"
        onSubmit={(event) => void form.handleSubmit((values) => save.mutate(values))(event)}
      >
        <fieldset disabled={!editable} className="flex flex-col gap-4">
          {save.isError ? <Alert tone="error">{errorMessage(save.error)}</Alert> : null}
          {save.isSuccess && !form.formState.isDirty ? (
            <Alert tone="success">{common('saved')}</Alert>
          ) : null}
          {user.eid === null ? <Alert>{t('detail.eidMissing')}</Alert> : null}
          <FormField
            label={t('form.eid')}
            hint={t('form.eidHint')}
            autoComplete="off"
            className="uppercase"
            maxLength={10}
            error={errors.eid}
            {...form.register('eid')}
          />
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField
              label={t('form.firstName')}
              error={errors.firstName}
              {...form.register('firstName')}
            />
            <FormField
              label={t('form.lastName')}
              error={errors.lastName}
              {...form.register('lastName')}
            />
          </div>
          <FormField
            label={t('form.phone')}
            type="tel"
            error={errors.phone}
            {...form.register('phone')}
          />
          {permissions.isSuperAdmin ? (
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={ids.role}>{t('form.role')}</Label>
              <NativeSelect id={ids.role} {...form.register('globalRole')}>
                {globalRoleSchema.options.map((value) => (
                  <option key={value} value={value}>
                    {roles(value)}
                  </option>
                ))}
              </NativeSelect>
            </div>
          ) : null}
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={ids.locale}>{t('form.language')}</Label>
              <NativeSelect id={ids.locale} {...form.register('locale')}>
                <option value="">{t('form.organizationDefault')}</option>
                {locales.map((locale) => (
                  <option key={locale} value={locale} lang={locale}>
                    {autonym(locale)}
                  </option>
                ))}
              </NativeSelect>
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={ids.timezone}>{t('form.timezone')}</Label>
              <NativeSelect id={ids.timezone} {...form.register('timezone')}>
                <option value="">{t('form.organizationDefault')}</option>
                {timeZones.map((zone) => (
                  <option key={zone} value={zone}>
                    {zone}
                  </option>
                ))}
              </NativeSelect>
            </div>
          </div>
          {editable ? (
            <div>
              <Button type="submit" disabled={save.isPending || !form.formState.isDirty}>
                {common('actions.save')}
              </Button>
            </div>
          ) : null}
        </fieldset>
      </form>
    </Card>
  );
}

type AccountAction = 'disable' | 'enable' | 'reset' | 'invite';

/** Disable/enable, password reset e-mail, repeated invitation. */
function ActionsCard({ user }: { user: User }) {
  const t = useTranslations('admin.users.actions');
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const [confirmDisable, setConfirmDisable] = useState(false);
  const run = useMutation({
    mutationFn: async (action: AccountAction): Promise<AccountAction> => {
      const params = { path: { id: user.id } };
      if (action === 'disable') await unwrap(api.POST('/api/v1/users/{id}/disable', { params }));
      if (action === 'enable') await unwrap(api.POST('/api/v1/users/{id}/enable', { params }));
      if (action === 'reset') {
        await unwrap(api.POST('/api/v1/users/{id}/reset-password', { params }));
      }
      if (action === 'invite') await unwrap(api.POST('/api/v1/users/{id}/invite', { params }));
      return action;
    },
    onSuccess: async () => {
      setConfirmDisable(false);
      await queryClient.invalidateQueries({ queryKey: adminKeys.all });
    },
  });
  const done = run.isSuccess ? run.data : undefined;
  const message =
    done === 'disable'
      ? t('disabled')
      : done === 'enable'
        ? t('enabled')
        : done === 'reset'
          ? t('resetSent')
          : done === 'invite'
            ? t('inviteSent')
            : null;

  return (
    <Card className="flex flex-col gap-4">
      <CardTitle>{t('title')}</CardTitle>
      {run.isError && !confirmDisable ? (
        <Alert tone="error">{errorMessage(run.error)}</Alert>
      ) : null}
      {message ? <Alert tone="success">{message}</Alert> : null}
      <div className="flex flex-wrap gap-2">
        {user.status === 'DISABLED' ? (
          <Button variant="outline" disabled={run.isPending} onClick={() => run.mutate('enable')}>
            {t('enable')}
          </Button>
        ) : (
          <Button
            variant="outline"
            disabled={run.isPending}
            onClick={() => {
              run.reset();
              setConfirmDisable(true);
            }}
          >
            {t('disable')}
          </Button>
        )}
        {user.status === 'INVITED' ? (
          <Button variant="outline" disabled={run.isPending} onClick={() => run.mutate('invite')}>
            {t('invite')}
          </Button>
        ) : null}
        {user.status === 'ACTIVE' || user.status === 'LOCKED' ? (
          <Button variant="outline" disabled={run.isPending} onClick={() => run.mutate('reset')}>
            {t('resetPassword')}
          </Button>
        ) : null}
      </div>
      <ConfirmDialog
        open={confirmDisable}
        onOpenChange={setConfirmDisable}
        title={t('disableTitle', { name: `${user.firstName} ${user.lastName}` })}
        description={t('disableDescription')}
        confirmLabel={t('disable')}
        pending={run.isPending}
        error={run.isError ? errorMessage(run.error) : null}
        onConfirm={() => run.mutate('disable')}
      />
    </Card>
  );
}
