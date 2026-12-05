'use client';

import { useMutation } from '@tanstack/react-query';
import { useTranslations } from 'next-intl';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { api, unwrap } from '@/lib/api/client';
import { loginPath } from '@/lib/return-to';
import { useErrorMessage } from '@/lib/use-error-message';
import { useLinkToken } from '@/lib/use-link-token';

/**
 * Confirms a new e-mail address with the link sent to it (plan.md Phase 6a). The change
 * happens on an explicit click, not on page load, so a mail scanner opening the link
 * does not confirm it. The API ends all sessions, so the user signs in again with the
 * new address.
 */
export function ConfirmEmailForm() {
  const t = useTranslations('auth.confirmEmail');
  const errorMessage = useErrorMessage();
  const token = useLinkToken();
  const confirm = useMutation({
    mutationFn: () =>
      unwrap(api.POST('/api/v1/auth/confirm-email-change', { body: { token: token ?? '' } })),
    onSuccess: () => window.location.assign(loginPath(undefined, 'emailChanged')),
  });

  return (
    <Card className="flex flex-col gap-6">
      <div className="flex flex-col gap-1.5">
        <CardTitle as="h1">{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </div>
      {token === null ? (
        <Alert tone="error">{t('missingToken')}</Alert>
      ) : (
        <form
          method="post"
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            confirm.mutate();
          }}
        >
          {confirm.isError ? <Alert tone="error">{errorMessage(confirm.error)}</Alert> : null}
          <Button
            type="submit"
            disabled={token === undefined || confirm.isPending || confirm.isSuccess}
          >
            {t('submit')}
          </Button>
        </form>
      )}
    </Card>
  );
}
