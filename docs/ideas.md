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
