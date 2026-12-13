# CLAUDE.md – project memory

Company portal, Module 0 (access, organizational structure, login). **`plan.md` is the
source of truth for scope and phases – read it at the start of every session.** Work phase
by phase (plan.md section 13); after a phase: all checks green in containers, tick `[x]` in
plan.md, add to its Decision log, commit (Conventional Commits), report.

## Status

- Phase 0 (repo foundation, Docker, i18n skeleton, CI) – done.
- Phase 1 (Prisma schema, `org` module, integrity rules, audit, Swagger, e2e) – done.
- Phase 2 (users, auth, sessions, localized mail, `/me`) – done.
- "Facility" was renamed to "Property" everywhere (2026-12-03).
- Phase 3 (`AccessService`, Admin scopes, memberships, `RolesGuard`/`ScopeGuard`, scope
  filtering, route-policy test, access matrix) – done.
- Phase 4 (`SubsystemRegistry` + manifest sync, grants with downward inheritance,
  `SubsystemPermissionGuard`, `/me/access`, `demo` subsystem, `_template`) – done.
- Phase 5 (web: login/forgot/reset/accept-invitation, portal shell, profile, dashboard,
  `/s/[subsystem]`, OpenAPI client, silent refresh, Playwright acceptance tests) – done.
- Phase 6 (admin panel `/admin`: structure, HUBs, users + departments/scopes/grants,
  modules, audit log; `GET /audit-logs` with Admin own-scope filter) – done.
- Phase 6a (change requests 2026-12-05: department catalog per organization +
  `property_departments`, user EID as login name, e-mail change with confirmation, membership
  picker filters + "add all departments") – done. plan.md §15 Q12 records the decisions.
- Phase 7 (CSP + security headers, `pnpm audit` overrides, deploy pipeline GitHub Actions +
  GHCR + `scripts/deploy.sh`, backups to S3-compatible storage, token retention job,
  docs/operations.md, k6 load test + index review) – done; verified on a stand-in VPS, the
  owner runs the real VPS acceptance following docs/operations.md.
- Module 0 is complete. New work = new plan items (subsystems) or docs/ideas.md.
- Phase 8 (polish, 2026-12-10/11): axe accessibility + tablet Playwright specs and their fixes;
  branding (§15 Q8): the portal is **VaultDesk** (logo `src/app/icon.svg` + `components/brand-mark.tsx`,
  palette in `globals.css`) – done.
- plan.md §15 answered (2026-12-02): HUB = property group; one org in UI; ADMIN cannot create
  structure or grant ADMIN; department membership optional; SUPER_ADMIN sees subsystem data
  only via grants; invitation-only accounts; no MFA/SSO in Module 0; `en` default + `pl`.
  2026-12-05: Q9 retention = purge expired tokens after 30 days, audit kept forever; Q10 =
  owner deploys on their VPS (GitHub Actions + GHCR, backups to S3). 2026-12-11: Q8 branding = VaultDesk.

## Commands (everything runs in containers; host needs Docker + make)

| Task                                         | Command                                                                                                                 |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| Start dev stack (creates `.env` if missing)  | `make up` → http://localhost:8080                                                                                       |
| Stop / stop + wipe volumes                   | `make down` / `make clean`                                                                                              |
| Logs                                         | `make logs` or `make logs S=api`                                                                                        |
| Install deps after editing a `package.json`  | `make install`                                                                                                          |
| Shell with repo + node_modules               | `make sh` (then `pnpm add -F @portal/api <pkg>`, ...)                                                                   |
| Full CI suite                                | `make check`                                                                                                            |
| Lint+format / typecheck / unit / e2e / i18n  | `make lint` / `make typecheck` / `make test` / `make test-e2e` / `make i18n-check`                                      |
| Browser tests (Playwright, stack must be up) | `make test-ui` (report: `apps/web/playwright-report`)                                                                   |
| API changed -> web client types              | `make openapi` (rewrites `apps/web/src/lib/api/openapi.json` + `schema.d.ts`)                                           |
| Migrations / new migration                   | `make migrate` / `make migrate-dev NAME=add_x` (stack must be up)                                                       |
| Demo seed / reset dev DB (+ seed)            | `make seed` / `make db-reset`                                                                                           |
| Production images + local smoke test         | `make prod-build`, `make prod-up` (`CADDY_HTTP_PORT=8081 CADDY_HTTPS_PORT=8443` to avoid clashes), `make prod-down`     |
| Deploy / rollback / backup (on the VPS)      | `scripts/deploy.sh <tag>`, `scripts/rollback.sh`, `scripts/backup.sh`, `scripts/restore.sh <dump>` (docs/operations.md) |
| Login load test (k6)                         | docs/load-testing.md (`load/login.js`)                                                                                  |

