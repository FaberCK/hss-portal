'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { type Locale, type Me, type Session, type UpdateMeInput } from '@portal/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFormatter, useTranslations } from 'next-intl';
import { useId, useMemo } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { EmailChangeForm } from '@/components/email-change-form';
import { FormField } from '@/components/form-field';
import { autonym } from '@/components/language-switcher';
import { ChangePasswordForm } from '@/components/portal/change-password-form';
import { LoadError, PageSkeleton } from '@/components/portal/states';
import { signOut } from '@/components/portal/user-menu';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { NativeSelect } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { api, unwrap } from '@/lib/api/client';
import { sessionKeys, useMe } from '@/lib/session';
import { useErrorMessage } from '@/lib/use-error-message';

/** Saves part of the profile and refreshes the cached `/me`. */
function useUpdateMe() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateMeInput) => unwrap(api.PATCH('/api/v1/me', { body })),
    onSuccess: (me) => queryClient.setQueryData(sessionKeys.me, me),
  });
}

const detailsSchema = z.object({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().min(1).max(100),
  phone: z.union([
    z.literal(''),
    z
      .string()
      .trim()
      .regex(/^\+?[0-9 ()-]{3,}$/)
      .max(40),
  ]),
});
type DetailsValues = z.infer<typeof detailsSchema>;

/** Name and phone. The e-mail is the login and is changed by administrators only. */
function DetailsCard({ me }: { me: Me }) {
  const t = useTranslations('portal.profile.details');
  const errorMessage = useErrorMessage();
  const update = useUpdateMe();
  const form = useForm<DetailsValues>({
    resolver: zodResolver(detailsSchema),
    defaultValues: { firstName: me.firstName, lastName: me.lastName, phone: me.phone ?? '' },
  });
  const { errors } = form.formState;

  return (
    <Card className="flex flex-col gap-4">
      <div>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </div>
      <form
        method="post"
        noValidate
        className="flex max-w-md flex-col gap-4"
        onSubmit={(event) =>
          void form.handleSubmit((values) =>
            update.mutate({ ...values, phone: values.phone === '' ? null : values.phone }),
          )(event)
        }
      >
        {update.isError ? <Alert tone="error">{errorMessage(update.error)}</Alert> : null}
        {update.isSuccess ? <Alert tone="success">{t('saved')}</Alert> : null}
        <FormField label={t('eid')} value={me.eid ?? ''} readOnly disabled />
        <FormField label={t('email')} value={me.email} readOnly disabled />
        <FormField
          label={t('firstName')}
          autoComplete="given-name"
          error={errors.firstName}
          {...form.register('firstName')}
        />
        <FormField
          label={t('lastName')}
          autoComplete="family-name"
          error={errors.lastName}
          {...form.register('lastName')}
        />
        <FormField
          label={t('phone')}
          type="tel"
          autoComplete="tel"
          error={errors.phone}
          {...form.register('phone')}
        />
        <div>
          <SaveButton pending={update.isPending} />
        </div>
      </form>
    </Card>
  );
}

function SaveButton({ pending }: { pending: boolean }) {
  const t = useTranslations('common.actions');
  return (
    <Button type="submit" disabled={pending}>
      {t('save')}
    </Button>
  );
}

/**
 * Language and time zone (plan.md section 9.1). "Organization default" stores null, so
 * later changes of the organization's defaults apply. After saving, the portal shell
 * aligns the cookies with the new profile and re-renders in the new language.
 */
