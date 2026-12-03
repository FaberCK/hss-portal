import type { ReactNode } from 'react';
import { AdminShell } from '@/components/admin/admin-shell';
import { LocalesProvider } from '@/components/admin/locales-context';
import { getI18nSettings } from '@/i18n/settings';

/** Layout of the administration (`/admin/...`): section navigation and role gate. */
export default function AdminLayout({ children }: { children: ReactNode }) {
  const { enabledLocales } = getI18nSettings();
  return (
    <LocalesProvider locales={enabledLocales}>
      <AdminShell>{children}</AdminShell>
    </LocalesProvider>
  );
}
