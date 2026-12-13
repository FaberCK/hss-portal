'use client';

import { type Locale } from '@portal/shared';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { type ReactNode, useEffect } from 'react';
import { BrandMark } from '@/components/brand-mark';
import { LanguageSwitcher } from '@/components/language-switcher';
import { LoadError, PageSkeleton } from '@/components/portal/states';
import { UserMenu } from '@/components/portal/user-menu';
import { ThemeSwitcher } from '@/components/theme-switcher';
import { syncPreferencesAction } from '@/i18n/actions';
import { useMe } from '@/lib/session';
import { useErrorMessage } from '@/lib/use-error-message';

/** Page users must stay on while `mustChangePassword` is set. */
const CHANGE_PASSWORD_PATH = '/change-password';

/**
 * Frame of the signed-in portal (plan.md section 11): skip link, top bar (portal name,
 * navigation, language, theme, user menu) and the page.
 *
 * It loads the profile once for all pages and
 *  - keeps the language/time-zone cookies aligned with it (re-rendering if they change);
 *  - sends users who must change their password to that page (the API refuses
 *    everything else with `AUTH_PASSWORD_CHANGE_REQUIRED` anyway).
 * A missing session is handled by the API client (silent refresh, then login page).
 */
export function PortalShell({ locales, children }: { locales: Locale[]; children: ReactNode }) {
  const t = useTranslations('portal.nav');
  const common = useTranslations('common');
  const errorMessage = useErrorMessage();
  const me = useMe();
  const router = useRouter();
  const pathname = usePathname();

  const profile = me.data;
  useEffect(() => {
    if (!profile) return;
    void syncPreferencesAction(profile).then((changed) => {
      if (changed) router.refresh();
    });
  }, [profile, router]);

  const mustChange = profile?.mustChangePassword === true;
  useEffect(() => {
    if (mustChange && pathname !== CHANGE_PASSWORD_PATH) router.replace(CHANGE_PASSWORD_PATH);
  }, [mustChange, pathname, router]);

  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2"
      >
        {t('skipToContent')}
      </a>
      {/* The top bar is dark in both themes (the `dark` class switches the design tokens for
          this region only), so the navy and amber brand colours frame every page. */}
      <header className="dark border-b border-border bg-background text-foreground">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-3">
          <div className="flex items-center gap-6">
            <Link href="/" className="flex items-center gap-2 text-lg font-semibold">
              <BrandMark />
              {common('appName')}
            </Link>
            {!mustChange ? (
              <nav aria-label={t('main')} className="flex gap-4">
                <Link
                  href="/"
                  aria-current={pathname === '/' ? 'page' : undefined}
                  className="text-sm text-muted-foreground hover:text-foreground aria-[current=page]:text-foreground aria-[current=page]:underline aria-[current=page]:decoration-brand aria-[current=page]:decoration-2 aria-[current=page]:underline-offset-8"
                >
                  {t('dashboard')}
                </Link>
                {/* Shown to administrators only; /admin checks the role again and the API
                    authorizes every request. */}
                {profile && profile.globalRole !== 'USER' ? (
                  <Link
                    href="/admin/structure"
                    aria-current={pathname.startsWith('/admin') ? 'page' : undefined}
                    className="text-sm text-muted-foreground hover:text-foreground aria-[current=page]:text-foreground aria-[current=page]:underline aria-[current=page]:decoration-brand aria-[current=page]:decoration-2 aria-[current=page]:underline-offset-8"
                  >
                    {t('admin')}
                  </Link>
                ) : null}
              </nav>
            ) : null}
          </div>
          <div className="flex items-center gap-2">
            <LanguageSwitcher locales={locales} persist={!!profile} />
            <ThemeSwitcher />
            {profile ? <UserMenu me={profile} /> : null}
          </div>
        </div>
      </header>
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-6 py-8">
        {me.isPending || (mustChange && pathname !== CHANGE_PASSWORD_PATH) ? (
          <PageSkeleton />
        ) : me.isError ? (
          <LoadError message={errorMessage(me.error)} onRetry={() => void me.refetch()} />
        ) : (
          children
        )}
      </main>
    </div>
  );
}
