# API translations

Backend message catalogs (localized e-mails and other server-rendered text) live here as
`<locale>/<namespace>.json`, mirroring `apps/web/messages`; today that is `mail.json`, used
by `MailService`. `pnpm i18n:check` validates this directory. How e-mails are localized and
how to add a template: docs/i18n.md, "E-mails (API)".

API error responses never contain localized text: they return stable codes
(e.g. `AUTH_INVALID_CREDENTIALS`) that the web app translates.
