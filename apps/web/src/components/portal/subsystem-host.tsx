'use client';

import { useTranslations } from 'next-intl';
import { LoadError, PageSkeleton, StateMessage } from '@/components/portal/states';
import { useMeAccess } from '@/lib/session';
import { useErrorMessage } from '@/lib/use-error-message';
import { WEB_SUBSYSTEMS } from '@/subsystems';

/** Props of {@link SubsystemHost}. */
export interface SubsystemHostProps {
  /** `[subsystem]` route segment. */
  subsystemKey: string;
  /** Remaining path segments. */
  path: string[];
}

/**
 * Mounts a subsystem's frontend module under `/s/<key>/...` (plan.md section 5.2).
 * Unknown keys get "not found"; subsystems without a live grant (or switched off) get
 * "no access". This only decides what to render: the module's API calls are authorized
 * by the API on every request.
 */
export function SubsystemHost({ subsystemKey, path }: SubsystemHostProps) {
  const t = useTranslations('portal.subsystem');
  const errorMessage = useErrorMessage();
  const access = useMeAccess();
  const webModule = WEB_SUBSYSTEMS[subsystemKey];

  if (!webModule)
    return <StateMessage title={t('notFoundTitle')} description={t('notFoundDescription')} />;
  if (access.isPending) return <PageSkeleton />;
  if (access.isError) {
    return <LoadError message={errorMessage(access.error)} onRetry={() => void access.refetch()} />;
  }
  if (!access.data.subsystems.some((s) => s.key === subsystemKey)) {
    return <StateMessage title={t('noAccessTitle')} description={t('noAccessDescription')} />;
  }
  const { Page } = webModule;
  return <Page path={path} />;
}