No `make` (plain Windows)? Every target is a `docker compose -f docker-compose.yml -f
docker-compose.dev.yml ...` one-liner – see the Makefile. Tooling one-offs use
`... run --rm --no-deps tools <cmd>`.

URLs in dev: portal http://localhost:8080, API health http://localhost:8080/api/health
(readiness `/api/health/ready`), Swagger http://localhost:8080/api/docs (dev only), Mailpit
http://localhost:8025, Postgres `127.0.0.1:15432`.

## Repository layout

```
apps/api/            NestJS 12 (ESM) + Fastify. src/main.ts, app.module.ts (global pipe/filter/interceptor/guard),
                     app.setup.ts (prefix/versioning, shared with e2e tests), swagger.ts, config/ (Zod env),
                     health/, prisma/ + redis/ (global clients), common/ (AppException + error filter, Zod DTOs +
                     pipe, request context, auth/ decorators + CsrfGuard + RolesGuard, rate-limit/,
                     Swagger error decorator), core/audit/, core/org/ (integrity rules; org-integrity.ts),
                     core/access/ (AccessService, ScopeGuard, SubsystemPermissionGuard),
                     core/subsystems/ (SubsystemRegistry + sync, catalog, GrantsService),
                     subsystems/ (index.ts = loaded subsystems, demo/, _template/, README),
                     core/auth/ (JwtAuthGuard, tokens,
                     sessions, links, AuthService, /me), core/users/ (+ memberships, admin scopes),
                     core/mail/ (MailService + SMTP transport), i18n/ (API catalogs: <locale>/mail.json),
                     cli/ (prod Super Admin seed),
                     generated/ (Prisma client, git-ignored). prisma/: schema.prisma, migrations/, seed.ts.
                     Tests: src/**/*.spec.ts (unit), test/**/*.e2e-spec.ts (test/support: app, fixtures, test DB).
apps/web/            Next.js 16 App Router (webpack bundler). messages/<locale>/<ns>.json, src/i18n/
                     (request config, settings, message loading, locale/timezone cookie actions),
                     src/proxy.ts (redirect to /login), src/app ((public) auth pages, (portal) shell, profile,
                     dashboard, s/[subsystem], admin/*, confirm-email), src/components (ui/ primitives, auth/, portal/,
                     admin/), src/lib (api/ client + generated openapi.json/schema.d.ts, session queries,
                     error messages, admin/ queries + permissions + unit helpers),
                     src/types/next-intl.d.ts (type-safe keys), src/subsystems/ (WEB_SUBSYSTEMS, demo/, README).
                     e2e/ = Playwright tests (playwright.config.ts).
packages/shared/     Isomorphic code: locale registry (SUPPORTED_LOCALES, DEFAULT_LOCALE, LOCALE_METADATA),
                     resolveLocale(). Built with tsc to dist/ (`shared` dev service rebuilds on change).
packages/config/     tsconfig bases (node.json, nextjs.json), ESLint flat config + local rules.
packages/i18n-tools/ `pnpm i18n:check` implementation (config: /i18n.config.json).
docker/              dev.Dockerfile (toolchain only), api/web multi-stage prod Dockerfiles, caddy/Caddyfile
                     (security headers; the page CSP comes from apps/web/src/proxy.ts + src/lib/csp.ts).
docker-compose*.yml  base + dev override + prod override (log rotation, migrate one-off).
scripts/             VPS operations (POSIX sh, run on the host): compose.sh wrapper, deploy/rollback/smoke,
                     backup/restore. .github/workflows: ci.yml (also reusable), deploy.yml (tag -> GHCR -> SSH).
load/                k6 scripts. docs/: operations.md, vps-setup.md (Ubuntu 24.04 + Docker, beginners),
                     local-vps-setup.md (LAN server, Caddy internal CA), load-testing.md, i18n.md, ideas.md.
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
- **API patterns** (Phase 1): request/response shapes are Zod schemas in `packages/shared`,
  wrapped with `createZodDto()` in the API (validation + OpenAPI). Expected failures throw
  `AppException` (or `notFound`/`conflict`/`unprocessable`) with a code from `ErrorCode`.
  Every write runs in `prisma.$transaction`, locks the unit/parent rows it depends on
  (`org-integrity.ts`) and calls `AuditService.record(tx, ...)` inside the same transaction.
  Lists are paginated (`listQuerySchema`); soft-deleted rows are always filtered out.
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
- Prisma client is generated into `apps/api/src/generated` on `pnpm install` (postinstall);
  after editing `schema.prisma` run `make migrate-dev NAME=...` (it runs `prisma generate`
  afterwards, because Prisma 7's `migrate dev` no longer does) and restart
  the api service. Prisma 7's `migrate reset` does not seed – `make db-reset` seeds explicitly.
- e2e tests use the `<db>_test` database (auto-created + migrated); the dev stack's Postgres
  and Redis must be running (`make up`). Data-moving migrations get a test like
  `test/migration-6a.e2e-spec.ts` (scratch `<db>_test_migration` database: earlier
  migrations, old-model rows, the migration, then an empty `prisma migrate diff`).
- The API is created with `bodyParser: false`; `configureApp()` (async) registers the JSON
  parser and cookies. New entry points/tests must do the same or Fastify throws
  `FST_ERR_CTP_ALREADY_PRESENT`.
- Prisma `orderBy` with `nulls: 'first'|'last'` only works on nullable columns (500 otherwise).
- **CSP** (Phase 7): scripts run only with the per-request nonce (`'strict-dynamic'`); an
  inline `<script>` needs `nonce` from `headers().get(NONCE_HEADER)`. New origins (CDN,
  analytics, images) must be added to `src/lib/csp.ts`. API responses carry a deny-all CSP.
- **Ops scripts** are POSIX sh for a Linux host; `.gitattributes` keeps them LF. Deploys
  pull only the portal images; Postgres/Redis/Caddy updates are a separate step.
- **New token-like tables** (expiring rows) belong in `core/retention/purge-expired.ts`
  (daily `dist/cli/purge-expired.js`) and its e2e test.
- `pnpm audit` overrides live in `pnpm-workspace.yaml` (`overrides:`); after changing them run
  `pnpm install --no-frozen-lockfile` in `make sh`.
- `pnpm deploy` in the API image runs with `--ignore-scripts` (postinstall `prisma generate`
  fails outside the workspace; the client is already compiled into `dist/`).

## Auth and access model

- Global guards in order: `CsrfGuard` (mutating requests need `X-Requested-With`) ->
  `JwtAuthGuard` (deny by default; loads the live session + user each request) ->
  `RolesGuard` -> `ScopeGuard`. `@AllowPendingPasswordChange()` marks routes usable while
  `mustChangePassword` is set. `@CurrentUser()` gives the `AuthenticatedUser`.
- **Every route needs exactly one policy**: `@Public()`, `@SignedIn()`, `@Roles(...)` or
  (subsystem routes under `/s/<key>` only) `@RequireSubsystemPermission(...)`
  (method-level overrides class-level; org controllers default to `@Roles('SUPER_ADMIN')`).
  No policy = 403 at runtime and a failing `test/route-policy.e2e-spec.ts`.
- **Routes open to ADMIN that address one entity** (`:id` in the path) must carry
  `@ManagedScope(entity, 'param:id')` (or `'body:<field>'`, `deny: 'parent'` for a parent
  in a create body). Out of scope = 404 (like missing); a role that can never do it = 403.
- **Lists**: services get `scope = await access.scopeOf(user)` and AND
  `access.<entity>Where(scope)` into the Prisma filter (`{ AND: [filters, scopeWhere] }`),
  never filter in memory. All permission logic lives in `core/access/access.service.ts`.
- **Cache**: Admin scopes are cached in Redis under a global generation; any change that
  can alter a scope (admin scopes, HUB properties, deleting a property/HUB, leaving the
  ADMIN role) must call `access.invalidate()` after the transaction commits.
- Users in an Admin's scope = users with a membership in a department of a managed
  property; Admins write only USER accounts and never change roles.
- **Departments (Phase 6a)**: `departments` is the organization's catalog (Super Admin
  writes, Admins of the org read); `property_departments` = a Department at a Property
  (soft-deleted, no own status; re-assigning restores the same id). Memberships
  (`propertyDepartmentId`), `DEPARTMENT` grants/grant targets and tree nodes use the
  assignment id; `departmentId` in the API always means the catalog row.
  `PUT /properties/:id/departments` replaces assignments (blocked with members, removes
  grants, invalidates the access cache). `ScopeGuard` field rules apply to PATCH only.
- **Login** is `{ login, password }` (EID or e-mail; `@` decides). EIDs are upper-cased,
  5–10 chars, unique incl. deleted accounts; legacy accounts without one get
  `USER_EID_REQUIRED` on PATCH. E-mail changes go through `EmailChangeService`
  (`email_change_tokens`, link `/confirm-email#token=`, sessions revoked on confirm).
