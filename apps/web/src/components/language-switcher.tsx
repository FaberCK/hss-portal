'use client';

import { type Locale } from '@portal/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useId, useTransition } from 'react';
import { NativeSelect } from '@/components/ui/input';
import { setLocaleAction } from '@/i18n/actions';
import { api, unwrap } from '@/lib/api/client';
import { sessionKeys } from '@/lib/session';
import { cn } from '@/lib/utils';

/**
 * Name of a language in that language itself ("English", "Polski"), so people can find
 * their language whatever the current UI language is. Comes from `Intl`, which keeps
 * language names out of the message catalogs entirely.
 * @param locale Locale code.
 */
export function autonym(locale: Locale): string {
  const name = new Intl.DisplayNames([locale], { type: 'language' }).of(locale) ?? locale;
  return name.charAt(0).toLocaleUpperCase(locale) + name.slice(1);
}

/** Props of {@link LanguageSwitcher}. */
export interface LanguageSwitcherProps {
  /** Locales enabled in this deployment. */
  locales: readonly Locale[];
  /**
   * Signed-in mode: the choice is saved to the profile (`users.locale`), so it follows
   * the user to other devices and to e-mails. Public pages only set the cookie.
   */
  persist?: boolean;
  /** Extra classes for the wrapper. */
  className?: string;
}

/**
 * Language picker (plan.md section 9.1): on public pages it stores the choice in a
 * cookie, in the portal it also saves it to the profile. Server components are then
 * refreshed so the whole page re-renders in the new language.
 */
export function LanguageSwitcher({ locales, persist = false, className }: LanguageSwitcherProps) {
  const t = useTranslations('common.languageSwitcher');
  const currentLocale = useLocale();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [isPending, startTransition] = useTransition();
  const selectId = useId();

  return (
    <div className={cn('flex items-center gap-2 text-sm', className)}>
      <label htmlFor={selectId} className="text-muted-foreground">
        {t('label')}
      </label>
      <NativeSelect
        id={selectId}
        value={currentLocale}
        disabled={isPending}
        onChange={(event) => {
          const next = event.target.value as Locale;
          startTransition(async () => {
            if (persist) {
              await unwrap(api.PATCH('/api/v1/me', { body: { locale: next } }));
              await queryClient.invalidateQueries({ queryKey: sessionKeys.me });
            }
            await setLocaleAction(next);
            router.refresh();
          });
        }}
        className="h-8 w-auto py-0"
      >
        {locales.map((locale) => (
          <option key={locale} value={locale} lang={locale}>
            {autonym(locale)}
          </option>
        ))}
      </NativeSelect>
    </div>
  );
}
