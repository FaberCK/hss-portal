# Ideas for later

Out of scope for the current plan; collected here instead of being built (plan.md, "How to work" §7).

- **Translatable unit names** – Organization/Division/Property/Department/HUB names are
  single-language in MVP. A `*_translations` table (entity_id, locale, name) can be added
  without breaking the model (plan.md section 6.1).
- **Back to Turbopack** – the web app uses webpack because Turbopack's polling watcher did not
  re-render server components over Docker Desktop bind mounts (Next 16.4). Re-test on newer
  Next versions; Turbopack builds are faster.
- **ESLint 10** – blocked by eslint-config-next's bundled React/import/jsx-a11y plugins.
  Upgrade when they declare support.
- **Translator workflow** – export/import catalogs to XLIFF or a TMS (Crowdin, Tolgee) once
  more languages are planned (plan.md §15 q11).
- **API usage scanning in `i18n:check`** – extend the key-usage scan to backend catalogs
  when e-mail templates arrive (Phase 2).
- **Moving units between parents** – parent ids are immutable in Phase 1 because a move
  silently changes Admin scopes. A dedicated "move property to division" operation (with its
  own audit action and scope re-check) could be added if needed.
- **Partial unique indexes for codes** – codes of soft-deleted units stay reserved. A raw-SQL
  partial index (`WHERE deleted_at IS NULL`) would allow reuse if the business asks for it.
- **Restore of soft-deleted units** – no undelete endpoint yet; rows are kept, so it is
  possible later.
- **Nested departments** – `parent_department_id` exists in the schema but is unused in MVP.
- **MFA and SSO** – deferred by the owner (plan.md §15 q7). Module 0 uses e-mail +
  password; keep credential checks behind one service so TOTP MFA (admins first) and
  Microsoft Entra ID / Google sign-in can be added without touching guards.
- **Refresh grace period** – two browser tabs refreshing at the same moment: the loser sees
  `AUTH_REFRESH_REUSED` and the family is revoked. A few-second grace window (accept the
  just-rotated token once, return the successor) would smooth this; the web client in Phase 5
  should serialize refreshes first.
- **Cache the per-request session lookup** in Redis (invalidated on revoke/disable) if the
  one indexed query per request ever shows up in profiles.
- **Mail queue** – mail is sent inline (503 on invitation failure). A Redis-backed queue
  (BullMQ) with retries would make delivery independent of SMTP hiccups.
- **Moving users between organizations** – `organization_id` is fixed after creation.
- **`i18n:check` for API catalogs** – mail keys are built from template names, so the
  unused-key scan is off for the `api` catalog; a typed template registry would allow it.
- **Session list details** – parse User-Agent into "browser on OS" and show an approximate
  location; today the raw User-Agent and IP are returned.
- **Per-user access cache invalidation** – any scope-relevant change currently invalidates
  every Admin's cached scope (one global generation). Fine while such changes are rare; with
  many Admins, track affected users instead.
- **Audit scope at scale** – an Admin's audit filter lists the ids of departments and users
  in scope (`IN (...)`) and is evaluated at read time, so scope changes also change the
  visible history. Fine for Module 0's sizes; large scopes may want a stored
  `property_id` on audit rows (scope at write time) and an index.
- **Audit export / full-text search** – the audit view filters by event, object, actor and
  dates; CSV export and searching inside `before`/`after` are not built.
- **Partial unique index for one primary membership** – "at most one primary per user" is
  enforced in the service under a user-row lock; a partial unique index would back it up.
- **Custom subsystem roles** – `subsystem_roles.is_system` is ready, but Module 0 only has
  the manifests' default roles; an editor for administrator-defined roles is future work.
- **Grant expiry reminders / cleanup** – expired grants are ignored at evaluation time and
  stay in the table; a job could notify before expiry and purge old rows.
- **Subsystem status cache** – `SubsystemPermissionGuard` reads the subsystem's status on
  every request (one indexed query); it could share the access cache.
- **Playwright in CI** – the browser tests (`make test-ui`) need the whole stack (Caddy, web,
  API, Postgres, Redis, Mailpit); a CI job could start it with compose and run them.
- **Per-route message loading** – all web namespaces are sent on every request; with many
  subsystems, load `subsystems.<key>` only under `/s/<key>`.
- **Admin panel polish** – drag-and-drop moving of units between parents, bulk user
  actions (disable, grant), and a per-module "who has access" view are not built.
- **Department catalog at scale** – the Departments screen and the assignment dialog load
  up to 100 catalog entries and filter on the client; larger catalogs need server-side
  search and paging there (the API already supports `search` and pages).
- **Pending e-mail change in the UI** – the request answer says where the link went, but
  the profile and user form do not show a pending change after a reload, and there is no
  "cancel request" (a newer request revokes the older link).
- **Department names per Property** – a catalog Department has one name everywhere; a
  per-Property display name or description on `property_departments` could come later.
- **GDPR tooling** – export of one person's data and erasure (anonymizing the account and
  its audit entries) are not built; retention covers expired tokens only (plan.md 15 Q9).
- **Client-side encrypted backups** – dumps rely on the bucket's encryption at rest; an
  `age`/GPG step in `scripts/backup.sh` would keep the provider from reading them.
- **Monitoring and alerting** – uptime checks of `/api/health/ready`, disk space, failed
  backups and certificate expiry are not wired to any alerting yet.
- **`__Host-` cookie prefix** – the auth cookies are host-only and Secure already; renaming
  the access cookie to `__Host-access_token` would let browsers enforce it (the refresh
  cookie's path rules the prefix out).
- **Staging environment** – a second compose project on the VPS (other ports/host name)
  deployed from `main` before tags go to production.