- Cookies `access_token` (JWT) and `refresh_token` (opaque, path `/api/v1/auth`); details in
  the plan.md Decision log. Rate limits via `RateLimiterService` (Redis, keys `rl:*`).
- Mail: a new template = a section in `apps/api/src/i18n/<locale>/mail.json` for every
  locale + the `MailTemplate` union. Resolve the recipient locale with `I18nService.resolveLocale`.
- e2e helpers (`test/support/app.ts`): `resetState`, `createUser`, `signIn`,
  `signInAsSuperAdmin` (makes `t.http()` an authenticated agent), `t.mail.sent` (captured
  mail; `failing` simulates outages), `tokenFromMail`. `t.anon()` already sends the CSRF header.
  `GET /audit-logs` is scoped by `access.auditLogWhere(scope, actorId)`.
  `buildAccessWorld(t)` (`test/support/access-world.ts`) builds two organizations, a
  property-scoped and a HUB-scoped Admin, and users with memberships; its `dep1`… are
  assignments (`id`) with their catalog `departmentId`. `OrgFixtures`: `catalogDepartment`,
  `assign`, and `department(propertyId)` (catalog row + assignment). `createUser` sets an
  EID (`eid: null` = legacy account). New tables must be
  added to the `TRUNCATE` in `resetState`. New endpoints: add rows to
  `test/access-matrix.e2e-spec.ts` and the route list in `platform.e2e-spec.ts`.

