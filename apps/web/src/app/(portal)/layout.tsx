import type { ReactNode } from 'react';
import { PortalShell } from '@/components/portal/portal-shell';
import { getI18nSettings } from '@/i18n/settings';

/** Layout of every signed-in page: top bar with navigation and the user menu. */
export default function PortalLayout({ children }: { children: ReactNode }) {
  const { enabledLocales } = getI18nSettings();
  return <PortalShell locales={enabledLocales}>{children}</PortalShell>;
}
