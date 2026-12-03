'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { type ForgotPasswordInput, forgotPasswordSchema } from '@portal/shared';
import { useMutation } from '@tanstack/react-query';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { api, unwrap } from '@/lib/api/client';
import { useErrorMessage } from '@/lib/use-error-message';
import { useHydrated } from '@/lib/use-hydrated';

/**
 * Requests a password-reset e-mail. The API answers the same way whether or not the
 * address has an account, and so does this page (no account enumeration).
 */
export function ForgotPasswordForm() {
  const t = useTranslations('auth.forgot');
  const hydrated = useHydrated();
  const errorMessage = useErrorMessage();
  const form = useForm<ForgotPasswordInput>({
    resolver: zodResolver(forgotPasswordSchema),
    defaultValues: { email: '' },
  });
  const request = useMutation({
    mutationFn: (body: ForgotPasswordInput) =>
      unwrap(api.POST('/api/v1/auth/forgot-password', { body })),
  });

  return (
    <Card className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <CardTitle as="h1">{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </div>
      {request.isSuccess ? (
        <Alert tone="success">{t('sent')}</Alert>
      ) : (
        <form
          method="post"
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => void form.handleSubmit((values) => request.mutate(values))(event)}
        >
          {request.isError ? <Alert tone="error">{errorMessage(request.error)}</Alert> : null}
          <FormField
            label={t('email')}
            type="email"
            autoComplete="email"
            autoFocus
            error={form.formState.errors.email}
            {...form.register('email')}
          />
          <Button type="submit" disabled={!hydrated || request.isPending}>
            {t('submit')}
          </Button>
        </form>
      )}
      <Link href="/login" className="text-sm underline-offset-4 hover:underline">
        {t('backToLogin')}
      </Link>
    </Card>
  );
}
