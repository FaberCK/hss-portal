/**
 * Public entry point of `@portal/shared`.
 *
 * Everything exported here is used by both the API and the web app, so it must stay
 * free of runtime dependencies on Node-only or browser-only APIs.
 * @packageDocumentation
 */
export * from './i18n/locales.js';
export * from './i18n/resolve-locale.js';
