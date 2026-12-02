'use client';

import { type Locale } from '@portal/shared';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useTransition } from 'react';
import { setLocaleAction } from '@/i18n/actions';
import { cn } from '@/lib/utils';

/**
 * Name of a language in that language itself ("English", "Polski"), so people can find
 * their language whatever the current UI language is. Comes from `Intl`, which keeps
 * language names out of the message catalogs entirely.
 */
function autonym(locale: Locale): string {
  const name = new Intl.DisplayNames([locale], { type: 'language' }).of(locale) ?? locale;
  return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
}

/** Props of {@link LanguageSwitcher}. */
export interface LanguageSwitcherProps {
  /** Locales enabled in this deployment. */
  locales: readonly Locale[];
  /** Extra classes for the wrapper. */
  className?: string;
}

/**
 * Language picker used on public pages (and later in the user menu).
 *
 * Stores the choice through a server action, then refreshes server components so the
 * whole page re-renders in the new language.
 */
export function LanguageSwitcher({ locales, className }: LanguageSwitcherProps) {
  const t = useTranslations('common.languageSwitcher');
  const currentLocale = useLocale();
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const selectId = useId();

  return (
    <div className={cn('flex items-center gap-2 text-sm', className)}>
      <label htmlFor={selectId} className="text-muted-foreground">
        {t('label')}
      </label>
      <select
        id={selectId}
        value={currentLocale}
        disabled={isPending}
        onChange={(event) => {
          const next = event.target.value;
          startTransition(async () => {
            await setLocaleAction(next);
            router.refresh();
          });
        }}
        className="rounded-md border border-border bg-background px-2 py-1 disabled:opacity-50"
      >
        {locales.map((locale) => (
          <option key={locale} value={locale} lang={locale}>
            {autonym(locale)}
          </option>
        ))}
      </select>
    </div>
  );
}
