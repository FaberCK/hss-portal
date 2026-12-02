# CLAUDE.md – project memory

Company portal, Module 0 (access, organizational structure, login). **`plan.md` is the
source of truth for scope and phases – read it at the start of every session.** Work phase
by phase (plan.md section 13); after a phase: all checks green in containers, tick `[x]` in
plan.md, add to its Decision log, commit (Conventional Commits), report.

## Status

- Phase 0 (repo foundation, Docker, i18n skeleton, CI) – done.
- Next: Phase 1 (Prisma schema + `org` module). §15 open questions are flagged after Phase 1.

## Commands (everything runs in containers; host needs Docker + make)

| Task                                        | Command                                                                                                             |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| Start dev stack (creates `.env` if missing) | `make up` → http://localhost:8080                                                                                   |
| Stop / stop + wipe volumes                  | `make down` / `make clean`                                                                                          |
| Logs                                        | `make logs` or `make logs S=api`                                                                                    |
| Install deps after editing a `package.json` | `make install`                                                                                                      |
| Shell with repo + node_modules              | `make sh` (then `pnpm add -F @portal/api <pkg>`, ...)                                                               |
| Full CI suite                               | `make check`                                                                                                        |
| Lint+format / typecheck / unit / e2e / i18n | `make lint` / `make typecheck` / `make test` / `make test-e2e` / `make i18n-check`                                  |
| Production images + local smoke test        | `make prod-build`, `make prod-up` (`CADDY_HTTP_PORT=8081 CADDY_HTTPS_PORT=8443` to avoid clashes), `make prod-down` |

No `make` (plain Windows)? Every target is a `docker compose -f docker-compose.yml -f
docker-compose.dev.yml ...` one-liner – see the Makefile. Tooling one-offs use
`... run --rm --no-deps tools <cmd>`.

URLs in dev: portal http://localhost:8080, API health http://localhost:8080/api/health,
Mailpit http://localhost:8025, Postgres `127.0.0.1:15432`.

## Repository layout

```
apps/api/            NestJS 12 (ESM) + Fastify. src/main.ts, app.module.ts, app.setup.ts (prefix/versioning,
                     shared with e2e tests), config/ (Zod env validation), health/, i18n/ (backend catalogs,
                     Phase 2), subsystems/ (Phase 4). Tests: src/**/*.spec.ts (unit), test/**/*.e2e-spec.ts.
apps/web/            Next.js 16 App Router (webpack bundler). messages/<locale>/<ns>.json, src/i18n/
                     (request config, settings, message loading, locale cookie action), src/app, src/components,
                     src/lib, src/types/next-intl.d.ts (type-safe keys), src/subsystems/ (Phase 4-5).
packages/shared/     Isomorphic code: locale registry (SUPPORTED_LOCALES, DEFAULT_LOCALE, LOCALE_METADATA),
                     resolveLocale(). Built with tsc to dist/ (`shared` dev service rebuilds on change).
packages/config/     tsconfig bases (node.json, nextjs.json), ESLint flat config + local rules.
packages/i18n-tools/ `pnpm i18n:check` implementation (config: /i18n.config.json).
docker/              dev.Dockerfile (toolchain only), api/web multi-stage prod Dockerfiles, caddy/Caddyfile.
docker-compose*.yml  base + dev override + prod override.
```

## Conventions (mandatory)

**Language**

- Code, identifiers, comments, commit messages, docs and seed data: **English only**.
- TSDoc `/** */` on every exported function/class/interface/type/const (enforced by
  `jsdoc/require-jsdoc`); "why" comments on non-obvious logic; extra-thorough comments in
  `AccessService`, guards and auth code; `///` comments in `schema.prisma`.
- `portal/english-comments` lint rule rejects comments with non-ASCII letters.

**i18n** (see docs/i18n.md)

- No hard-coded user-facing strings: UI and e-mail text only via catalogs
  (`i18next/no-literal-string` in JSX). `en` is the source locale; every supported locale has
  the same keys (`pnpm i18n:check`).
- Keys are descriptive and stable (`admin.users.form.email.label`), ICU MessageFormat for
  plurals/interpolation. Namespaces = files; register new web namespaces in
  `apps/web/src/i18n/messages.ts` (`NAMESPACES` + `Messages`).
- API errors return stable codes (`AUTH_INVALID_CREDENTIALS`), never localized text.
- Language names come from `Intl.DisplayNames`, not catalogs. Locale is not in the URL; it is
  resolved by `resolveLocale()` (user → cookie → organization → Accept-Language → default).

**Security**

- Authorization only on the backend; permission logic only in `AccessService` and guards;
  deny by default; Admin scope enforced in DB queries (most tests go there).
- No secrets in the repo (`.env` is git-ignored; `.env.example` documents every variable).
  Never log passwords, tokens or full personal data (pino `redact` covers auth headers/cookies).
- Audit every data change (from Phase 1).

**Code**

- ESM everywhere (`"type": "module"`); relative imports in api/shared/i18n-tools use `.js`
  extensions (`module: nodenext`). Web uses the `@/` alias.
- Validation library: **Zod** (shared between API and web).
- Tests: Vitest (API compiled with SWC for decorator metadata), Supertest for API e2e.
  e2e tests call `configureApp()` so URLs match production.
- Commits: Conventional Commits (`feat(org): ...`), enforced by commitlint via Husky hooks
  (hooks run inside the `tools` container).
- Don't expand scope beyond plan.md; ideas go to `docs/ideas.md`.

## Gotchas

- **New workspace package** → add a named volume for its `node_modules` in
  `docker-compose.dev.yml` (`x-node-dev.volumes` + `volumes:`), then `make install`.
- **New dependency** → `make sh` → `pnpm add ...`. pnpm 12 enforces `minimumReleaseAge`
  (very fresh versions are rejected: pin an older one, don't add exclusions) and denies
  install scripts unless approved in `pnpm-workspace.yaml` → `allowBuilds`.
- File watching in containers uses polling (Docker Desktop doesn't forward bind-mount events).
  That's why the web app runs on webpack, not Turbopack.
- `@portal/shared` changes are rebuilt by the `shared` service; the API's Nest watcher does
  not watch `node_modules`, so restart it (`docker compose ... restart api`) after changing
  shared code it uses.
- ESLint is pinned to 9.x because eslint-config-next's React/import/a11y plugins don't support 10.
- TypeScript is pinned to ~6.0 (typescript-eslint supports < 6.1).

## How to add a subsystem

Arrives in Phase 4 (plan.md section 5.2): backend module in `apps/api/src/subsystems/<key>/`
with a `SubsystemManifest` (i18n keys, permissions, default roles, scopes), frontend in
`apps/web/src/subsystems/<key>/` with its own message namespace for every supported locale.
A `_template` and README will document the exact steps.
