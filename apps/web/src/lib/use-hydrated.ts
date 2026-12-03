import { useSyncExternalStore } from 'react';

/** `useSyncExternalStore` subscription for a value that never changes. */
const noSubscription = (): (() => void) => () => undefined;

/**
 * `false` on the server and during hydration, `true` once React runs in the browser.
 * Forms keep their submit button disabled until then: before hydration the browser
 * would submit them natively, without validation or the API call.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
}
