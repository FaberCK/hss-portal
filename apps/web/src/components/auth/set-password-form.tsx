'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { newPasswordSchema, PASSWORD_MIN_LENGTH } from '@portal/shared';
import { useMutation } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { api, unwrap } from '@/lib/api/client';
import { loginPath } from '@/lib/return-to';
import { useLinkToken } from '@/lib/use-link-token';
import { useErrorMessage } from '@/lib/use-error-message';

/** New password typed twice; the message names the translation key (see FormField). */
const schema = z
  .object({ password: newPasswordSchema, confirmPassword: z.string() })
  .refine((v) => v.password === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'mismatch',
  });
type Values = z.infer<typeof schema>;

/** Props of {@link SetPasswordForm}. */
export interface SetPasswordFormProps {
  /** `reset`: forgot-password link; `invitation`: first password of an invited account. */
  mode: 'reset' | 'invitation';
}

/** Sets a password with a one-time e-mail link (password reset or invitation). */
export function SetPasswordForm({ mode }: SetPasswordFormProps) {
  const t = useTranslations('auth.setPassword');
  const errorMessage = useErrorMessage();
  const token = useLinkToken();
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { password: '', confirmPassword: '' },
  });
  const submit = useMutation({
    mutationFn: ({ password }: Values) =>
      unwrap(
        api.POST(
          mode === 'reset' ? '/api/v1/auth/reset-password' : '/api/v1/auth/accept-invitation',
          {
            body: { token: token ?? '', password },
          },
        ),
      ),
    onSuccess: () => {
      window.location.assign(
        loginPath(undefined, mode === 'reset' ? 'passwordReset' : 'invitationAccepted'),
      );
    },
  });
  const { errors } = form.formState;

  return (
    <Card className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <CardTitle as="h1">{mode === 'reset' ? t('resetTitle') : t('invitationTitle')}</CardTitle>
        <CardDescription>
          {mode === 'reset' ? t('resetDescription') : t('invitationDescription')}
        </CardDescription>
      </div>
      {token === null ? (
        <Alert tone="error">{t('missingToken')}</Alert>
      ) : (
        <form
          method="post"
          noValidate
          className="flex flex-col gap-4"
          onSubmit={(event) => void form.handleSubmit((values) => submit.mutate(values))(event)}
        >
          {submit.isError ? <Alert tone="error">{errorMessage(submit.error)}</Alert> : null}
          <FormField
            label={t('newPassword')}
            type="password"
            autoComplete="new-password"
            autoFocus
            hint={t('hint', { min: PASSWORD_MIN_LENGTH })}
            error={errors.password}
            {...form.register('password')}
          />
          <FormField
            label={t('confirmPassword')}
            type="password"
            autoComplete="new-password"
            error={errors.confirmPassword}
            {...form.register('confirmPassword')}
          />
          <Button
            type="submit"
            disabled={token === undefined || submit.isPending || submit.isSuccess}
          >
            {t('submit')}
          </Button>
        </form>
      )}
    </Card>
  );
}
