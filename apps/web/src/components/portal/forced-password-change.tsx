'use client';

import { useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { ChangePasswordForm } from '@/components/portal/change-password-form';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';

/**
 * Shown while the account must change its password (e.g. the seeded Super Admin): the
 * API refuses everything else until the change is done.
 */
export function ForcedPasswordChange() {
  const t = useTranslations('portal.forcedPasswordChange');
  const router = useRouter();
  return (
    <Card className="mx-auto flex max-w-lg flex-col gap-4">
      <div>
        <CardTitle as="h1">{t('title')}</CardTitle>
        <CardDescription>{t('description')}</CardDescription>
      </div>
      <ChangePasswordForm onChanged={() => router.replace('/')} />
    </Card>
  );
}
