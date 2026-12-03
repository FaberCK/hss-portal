'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { anyPasswordSchema, newPasswordSchema, PASSWORD_MIN_LENGTH } from '@portal/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { api, unwrap } from '@/lib/api/client';
import { sessionKeys } from '@/lib/session';
import { useErrorMessage } from '@/lib/use-error-message';
import { useHydrated } from '@/lib/use-hydrated';

const schema = z
  .object({
    currentPassword: anyPasswordSchema,
    newPassword: newPasswordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.newPassword === v.confirmPassword, {
    path: ['confirmPassword'],
    message: 'mismatch',
  });
type Values = z.infer<typeof schema>;

/**
 * Changes the own password (`POST /auth/change-password`); the API signs out every
 * other device. Used on the profile and on the forced change page.
 * @param props.onChanged Called after a successful change.
 */
export function ChangePasswordForm({ onChanged }: { onChanged?: () => void }) {
  const t = useTranslations('portal.profile.password');
  const hydrated = useHydrated();
  const errorMessage = useErrorMessage();
  const queryClient = useQueryClient();
  const form = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: { currentPassword: '', newPassword: '', confirmPassword: '' },
  });
  const change = useMutation({
    mutationFn: ({ currentPassword, newPassword }: Values) =>
      unwrap(api.POST('/api/v1/auth/change-password', { body: { currentPassword, newPassword } })),
    onSuccess: async () => {
      form.reset();
      await queryClient.invalidateQueries({ queryKey: sessionKeys.me });
      onChanged?.();
    },
  });
  const { errors } = form.formState;

  return (
    <form
      method="post"
      noValidate
      className="flex max-w-md flex-col gap-4"
      onSubmit={(event) => void form.handleSubmit((values) => change.mutate(values))(event)}
    >
      {change.isError ? <Alert tone="error">{errorMessage(change.error)}</Alert> : null}
      {change.isSuccess ? <Alert tone="success">{t('changed')}</Alert> : null}
      <FormField
        label={t('current')}
        type="password"
        autoComplete="current-password"
        error={errors.currentPassword}
        {...form.register('currentPassword')}
      />
      <FormField
        label={t('new')}
        type="password"
        autoComplete="new-password"
        hint={t('hint', { min: PASSWORD_MIN_LENGTH })}
        error={errors.newPassword}
        {...form.register('newPassword')}
      />
      <FormField
        label={t('confirm')}
        type="password"
        autoComplete="new-password"
        error={errors.confirmPassword}
        {...form.register('confirmPassword')}
      />
      <div>
        <Button type="submit" disabled={!hydrated || change.isPending}>
          {t('submit')}
        </Button>
      </div>
    </form>
  );
}