## Web app conventions (Phase 5)

- Data fetching in **client components** with TanStack Query and the typed `api` client
  (`@/lib/api/client`, openapi-fetch); wrap calls in `unwrap()` to get data or an
  `ApiError` (`code`). Server components render layouts/page wrappers only and never
  call the API. Shared queries: `useMe`, `useMeAccess` (`@/lib/session`).
- After changing API routes or DTOs run `make openapi`; the API e2e test
  `openapi.e2e-spec.ts` fails while the committed document is stale.
- Errors: `useErrorMessage()` maps `ApiError.code` to `errors.codes.<CODE>`; form
  validation messages come from Zod issue codes via `FormField` (`common.validation.*`).
- Forms: `method="post"`, submit disabled until `useHydrated()`, `onSubmit={(e) => void
form.handleSubmit(...)(e)}`. States: `PageSkeleton`, `StateMessage`, `LoadError`.
- Session: the API sets `has_session` with the auth cookies; `src/proxy.ts` redirects to
  `/login?returnTo=` without `access_token`/`has_session`; the client refreshes silently
  on 401 and sends the user to `/login?reason=expired` when that fails.
- Locale/time zone come from cookies (`NEXT_LOCALE`, `portal_tz`) that the client syncs
  with the profile (`syncPreferencesAction`); the portal language switcher also saves
  `users.locale`.
