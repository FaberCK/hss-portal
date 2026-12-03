import Link from 'next/link';
import { getTranslations } from 'next-intl/server';

/** 404 page for unknown routes. */
export default async function NotFound() {
  const t = await getTranslations('common');
  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-3 px-6">
      <h1 className="text-2xl font-bold tracking-tight">{t('notFound.title')}</h1>
      <p className="text-muted-foreground">{t('notFound.description')}</p>
      <Link href="/" className="text-sm underline underline-offset-4">
        {t('actions.backToDashboard')}
      </Link>
    </main>
  );
}
