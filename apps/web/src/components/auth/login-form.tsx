'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { type LoginInput, loginSchema } from '@portal/shared';
import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { syncPreferencesAction } from '@/i18n/actions';
import { api, unwrap } from '@/lib/api/client';
import { type LoginReason } from '@/lib/return-to';
import { useErrorMessage } from '@/lib/use-error-message';
import { useHydrated } from '@/lib/use-hydrated';

/** Props of {@link LoginForm}. */
export interface LoginFormProps {
  /** Validated same-site path to open after signing in. */
  returnTo: string;
  /** Notice explaining why the user is here. */
  reason?: LoginReason;
}

/**
 * Sign-in form. On success the language/time-zone cookies are aligned with the profile
 * and the browser navigates (full load) to `returnTo`, so the next page renders in the
 * user's language.
 */
export function LoginForm({ returnTo, reason }: LoginFormProps) {
  const t = useTranslations('auth.login');
  const hydrated = useHydrated();
  const errorMessage = useErrorMessage();
  const form = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    defaultValues: { login: '', password: '' },
  });
  const login = useMutation({
    mutationFn: (body: LoginInput) => unwrap(api.POST('/api/v1/auth/login', { body })),
    onSuccess: async (me) => {
      await syncPreferencesAction(me);
      window.location.assign(returnTo);
    },
  });
  const { errors } = form.formState;

  return (
    <Card className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <CardTitle as="h1">{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </div>
      {reason && !login.isError ? (
        <Alert tone={reason === 'expired' ? 'info' : 'success'}>{t(`reasons.${reason}`)}</Alert>
      ) : null}
      {login.isError ? <Alert tone="error">{errorMessage(login.error)}</Alert> : null}
      <form
        method="post"
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => void form.handleSubmit((values) => login.mutate(values))(event)}
      >
        <FormField
          label={t('login')}
          hint={t('loginHint')}
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          autoFocus
          error={errors.login}
          {...form.register('login')}
        />
        <FormField
          label={t('password')}
          type="password"
          autoComplete="current-password"
          error={errors.password}
          {...form.register('password')}
        />
        <Button type="submit" disabled={!hydrated || login.isPending || login.isSuccess}>
          {t('submit')}
        </Button>
      </form>
      <Link href="/forgot-password" className="text-sm underline-offset-4 hover:underline">
        {t('forgotPassword')}
      </Link>
    </Card>
  );
}
