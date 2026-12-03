'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardDescription, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';

/** Loading placeholder of a page (plan.md section 11: consistent states). */
export function PageSkeleton() {
  const t = useTranslations('common.states');
  return (
    <div className="flex flex-col gap-4" aria-busy="true">
      <span className="sr-only">{t('loading')}</span>
      <Skeleton className="h-8 w-64" />
      <Skeleton className="h-32 w-full" />
      <Skeleton className="h-32 w-full" />
    </div>
  );
}

/** Props of {@link StateMessage}. */
export interface StateMessageProps {
  /** Heading. */
  title: string;
  /** Explanation. */
  description: string;
  /** Action under the text; defaults to a link to the dashboard, `null` for none. */
  action?: ReactNode;
  /** Heading level: `h1` when the card is the page, `h2` under a page heading. */
  headingLevel?: 'h1' | 'h2';
}

/** Empty, error and no-permission states share this card. */
export function StateMessage({
  title,
  description,
  action,
  headingLevel = 'h1',
}: StateMessageProps) {
  const t = useTranslations('common.actions');
  return (
    <Card className="flex flex-col items-start gap-3">
      <CardTitle as={headingLevel}>{title}</CardTitle>
      <CardDescription>{description}</CardDescription>
      {action === undefined ? (
        <Button asChild variant="outline">
          <Link href="/">{t('backToDashboard')}</Link>
        </Button>
      ) : (
        action
      )}
    </Card>
  );
}

/** Error state with a retry button. */
export function LoadError({ onRetry, message }: { onRetry: () => void; message: string }) {
  const t = useTranslations('common');
  return (
    <StateMessage
      title={t('states.loadFailed')}
      description={message}
      action={
        <Button variant="outline" onClick={onRetry}>
          {t('actions.retry')}
        </Button>
      }
    />
  );
}