- Playwright (`apps/web/e2e/`) runs in the `playwright` compose service against the dev
  stack (`http://caddy`); tests create `@e2e.test` users in the dev DB, read Mailpit, and
  assert texts from the real catalogs (`e2e/support/messages.ts`). A global setup warms
  every page (add new pages to `e2e/support/global-setup.ts`): first compiles push Fast
  Refresh to all tabs and break parallel tests. Units created by tests use `testCode()`
  (`E2E...`) and are soft-deleted in teardown; accounts get `testEid()` (EIDs of deleted
  accounts stay taken). `t()` in e2e fills `{name}` only, not ICU plurals.
  `accessibility.spec.ts` (axe, WCAG A/AA, every page × en/pl × light/dark) and
  `responsive.spec.ts` (768×1024, no horizontal scroll) cover every page: add new pages
  to their lists. The whole suite shares the per-IP login limit (20 per 15 min; `make test-ui`
  clears it first): new tests should reuse one session instead of signing in per case.
  After `pnpm add` in the web app, restart the `web` dev service (500s otherwise).
- Colors: only theme tokens (`bg-card`, `text-success-text`, `text-warning-text`, `text-brand` ...),
  never Tailwind palette classes; `--brand` amber is for marks and focus, not text (contrast).
  The portal top bar has the `dark` class (navy in both themes).
- Admin panel (Phase 6): `src/lib/admin/` (`adminKeys` – every mutation invalidates
  `adminKeys.all` + `sessionKeys.access`; `useAdminPermissions()` for visibility only;
  `indexTree`/`unitLabel`/`catalogDepartments`; `unit-api.ts`). PATCH sends dirty fields only; memberships,
  Admin scopes and grants are whole-list PUTs. Editors seeded from a query are keyed by
  the entity id (not `dataUpdatedAt`, which would reset them after saving). Destructive
  actions use `ConfirmDialog`. Audit labels: `admin.audit.actions.<entity>.<verb>` – add
  one for every new `AuditAction`.

## How to add a subsystem

Full steps: `apps/api/src/subsystems/README.md`. In short: copy `_template/` to
`apps/api/src/subsystems/<key>/`, write the `SubsystemManifest` (permissions, default
roles, supported scopes; every text an i18n key under `subsystems.<key>.`), register it in
`onModuleInit`, list the module in `src/subsystems/index.ts` (flag in `config/env.ts` if
optional), put request/response schemas in `packages/shared/src/subsystems/<key>.schemas.ts`,
guard every route with `@RequireSubsystemPermission(key, code, { type, from })` under the
controller path `s/<key>`, add the manifest to `manifests.spec.ts` and e2e tests. Web side:
`apps/web/src/subsystems/<key>/` registered in `WEB_SUBSYSTEMS`, namespace
`messages/<locale>/subsystems.<key>.json` for every locale (`apps/web/src/subsystems/README.md`).

- Manifests are synced to the DB at startup (advisory lock); roles/permissions follow the
  manifest exactly, subsystems missing from the build become `registered = false`.
- Subsystem access is **only via grants** (`user_subsystem_grants`), never via portal role;
  a grant covers its unit and everything below (org > division > property > department,
  HUB > properties > departments). Unknown subsystem = 404, disabled = 403
  `SUBSYSTEM_DISABLED`, no grant = 403 `SUBSYSTEM_PERMISSION_DENIED`.
- Grant changes, subsystem status changes, syncs and unit deletions (which remove grants
  on the unit via `removeGrantsOnUnit`) call `access.invalidate()`; grants are cached
  under the same Redis generation as Admin scopes.
- e2e tests run with `ENABLE_DEMO_SUBSYSTEM=true`; `resetState` keeps the synced subsystem
  catalog and resets subsystem status to ACTIVE.
