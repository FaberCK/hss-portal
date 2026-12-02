import { getTranslations } from 'next-intl/server';
import { LanguageSwitcher } from '@/components/language-switcher';
import { getI18nSettings } from '@/i18n/settings';

/**
 * Start page (Phase 0). Proves that rendering, i18n and the language switcher work
 * end-to-end; replaced by the login redirect and dashboard in Phase 5.
 */
export default async function HomePage() {
  const t = await getTranslations('common');
  const { enabledLocales } = getI18nSettings();

  return (
    <main className="mx-auto flex min-h-dvh max-w-3xl flex-col gap-12 px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <span className="text-lg font-semibold">{t('appName')}</span>
        <LanguageSwitcher locales={enabledLocales} />
      </header>
      <section className="flex flex-col gap-3">
        <h1 className="text-3xl font-bold tracking-tight">{t('home.title')}</h1>
        <p className="text-muted-foreground">{t('home.description')}</p>
        <p className="text-sm text-muted-foreground">
          {t('home.localeCount', { count: enabledLocales.length })}
        </p>
      </section>
    </main>
  );
}
