# API translations

Backend message catalogs (localized e-mails and other server-rendered text) live here as
`<locale>/<namespace>.json`, mirroring `apps/web/messages`. They are introduced in Phase 2
together with the `MailService`. `pnpm i18n:check` already validates this directory.

API error responses never contain localized text: they return stable codes
(e.g. `AUTH_INVALID_CREDENTIALS`) that the web app translates.
