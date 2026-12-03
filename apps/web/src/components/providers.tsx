'use client';

import { ThemeProvider } from 'next-themes';
import { type ReactNode } from 'react';
import { QueryProvider } from '@/lib/query-provider';

/** Client-side providers shared by every page: theme (class on `<html>`) and queries. */
export function Providers({ children }: { children: ReactNode }) {
  return (
    <ThemeProvider attribute="class" defaultTheme="system" enableSystem disableTransitionOnChange>
      <QueryProvider>{children}</QueryProvider>
    </ThemeProvider>
  );
}
