'use client';

import { type Me } from '@portal/shared';
import { LogOut, UserRound } from 'lucide-react';
import Link from 'next/link';
import { useTranslations } from 'next-intl';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { api } from '@/lib/api/client';
import { loginPath } from '@/lib/return-to';

/**
 * Signs out on the API (revokes the session, clears the cookies) and leaves the portal
 * with a full page load, so no cached data of the previous user survives.
 */
export async function signOut(): Promise<void> {
  await api.POST('/api/v1/auth/logout').catch(() => undefined);
  window.location.assign(loginPath(undefined, 'signedOut'));
}

/** Account menu in the top bar: who is signed in, profile, sign-out. */
export function UserMenu({ me }: { me: Me }) {
  const t = useTranslations('portal');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {/* The accessible name is "<menu label> <name>": it must contain the visible text
            (WCAG 2.5.3), so the label is screen-reader text, not an aria-label. */}
        <Button variant="ghost" className="gap-2">
          <UserRound aria-hidden />
          <span className="sr-only">{t('userMenu.open')}</span>
          <span className="hidden sm:inline">
            {me.firstName} {me.lastName}
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuLabel className="flex flex-col gap-0.5">
          <span className="text-xs text-muted-foreground">
            {t('userMenu.signedInAs', { email: me.email })}
          </span>
          <span className="text-xs text-muted-foreground">{t(`roles.${me.globalRole}`)}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/profile">
            <UserRound /> {t('userMenu.profile')}
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => void signOut()}>
          <LogOut /> {t('userMenu.signOut')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
