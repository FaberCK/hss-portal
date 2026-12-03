'use client';

import { PASSWORD_MIN_LENGTH } from '@portal/shared';
import { useTranslations } from 'next-intl';
import { useCallback } from 'react';
import { ApiError } from '@/lib/api/client';

/**
 * Turns any thrown error into a translated sentence. API errors are translated by their
 * stable `code` (plan.md section 9.1: the API never sends display text); a weak password
 * also lists the reasons from `details.reasons`. Unknown codes fall back to a generic
 * message instead of leaking the developer text.
 */
export function useErrorMessage(): (error: unknown) => string {
  const t = useTranslations('errors');
  return useCallback(
    (error: unknown): string => {
      if (!(error instanceof ApiError)) return t('generic');
      const base = t.has(`codes.${error.code}`) ? t(`codes.${error.code}`) : t('generic');
      if (error.code !== 'AUTH_PASSWORD_TOO_WEAK') return base;
      const reasons = Array.isArray(error.details.reasons) ? error.details.reasons : [];
      const texts = reasons
        .map((reason) => String(reason) as 'TOO_SHORT')
        .filter((reason) => t.has(`passwordWeakness.${reason}`))
        .map((reason) => t(`passwordWeakness.${reason}`, { min: PASSWORD_MIN_LENGTH }));
      return [base, ...texts].join(' ');
    },
    [t],
  );
}