function PreferencesCard({ me, locales }: { me: Me; locales: Locale[] }) {
  const t = useTranslations('portal.profile.preferences');
  const errorMessage = useErrorMessage();
  const update = useUpdateMe();
  const languageId = useId();
  const timezoneId = useId();
  const timeZones = useMemo(() => Intl.supportedValuesOf('timeZone'), []);

  return (
    <Card className="flex flex-col gap-4">
      <div>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </div>
      <form
        method="post"
        className="flex max-w-md flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const locale = data.get('locale');
          const timezone = data.get('timezone');
          update.mutate({
            locale: typeof locale === 'string' && locale !== '' ? (locale as Locale) : null,
            timezone: typeof timezone === 'string' && timezone !== '' ? timezone : null,
          });
        }}
      >
        {update.isError ? <Alert tone="error">{errorMessage(update.error)}</Alert> : null}
        {update.isSuccess ? <Alert tone="success">{t('saved')}</Alert> : null}
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={languageId}>{t('language')}</Label>
          <NativeSelect id={languageId} name="locale" defaultValue={me.locale ?? ''}>
            <option value="">{t('organizationDefault')}</option>
            {locales.map((locale) => (
              <option key={locale} value={locale} lang={locale}>
                {autonym(locale)}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={timezoneId}>{t('timezone')}</Label>
          <NativeSelect id={timezoneId} name="timezone" defaultValue={me.timezone ?? ''}>
            <option value="">{t('organizationDefault')}</option>
            {timeZones.map((zone) => (
              <option key={zone} value={zone}>
                {zone}
              </option>
            ))}
          </NativeSelect>
        </div>
        <div>
          <SaveButton pending={update.isPending} />
        </div>
      </form>
    </Card>
  );
}

/** Signed-in devices with per-device and global sign-out. */
function SessionsCard() {
  const t = useTranslations('portal.profile.sessions');
  const format = useFormatter();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const sessions = useQuery({
    queryKey: sessionKeys.sessions,
    queryFn: (): Promise<{ items: Session[] }> => unwrap(api.GET('/api/v1/me/sessions')),
  });
  const revoke = useMutation({
    mutationFn: (id: string) =>
      unwrap(api.DELETE('/api/v1/me/sessions/{id}', { params: { path: { id } } })),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: sessionKeys.sessions }),
  });
  const revokeAll = useMutation({
    mutationFn: () => unwrap(api.POST('/api/v1/auth/logout-all')),
    onSuccess: () => signOut(),
  });
  const when = (iso: string) =>
    format.dateTime(new Date(iso), { dateStyle: 'medium', timeStyle: 'short' });

  return (
    <Card className="flex flex-col gap-4">
      <div>
        <CardTitle>{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </div>
      {revoke.isError || revokeAll.isError ? (
        <Alert tone="error">{errorMessage(revoke.error ?? revokeAll.error)}</Alert>
      ) : null}
      {revoke.isSuccess ? <Alert tone="success">{t('revoked')}</Alert> : null}
      {sessions.isPending ? (
        <PageSkeleton />
      ) : sessions.isError ? (
        <LoadError message={errorMessage(sessions.error)} onRetry={() => void sessions.refetch()} />
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {sessions.data.items.map((session) => (
            <li key={session.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
              <div className="flex min-w-0 flex-col gap-0.5">
                <span className="truncate text-sm font-medium">
                  {session.userAgent ?? t('unknownDevice')}
                </span>
                <span className="text-xs text-muted-foreground">
                  {t('signedIn', { date: when(session.createdAt) })} ·{' '}
                  {t('lastUsed', { date: when(session.lastUsedAt) })}
                  {session.ip ? ` · ${session.ip}` : ''}
                </span>
              </div>
              {session.current ? (
                <span className="text-xs font-medium">{t('current')}</span>
              ) : (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={revoke.isPending}
                  onClick={() => revoke.mutate(session.id)}
                >
                  {t('revoke')}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <div>
        <Button
          variant="destructive"
          disabled={revokeAll.isPending}
          onClick={() => revokeAll.mutate()}
        >
          {t('revokeAll')}
        </Button>
      </div>
    </Card>
  );
}

/**
 * Profile page (plan.md section 11): details, language and time zone, e-mail address
 * (confirmed through the new address, Phase 6a), password, devices.
 */
export function Profile({ locales }: { locales: Locale[] }) {
  const t = useTranslations('portal.profile');
  const me = useMe();
  if (!me.data) return <PageSkeleton />;

  return (
    <div className="flex flex-col gap-6">
      <h1 className="text-2xl font-bold tracking-tight">{t('title')}</h1>
      <DetailsCard me={me.data} />
      <PreferencesCard me={me.data} locales={locales} />
      <Card className="flex flex-col gap-4">
        <div>
          <CardTitle>{t('emailChange.title')}</CardTitle>
          <CardDescription>{t('emailChange.description')}</CardDescription>
        </div>
        <EmailChangeForm target="own" currentEmail={me.data.email} />
      </Card>
      <Card className="flex flex-col gap-4">
        <div>
          <CardTitle>{t('password.title')}</CardTitle>
          <CardDescription>{t('password.description')}</CardDescription>
        </div>
        <ChangePasswordForm />
      </Card>
      <SessionsCard />
    </div>
  );
}
