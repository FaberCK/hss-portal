import { getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';
import { BrandMark } from '@/components/brand-mark';
import { LanguageSwitcher } from '@/components/language-switcher';
import { ThemeSwitcher } from '@/components/theme-switcher';
import { getI18nSettings } from '@/i18n/settings';

/** Layout of the pages reachable without a session: centered card, language and theme. */
export default async function PublicLayout({ children }: { children: ReactNode }) {
  const t = await getTranslations('common');
  const { enabledLocales } = getI18nSettings();

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex flex-wrap items-center justify-between gap-4 px-6 py-4">
        <span className="flex items-center gap-2 text-lg font-semibold">
          <BrandMark />
          {t('appName')}
        </span>
        <div className="flex items-center gap-2">
          <LanguageSwitcher locales={enabledLocales} />
          <ThemeSwitcher />
        </div>
      </header>
      <main className="flex flex-1 items-start justify-center px-4 pt-[10vh] pb-10">
        <div className="w-full max-w-sm">{children}</div>
      </main>
    </div>
  );
}
