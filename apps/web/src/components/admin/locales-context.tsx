'use client';

import { type Locale } from '@portal/shared';
import { createContext, type ReactNode, useContext } from 'react';

const LocalesContext = createContext<readonly Locale[]>([]);

/**
 * Makes the deployment's enabled locales (known on the server only, `ENABLED_LOCALES`)
 * available to client components such as language pickers in admin forms.
 */
export function LocalesProvider({
  locales,
  children,
}: {
  locales: readonly Locale[];
  children: ReactNode;
}) {
  return <LocalesContext.Provider value={locales}>{children}</LocalesContext.Provider>;
}

/** Locales enabled in this deployment. */
export function useEnabledLocales(): readonly Locale[] {
  return useContext(LocalesContext);
}
