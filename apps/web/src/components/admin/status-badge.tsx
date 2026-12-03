'use client';

import { type UnitStatus, type UserStatus } from '@portal/shared';
import { useTranslations } from 'next-intl';
import { Badge } from '@/components/ui/badge';

/** "Inactive" badge of a unit; active units show nothing (the normal case). */
export function UnitStatusBadge({ status }: { status: UnitStatus }) {
  const t = useTranslations('admin.common.status');
  if (status === 'ACTIVE') return null;
  return <Badge tone="muted">{t(status)}</Badge>;
}

const USER_TONES = {
  ACTIVE: 'success',
  INVITED: 'default',
  DISABLED: 'muted',
  LOCKED: 'warning',
} as const;

/** Status of a user account. */
export function UserStatusBadge({ status }: { status: UserStatus }) {
  const t = useTranslations('admin.users.statuses');
  return <Badge tone={USER_TONES[status]}>{t(status)}</Badge>;
}
