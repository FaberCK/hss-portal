'use client';

import { zodResolver } from '@hookform/resolvers/zod';
import { emailSchema, type EmailChangeRequested } from '@portal/shared';
import { useMutation } from '@tanstack/react-query';
import { useFormatter, useTranslations } from 'next-intl';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { api, unwrap } from '@/lib/api/client';
import { useErrorMessage } from '@/lib/use-error-message';
import { useHydrated } from '@/lib/use-hydrated';

const schema = z.object({
  newEmail: emailSchema,
  currentPassword: z.string(),
});
type Values = z.input<typeof schema>;
type Output = z.output<typeof schema>;

/** Props of {@link EmailChangeForm}. */
export interface EmailChangeFormProps {
  /**
   * `own`: the signed-in user in the profile (asks for the current password);
   * otherwise the id of the user an administrator changes.
   */
  target: 'own' | { userId: string };
  /** The address in use now (shown as a hint). */
  currentEmail: string;
}

/**
 * Requests a new e-mail address (plan.md Phase 6a). Nothing changes until the link sent
 * to the new address is opened (`/confirm-email`); the form says so and when the link
 * expires. The own change needs the current password, so a session left open is not
 * enough to take over the account's login name.
 */
export function EmailChangeForm({ target, currentEmail }: EmailChangeFormProps) {
  const t = useTranslations('portal.emailChange');
  const format = useFormatter();
  const hydrated = useHydrated();
  const errorMessage = useErrorMessage();
  const own = target === 'own';
  const form = useForm<Values, unknown, Output>({
    resolver: zodResolver(own ? schema.extend({ currentPassword: z.string().min(1) }) : schema),
    defaultValues: { newEmail: '', currentPassword: '' },
  });
  const request = useMutation({
    mutationFn: (values: Output): Promise<EmailChangeRequested> =>
      target === 'own'
        ? unwrap(api.POST('/api/v1/me/email-change', { body: values }))
        : unwrap(
            api.POST('/api/v1/users/{id}/email-change', {
              params: { path: { id: target.userId } },
              body: { newEmail: values.newEmail },
            }),
          ),
    onSuccess: () => form.reset(),
  });
  const { errors } = form.formState;

  return (
    <form
      method="post"
      noValidate
      className="flex max-w-md flex-col gap-4"
      onSubmit={(event) => void form.handleSubmit((values) => request.mutate(values))(event)}
    >
      {request.isError ? <Alert tone="error">{errorMessage(request.error)}</Alert> : null}
      {request.isSuccess ? (
        <Alert tone="success">
          {t('sent', {
            email: request.data.pendingEmail,
            expires: format.dateTime(new Date(request.data.expiresAt), {
              dateStyle: 'medium',
              timeStyle: 'short',
            }),
          })}
        </Alert>
      ) : null}
      <FormField
        label={t('newEmail')}
        type="email"
        autoComplete="off"
        hint={t('current', { email: currentEmail })}
        error={errors.newEmail}
        {...form.register('newEmail', { onChange: () => request.reset() })}
      />
      {own ? (
        <FormField
          label={t('currentPassword')}
          type="password"
          autoComplete="current-password"
          error={errors.currentPassword}
          {...form.register('currentPassword')}
        />
      ) : null}
      <div>
        <Button type="submit" disabled={!hydrated || request.isPending}>
          {t('submit')}
        </Button>
      </div>
    </form>
  );
}
