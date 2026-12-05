import { LOCALE_METADATA } from '@portal/shared';
import type { Metadata } from 'next';
import { NextIntlClientProvider } from 'next-intl';
import { getLocale, getTranslations } from 'next-intl/server';
import { headers } from 'next/headers';
import type { ReactNode } from 'react';
import { Providers } from '@/components/providers';
import { NONCE_HEADER } from '@/lib/csp';
import './globals.css';

/** Localized document title and description. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('common');
  return { title: t('appName'), description: t('metadata.description') };
}

/**
 * Root layout. Sets `lang` and `dir` from the active locale (accessibility and future RTL
 * support) and provides messages, the theme and the query client to client components.
 * `suppressHydrationWarning`: the theme script sets the `class` on `<html>` before React
 * hydrates (no flash of the wrong theme). That inline script carries the CSP nonce set
 * by `src/proxy.ts`.
 */
export default async function RootLayout({ children }: { children: ReactNode }) {
  const locale = await getLocale();
  const nonce = (await headers()).get(NONCE_HEADER) ?? undefined;

  return (
    <html lang={locale} dir={LOCALE_METADATA[locale].dir} suppressHydrationWarning>
      <body>
        <NextIntlClientProvider>
          <Providers nonce={nonce}>{children}</Providers>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
