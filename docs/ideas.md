# Ideas for later

Out of scope for the current plan; collected here instead of being built (plan.md, "How to work" §7).

- **Translatable unit names** – Organization/Division/Facility/Department/HUB names are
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
  silently changes Admin scopes. A dedicated "move facility to division" operation (with its
  own audit action and scope re-check) could be added if needed.
- **Partial unique indexes for codes** – codes of soft-deleted units stay reserved. A raw-SQL
  partial index (`WHERE deleted_at IS NULL`) would allow reuse if the business asks for it.
- **Restore of soft-deleted units** – no undelete endpoint yet; rows are kept, so it is
  possible later.
- **Nested departments** – `parent_department_id` exists in the schema but is unused in MVP.
- **MFA and SSO** – deferred by the owner (plan.md §15 q7). Module 0 uses e-mail +
  password; keep credential checks behind one service so TOTP MFA (admins first) and
  Microsoft Entra ID / Google sign-in can be added without touching guards.
