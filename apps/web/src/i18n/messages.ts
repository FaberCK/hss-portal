import { type Locale, SOURCE_LOCALE } from '@portal/shared';
import type adminCatalog from '../../messages/en/admin.json';
import type authCatalog from '../../messages/en/auth.json';
import type commonCatalog from '../../messages/en/common.json';
import type errorsCatalog from '../../messages/en/errors.json';
import type portalCatalog from '../../messages/en/portal.json';
import type demoCatalog from '../../messages/en/subsystems.demo.json';

/**
 * Message namespaces loaded for every request. One namespace = one JSON file per locale
 * in `apps/web/messages/<locale>/<namespace>.json`. When adding a namespace, add it here
 * and to {@link Messages}; a unit test checks this list against the files on disk.
 *
 * Subsystems ship their own namespace `subsystems.<key>` (file `subsystems.<key>.json`),
 * which is nested under `subsystems` so the i18n keys of their manifests
 * (`subsystems.<key>.name`, ...) resolve directly (plan.md section 9.1).
 */
export const NAMESPACES = [
  'common',
  'auth',
  'errors',
  'portal',
  'admin',
  'subsystems.demo',
] as const;

/** A message namespace name. */
export type Namespace = (typeof NAMESPACES)[number];

/**
 * Shape of all messages, derived from the source-locale (`en`) catalogs. Registered with
 * next-intl (see `src/types/next-intl.d.ts`) so a mistyped key fails the typecheck.
 */
export interface Messages {
  common: typeof commonCatalog;
  auth: typeof authCatalog;
  errors: typeof errorsCatalog;
  portal: typeof portalCatalog;
  admin: typeof adminCatalog;
  subsystems: { demo: typeof demoCatalog };
}

/** A nested message catalog as stored in JSON. */
export type MessageTree = { [key: string]: string | MessageTree };

/**
 * Deep-merges `override` onto `base`. Used to layer a translation over the source
 * catalog, so a key missing in a translation falls back to English instead of rendering
 * the raw key (plan.md section 9.1). CI (`pnpm i18n:check`) still reports the gap.
 * @param base Fallback catalog.
 * @param override Catalog whose values win.
 */
export function mergeMessages(base: MessageTree, override: MessageTree): MessageTree {
  const result: MessageTree = { ...base };
  for (const [key, value] of Object.entries(override)) {
    const baseValue = result[key];
    result[key] =
      typeof value === 'object' && typeof baseValue === 'object'
        ? mergeMessages(baseValue, value)
        : value;
  }
  return result;
}

async function loadCatalog(locale: Locale, namespace: Namespace): Promise<MessageTree> {
  // The template literal lets the bundler include every `messages/<locale>/<ns>.json`, so
  // adding a language requires no code change here.
  const catalog = (await import(`../../messages/${locale}/${namespace}.json`)) as {
    default: MessageTree;
  };
  return catalog.default;
}

/**
 * Loads all namespaces for `locale`, with the source locale as fallback.
 * @param locale Active locale.
 */
export async function loadMessages(locale: Locale): Promise<Messages> {
  const entries = await Promise.all(
    NAMESPACES.map(async (namespace) => {
      const source = await loadCatalog(SOURCE_LOCALE, namespace);
      const localized = locale === SOURCE_LOCALE ? source : await loadCatalog(locale, namespace);
      return [namespace, mergeMessages(source, localized)] as const;
    }),
  );
  // A dotted namespace (`subsystems.demo`) becomes a nested object, like its keys.
  let tree: MessageTree = {};
  for (const [namespace, catalog] of entries) {
    const nested = namespace
      .split('.')
      .reduceRight<MessageTree>((inner, segment) => ({ [segment]: inner }), catalog);
    tree = mergeMessages(tree, nested);
  }
  return tree as unknown as Messages;
}
