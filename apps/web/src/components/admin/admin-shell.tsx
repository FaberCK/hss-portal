'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { type ReactNode } from 'react';
import { PageSkeleton, StateMessage } from '@/components/portal/states';
import { useAdminPermissions } from '@/lib/admin/permissions';
import { cn } from '@/lib/utils';

/** Sections of the administration, in navigation order. */
const SECTIONS = [
  { href: '/admin/structure', key: 'structure' },
  { href: '/admin/departments', key: 'departments' },
  { href: '/admin/hubs', key: 'hubs' },
  { href: '/admin/users', key: 'users' },
  { href: '/admin/subsystems', key: 'subsystems' },
  { href: '/admin/audit', key: 'audit' },
] as const;

/**
 * Frame of the administration (`/admin`, plan.md section 11): section navigation and a
 * "no access" page for plain users. Every section is open to both administrator roles
 * (content and actions differ); the API decides what each request may see or change.
 */
export function AdminShell({ children }: { children: ReactNode }) {
  const t = useTranslations('admin');
  const pathname = usePathname();
  const permissions = useAdminPermissions();

  if (permissions.pending) return <PageSkeleton />;
  if (!permissions.isAdministrator) {
    return <StateMessage title={t('noAccess.title')} description={t('noAccess.description')} />;
  }
  return (
    <div className="flex flex-col gap-6">
      <nav aria-label={t('nav.label')} className="border-b border-border">
        <ul className="-mb-px flex flex-wrap gap-1">
          {SECTIONS.map((section) => {
            const current = pathname === section.href || pathname.startsWith(`${section.href}/`);
            return (
              <li key={section.href}>
                <Link
                  href={section.href}
                  aria-current={current ? 'page' : undefined}
                  className={cn(
                    'inline-block border-b-2 border-transparent px-3 py-2 text-sm text-muted-foreground hover:text-foreground',
                    current && 'border-primary font-medium text-foreground',
                  )}
                >
                  {t(`nav.${section.key}`)}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      {children}
    </div>
  );
}
