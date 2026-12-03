'use client';

import { useTranslations } from 'next-intl';
import { useCallback } from 'react';

const PREFIX = 'subsystems.';

/**
 * Translates an i18n key that comes from the API (subsystem names, role and permission
 * names from manifests: `subsystems.<key>.roles.viewer`). Such keys are only known at
 * runtime, so a missing translation falls back to the given technical text (e.g. the
 * role code) instead of showing a raw key.
 */
export function useCatalogText(): (key: string | null | undefined, fallback: string) => string {
  const t = useTranslations();
  return useCallback(
    (key, fallback) => {
      // Manifest keys always live under `subsystems.` (the manifest schema enforces it);
      // anything else is not ours to translate. `t.has` guards the runtime key, the cast
      // satisfies the typed API.
      if (!key?.startsWith(PREFIX)) return fallback;
      const rest = key.slice(PREFIX.length);
      return t.has(`subsystems.${rest}` as 'subsystems.demo.name')
        ? t(`subsystems.${rest}` as 'subsystems.demo.name')
        : fallback;
    },
    [t],
  );
}
