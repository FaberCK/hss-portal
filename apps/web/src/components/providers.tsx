'use client';

import { ThemeProvider } from 'next-themes';
import { type ReactNode } from 'react';
import { QueryProvider } from '@/lib/query-provider';

/**
 * Client-side providers shared by every page: theme (class on `<html>`) and queries.
 * @param props.nonce CSP nonce for the theme's inline script.
 */
export function Providers({ children, nonce }: { children: ReactNode; nonce?: string }) {
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      disableTransitionOnChange
      nonce={nonce}
    >
      <QueryProvider>{children}</QueryProvider>
    </ThemeProvider>
  );
}
