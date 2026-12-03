'use client';

import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { LoadError, PageSkeleton, StateMessage } from '@/components/portal/states';
import { Card } from '@/components/ui/card';
import { useMe, useMeAccess } from '@/lib/session';
import { useErrorMessage } from '@/lib/use-error-message';
import { WEB_SUBSYSTEMS } from '@/subsystems';

/**
 * Dashboard (plan.md section 11): one tile per subsystem the user has a live grant in
 * (`/me/access`) and whose frontend module exists; a message when there is none.
 */
export function Dashboard() {
  const t = useTranslations('portal.dashboard');
  const tr = useTranslations();
  const errorMessage = useErrorMessage();
  const me = useMe();
  const access = useMeAccess();

  if (access.isPending) return <PageSkeleton />;
  if (access.isError) {
    return <LoadError message={errorMessage(access.error)} onRetry={() => void access.refetch()} />;
  }

  const tiles = access.data.subsystems.flatMap((subsystem) => {
    const webModule = WEB_SUBSYSTEMS[subsystem.key];
    return webModule ? [{ subsystem, webModule }] : [];
  });

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-bold tracking-tight">
          {t('title', { name: me.data?.firstName ?? '' })}
        </h1>
        {tiles.length > 0 ? <p className="text-muted-foreground">{t('description')}</p> : null}
      </div>
      {tiles.length === 0 ? (
        <StateMessage
          title={t('emptyTitle')}
          description={t('emptyDescription')}
          action={null}
          headingLevel="h2"
        />
      ) : (
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {tiles.map(({ subsystem, webModule }) => {
            const name = tr(`subsystems.${subsystem.key}.name` as 'subsystems.demo.name');
            const Icon = webModule.icon;
            return (
              <li key={subsystem.key}>
                <Link
                  href={subsystem.basePath}
                  aria-label={t('open', { name })}
                  className="block h-full rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Card className="flex h-full flex-col gap-2 transition-colors hover:bg-muted">
                    <Icon className="size-6" aria-hidden />
                    <span className="font-semibold">{name}</span>
                    <span className="text-sm text-muted-foreground">
                      {tr(
                        `subsystems.${subsystem.key}.description` as 'subsystems.demo.description',
                      )}
                    </span>
                  </Card>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
