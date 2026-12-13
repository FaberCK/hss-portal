# PLAN: Portal – Module 0 "Access, Organizational Structure and Login"

> Working document for Claude Code. Read it at the start of every session.
> After finishing each task, tick it `[x]` and add a short note to the "Decision log" at the end.

---

## 1. Goal and scope

Build the foundation of a web portal on which business subsystems will be added in later stages.

**Module 0 covers:**

1. Login / logout / password recovery.
2. Management of the organizational structure: **Organization → Division → Property → Department**, plus the auxiliary unit **HUB**. Departments are an **organization-wide catalog** assigned to Properties (change request 2026-12-05, Phase 6a).
3. Management of users and their permissions (portal roles + assignment to scopes).
4. A **subsystem registry** and a per-subsystem permission mechanism (empty "slots" for future modules).
5. **Multilanguage (i18n) support across the whole portal** (see section 9).
6. Audit log of changes.
7. Infrastructure: Docker (dev + build/prod), CI, deployment to a Linux VPS.

**Out of scope (for now):** business logic of any subsystem, SSO/SAML, MFA (we only leave hooks), mobile app.

---

## 2. Language and documentation conventions (mandatory)

- **All code, identifiers, code comments, commit messages, documentation (README, `docs/`, `CLAUDE.md`) and seed/demo data are written in English.**
- **Code comments must be in English and must be meaningful**: explain *why*, not *what*. Every exported function, class, NestJS module/service, guard and non-trivial React component gets a short doc comment (TSDoc `/** ... */`). Complex logic (especially access/scope resolution) must be commented step by step.
- **No hard-coded user-facing strings** in the UI or in e-mail templates – everything goes through the i18n layer (section 9).
- API error responses use **stable machine-readable error codes** (e.g. `AUTH_INVALID_CREDENTIALS`); the human-readable text is produced by the client in the user's language.
- Enforce with tooling where possible (ESLint rules such as `eslint-plugin-i18next`/`no-literal-string` for the frontend, `eslint-plugin-jsdoc` / `eslint-plugin-tsdoc` for doc comments on exported symbols).

---

## 3. Portal roles (global level)

| Role | Description | Scope of action |
|---|---|---|
| `SUPER_ADMIN` | Manages the whole portal | Entire structure, all users, subsystem registry, settings, audit |
| `ADMIN` | Manages assigned units | Only Properties and/or HUBs assigned in `admin_scopes` (+ their Departments and users) |
| `USER` | Regular user | Can log in to the portal; receives permissions **per subsystem** (section 7) |

### Assumptions about ADMIN (to be confirmed – see section 15)

- Can: edit data of own Properties, **assign catalog Departments to own Properties and remove them** (Phase 6a; before: create/edit/deactivate Departments in own Properties), create and edit users assigned to own Properties, grant them access to subsystems **within the Admin's own scope**.
- Cannot: create/delete Organizations, Divisions, Properties and HUBs; **create, edit or delete catalog Departments** (Super Admin only, Phase 6a); assign the `ADMIN`/`SUPER_ADMIN` role; act outside own scope (including via hand-crafted API calls).
- An Admin's scope = union of: Properties assigned directly + Properties belonging to assigned HUBs.

---

## 4. Technology stack (recommendation)

Selection criteria: extensibility (modular monolith with sharp boundaries), ease of development (one language across the repo, strong typing, good support for AI coding agents), simple deployment to a single VPS.

| Layer | Choice | Rationale |
|---|---|---|
| Language | **TypeScript** (entire repo) | Shared types/schemas between front and back, one ecosystem |
| Runtime | **Node.js 22 LTS** (or newer LTS) | Stability, well-supported Docker images |
| Backend | **NestJS** (Fastify adapter) | Modular architecture = natural "slots" for subsystems; DI, guards, interceptors; OpenAPI |
| ORM / migrations | **Prisma** | Readable schema, migrations, types; `$queryRaw` for hierarchical queries if needed |
| Database | **PostgreSQL 17** (min. 16) | Relations, `ltree`/CTEs for hierarchies, JSONB, maturity |
| Cache / sessions / rate limiting | **Redis 7** | Cache of resolved permissions, token blacklist, login attempt limits |
| Frontend | **Next.js (App Router) + React + TypeScript** | Route groups (`/s/[subsystem]`), layouts, middleware; easy to extend |
| UI | **Tailwind CSS + shadcn/ui** (Radix) | Components owned in the repo, full control, accessibility |
| Client data | **TanStack Query**, **React Hook Form + Zod** | Query cache, forms, validation shared with the backend |
| **i18n (frontend)** | **next-intl** (or `react-i18next` if a strong reason appears – record it in the decision log) | Message catalogs, ICU plurals, locale-aware formatting, App Router support |
| **i18n (backend)** | **nestjs-i18n** (or equivalent) | Localized e-mails and server-generated text; locale resolution per request/user |
| API contract | **OpenAPI** generated from NestJS → generated client (`openapi-typescript` / `orval`) | No hand-maintained API types |
| Validation | **Zod** (in `shared` package) or `class-validator` in the API – pick one and stick to it | Consistency |
| Auth | Custom: **argon2id**, short-lived JWT access token + rotating refresh token in an httpOnly cookie | Full control, no vendor lock-in; path to OIDC later |
| Reverse proxy / TLS | **Caddy** (automatic HTTPS via Let's Encrypt) | Simplest configuration on a VPS (alternative: Traefik) |
| Monorepo | **pnpm workspaces** (+ optionally Turborepo) | Shared packages, fast builds |
| Tests | **Vitest/Jest** (unit), **Supertest** (API e2e), **Playwright** (UI e2e) | Full test pyramid |
| Quality | ESLint, Prettier, `tsc --noEmit`, Husky + lint-staged, Conventional Commits | |
| CI/CD | **GitHub Actions** → images to **GHCR** → `docker compose pull && up -d` on the VPS | Simple and repeatable |
| Logs / monitoring | `pino` (JSON logs), health checks, later Prometheus/Grafana or Uptime Kuma | |
| Mail (dev) | **Mailpit** in docker compose | Preview of password-reset/invitation e-mails |

> Docker is **not an obstacle** – we use it both in dev (hot reload via bind mounts) and in build/prod (multi-stage builds, production images).

---

## 5. Architecture

**Modular monolith**: one API (NestJS), one frontend (Next.js), one database. Subsystems are modules in the API and route groups in the frontend – no microservices at the start. Module boundaries are nevertheless strict, so a service can be extracted later.

```
                 ┌────────────────────────── VPS (Docker) ──────────────────────────┐
 Browser ───────►│ Caddy (443)                                                       │
                 │   ├─ /api/*  ─► api (NestJS)  ─► PostgreSQL                      │
                 │   └─ /*      ─► web (Next.js)     └► Redis                       │
                 └───────────────────────────────────────────────────────────────────┘
```

- Frontend and API are exposed under **one domain** (`/api` proxied by Caddy) → cookies with `SameSite=Lax`, no CORS problems.
- The API is the single source of truth for permissions. The frontend only shows/hides UI elements based on `/api/me/access`, but **every operation is authorized on the backend**.

### 5.1. Repository structure

```
portal/
├─ apps/
│  ├─ api/                       # NestJS
│  │  ├─ prisma/                 # schema.prisma, migrations, seed.ts
│  │  └─ src/
│  │     ├─ main.ts
│  │     ├─ common/              # guards, decorators, filters, interceptors, pagination
│  │     ├─ config/              # env validation
│  │     ├─ i18n/                # backend translations (e-mails etc.): <locale>/<namespace>.json
│  │     ├─ core/                # core modules (Module 0)
│  │     │  ├─ auth/
│  │     │  ├─ users/
│  │     │  ├─ org/              # organizations, divisions, properties, departments, hubs
│  │     │  ├─ access/           # AccessService (scope and permission resolution)
│  │     │  ├─ subsystems/       # subsystem registry + per-subsystem roles/permissions
│  │     │  └─ audit/
│  │     └─ subsystems/          # <— FUTURE SUBSYSTEMS GO HERE (1 folder = 1 module)
│  │        └─ _template/        # template + README on how to add a subsystem
│  └─ web/                       # Next.js
│     ├─ messages/               # frontend translations: <locale>/<namespace>.json
│     └─ src/
│        ├─ i18n/                # locale config, request config, helpers
│        ├─ app/
│        │  ├─ (public)/login, forgot-password, reset-password
│        │  ├─ (portal)/         # layout with navigation after login
│        │  │  ├─ page.tsx      # dashboard: tiles of available subsystems
│        │  │  ├─ admin/        # org, users, subsystems, audit
│        │  │  └─ s/[subsystem]/ # <— FUTURE SUBSYSTEMS (dynamic routes)
│        ├─ components/          # ui (shadcn), layout, forms, tables
│        ├─ lib/                 # api-client, auth, permissions helpers
│        └─ subsystems/          # <— frontend modules of subsystems (manifest + pages + messages)
├─ packages/
│  ├─ shared/                    # types, enums (roles, scope types, locales), Zod schemas, constants
│  └─ config/                    # shared tsconfig, eslint, prettier
├─ docker/
│  ├─ api.Dockerfile             # multi-stage: deps → build → runner
│  ├─ web.Dockerfile
│  └─ caddy/Caddyfile
├─ docker-compose.yml            # common base
├─ docker-compose.dev.yml        # dev override: bind mounts, hot reload, Mailpit
├─ docker-compose.prod.yml       # prod override: images from GHCR, Caddy, restart policy
├─ .env.example
├─ .github/workflows/ci.yml, deploy.yml
├─ CLAUDE.md                     # project conventions for Claude Code
├─ plan.md
└─ README.md
```

### 5.2. Hook for subsystems

**Backend** – each subsystem is a NestJS module implementing a contract:

```ts
/**
 * Describes a subsystem to the portal core.
 * Registered at startup and synchronized with the `subsystems*` tables.
 */
export interface SubsystemManifest {
  key: string;                  // unique, lower kebab-case, e.g. "warehouse"
  nameKey: string;              // i18n key of the display name (resolved on the client)
  descriptionKey?: string;      // i18n key of the description
  icon?: string;
  basePath: string;             // frontend route: /s/<key>
  permissions: { code: string; nameKey: string; descriptionKey?: string }[];   // permission catalog
  defaultRoles: { code: string; nameKey: string; permissions: string[] }[];    // starter roles
  supportedScopes: ScopeType[]; // org levels on which access can be granted
}
```

- A subsystem module registers its manifest at startup (`SubsystemRegistry.register(manifest)`); the core synchronizes it with the `subsystems`, `subsystem_permissions` and `subsystem_roles` tables.
- Subsystem endpoints are protected with a decorator:
  `@RequireSubsystemPermission('warehouse', 'stock.read', { scopeFrom: 'propertyId' })`.
- A subsystem **does not implement its own login** – it uses the portal session and `AccessService`.
- A subsystem **ships its own translations** (own namespace) – see section 9.

**Frontend** – each subsystem is a directory `apps/web/src/subsystems/<key>/` with `manifest.ts`, pages and its own message catalogs, mounted under `/s/[subsystem]/...`. The main navigation is built from the list of subsystems available to the user (`/api/me/access`).

**Stub to verify the mechanism:** add one example subsystem `demo` (flag `ENABLE_DEMO_SUBSYSTEM=true` in dev) with 2 permissions, one page and its own translations in all shipped locales – it proves that the registry, permissions, routing and i18n work end-to-end. Disabled by default in prod.

---

## 6. Data model (PostgreSQL / Prisma)

Conventions: `id` = UUID v7 (or cuid2), `createdAt`, `updatedAt`, soft-delete (`deletedAt`) for organizational entities and users, `snake_case` in the database via `@@map`/`@map`. Indexes on foreign keys and searchable fields. Every model and non-obvious field gets an English `///` doc comment in `schema.prisma`.

### 6.1. Organizational structure

| Table | Key fields | Notes |
|---|---|---|
| `organizations` | name, code (unique), status, default_locale, default_timezone | Ready for multiple organizations (multi-org); UI for a single one at the start |
| `divisions` | organization_id, name, code, status | `unique(organization_id, code)` |
| `properties` | division_id, name, code, address, status | `unique(division_id, code)` |
| `departments` | ~~property_id~~ **organization_id**, name, code, status, parent_department_id (nullable, **unused in MVP**) | **Phase 6a:** one catalog per organization, `unique(organization_id, code)`; managed by SUPER_ADMIN (before: `property_id`, `unique(property_id, code)`) |
| `property_departments` | property_id, department_id, organization_id, deleted_at (no own status: the catalog Department's status applies) | **Phase 6a:** "Department D at Property P" – the unit people work in and grants point to; `unique(property_id, department_id)`; assigned by SUPER_ADMIN or an ADMIN of the Property |
| `hubs` | organization_id, name, code, description, status | **Auxiliary**, cross-cutting unit |
| `hub_properties` | hub_id, property_id | M:N – a HUB groups Properties (also from different Divisions) |

Auxiliary denormalization: keep `organization_id` in `departments` and `properties` (easier filtering and data isolation).

> **Shared departments (Phase 6a):** the structure tree shows Organization → Division → Property → assigned Departments; the catalog itself is a list per organization. Migration: existing per-property departments are merged into the catalog by `(organization_id, code)` (name from the oldest row) and each old row becomes a `property_departments` row **with the same id**, so memberships, grants and audit history keep pointing at the right "department at a property".

> **Assumption about HUB:** a HUB is a logical grouping of Properties (e.g. regional/operational), independent of the Division tree. Assigning an Admin to a HUB gives them the scope of all Properties of that HUB. If a HUB should work differently – see section 15.

> **Names of units** (organization/division/property/department/hub names) are stored as plain data in a single language in MVP. The model must not block adding translatable names later (e.g. a `*_translations` table) – record this as a possible extension in `docs/ideas.md`.

### 6.2. Users and access

| Table | Key fields | Notes |
|---|---|---|
| `users` | email (unique, lower), **eid (Phase 6a: employee ID and login name, required, 5–10 characters, unique across the portal, case-insensitive)**, password_hash, first_name, last_name, phone?, status (`INVITED`/`ACTIVE`/`DISABLED`/`LOCKED`), global_role (`SUPER_ADMIN`/`ADMIN`/`USER`), organization_id, **locale**, **timezone**, must_change_password, failed_login_count, locked_until, last_login_at, password_changed_at | `locale` = user's preferred UI/e-mail language (nullable → falls back to organization default) |
| `user_department_memberships` | user_id, ~~department_id~~ **property_department_id** (Phase 6a), is_primary, position? | "Where the user works"; may belong to many Departments (of one or many Properties) |
| `admin_scopes` | user_id, scope_type (`PROPERTY`/`HUB`), scope_id | Management scope for the `ADMIN` role |
| `sessions` | user_id, refresh_token_hash, user_agent, ip, expires_at, revoked_at, rotated_from_id | Rotation + reuse detection |
| `password_reset_tokens` | user_id, token_hash, expires_at, used_at | Single use, short TTL |
| `email_change_tokens` | user_id, new_email, token_hash, requested_by, expires_at, used_at | **Phase 6a:** single use, short TTL; the address changes only when the link sent to the new address is opened |
| `invitations` | email, token_hash, invited_by, expires_at, accepted_at, locale | Invitations with password setup; e-mail sent in the invitee's locale |
| `audit_logs` | actor_user_id, action, entity_type, entity_id, before (JSONB), after (JSONB), ip, user_agent, created_at | Append-only; stores codes, not localized text |

### 6.3. Subsystems

| Table | Key fields |
|---|---|
| `subsystems` | key (unique), name_key, description_key, icon, base_path, status (`ACTIVE`/`DISABLED`), supported_scopes |
| `subsystem_permissions` | subsystem_id, code, name_key, description_key (`unique(subsystem_id, code)`) |
| `subsystem_roles` | subsystem_id, code, name_key, is_system (`unique(subsystem_id, code)`) |
| `subsystem_role_permissions` | role_id, permission_id |
| `user_subsystem_grants` | user_id, subsystem_id, role_id, scope_type (`ORGANIZATION`/`DIVISION`/`PROPERTY`/`HUB`/`DEPARTMENT`), scope_id, granted_by, granted_at, expires_at? |

Meaning of `user_subsystem_grants`: "User X has role R in subsystem Y **within scope** Z". From Phase 6a a `DEPARTMENT` scope id is a `property_departments` id (a Department at one Property), never a catalog Department. A scope works downwards through the tree (a grant on a Division covers its Properties and Departments; a grant on a HUB covers its Properties and their Departments).

---

## 7. Permissions – how they work

1. **Portal level:** `global_role` decides access to the admin panel and the management scope (section 3).
2. **Subsystem level:** `USER` (and an Admin acting as a subsystem user) has permissions resulting from `user_subsystem_grants`. Without a grant the subsystem is invisible and inaccessible (`403`).
3. **`SUPER_ADMIN`** has full access to portal administration; access to subsystem business data still comes from grants (separation of administration from data) – *to be confirmed, section 15*.
4. **`AccessService`** (the only place for this logic):
   - `getManagedPropertyIds(user)` – Properties managed by an Admin (direct + via HUBs),
   - `canManage(user, entityType, entityId)` – whether the user can manage the given unit,
   - `resolveScopeProperties(scopeType, scopeId)` – expands a scope into a set of Properties,
   - `hasPermission(user, subsystemKey, permissionCode, target?)` – evaluates grants including downward inheritance,
   - `getEffectiveAccess(user)` – DTO for `/api/me/access`.
   - Results cached in Redis (per user), **invalidated** on every change to structure/grants/scopes.
5. **NestJS guards:** `JwtAuthGuard` (global), `RolesGuard` (`@Roles('SUPER_ADMIN')`), `ScopeGuard` (`@ManagedScope('property', 'param:id')`), `SubsystemPermissionGuard`.
6. **Least privilege** and **deny by default**: an endpoint without an authorization decorator must be detected by a test (a test asserting that every route has an explicit policy – `@Public()` or a role/permission requirement).
7. All lists (e.g. users, Properties) are filtered **in the database query** according to the caller's scope – not in the UI.

---

## 8. Authentication and security

**Login flow**
1. `POST /api/v1/auth/login` (email + password) → verify with argon2id → create session.
2. The response sets cookies: `access_token` (JWT, ~15 min) and `refresh_token` (opaque, ~7–30 days), both `HttpOnly; Secure; SameSite=Lax`; refresh with `Path=/api/v1/auth`.
3. `POST /api/v1/auth/refresh` – refresh token rotation; reuse of an old token = revocation of the whole session family.
4. `POST /api/v1/auth/logout` – revokes the current session; `POST /api/v1/auth/logout-all`.
5. `GET /api/v1/me` and `GET /api/v1/me/access` – profile and effective permissions.

**Requirements**
- [x] Passwords: argon2id, complexity policy (min. 12 characters, no most-common-passwords), a password change revokes other sessions.
- [x] Account lockout after N failed attempts (e.g. 5 / 15 min), rate limiting per IP and per account (Redis).
- [x] No account enumeration (identical response for password reset regardless of whether the e-mail exists; constant response time where possible).
- [x] CSRF protection: `SameSite=Lax` + required custom header (e.g. `X-Requested-With`) or double-submit token for mutating methods.
- [x] Security headers (Helmet / Caddy): CSP, HSTS, `X-Content-Type-Options`, `Referrer-Policy`. (Phase 7: Caddy + per-request CSP nonce.)
- [x] Input validation everywhere (DTO/Zod), no raw SQL built by concatenation.
- [x] Secrets only from env / Docker secrets; `.env` in `.gitignore`.
- [x] Audit: logins (successful/failed), role/grant/structure changes, password resets. (Grants are audited since Phase 4.)
- [ ] Future hooks: MFA (TOTP) – field and `SecondFactorProvider` interface; OIDC/SSO – `AuthProvider` interface. **Deferred by decision (2026-12-02, Phase 2):** not built as empty interfaces; the seam is that a sign-in (password check and session creation) happens only in `AuthService.login`, where a second factor or an external identity provider plugs in (docs/ideas.md, "MFA and SSO").
- [x] Seed the first `SUPER_ADMIN` from `SEED_SUPERADMIN_EMAIL` / `SEED_SUPERADMIN_PASSWORD` (with `must_change_password=true`). The seed is idempotent.

---

## 9. Multilanguage support (i18n / l10n) – required

The final portal **must be multilanguage**. This is a foundational requirement: the i18n layer is built in **Phase 0/5**, not added at the end.

### 9.1. Requirements

- **Supported locales are configuration, not code.** The list lives in `packages/shared` (`SUPPORTED_LOCALES`, `DEFAULT_LOCALE`) and in env (`DEFAULT_LOCALE`, `ENABLED_LOCALES`). Adding a language = adding message catalogs + registering the locale; no component changes.
- **Locales shipped in Module 0:** `en` (source language) and `pl`. The architecture must allow adding more (e.g. `de`, `uk`, `cs`) without refactoring. Default locale is configurable (`DEFAULT_LOCALE`).
- **Locale resolution order (frontend and backend):** user profile (`users.locale`) → organization default (`organizations.default_locale`) → browser `Accept-Language` (for not-logged-in pages) → `DEFAULT_LOCALE`.
- **Language switcher:** available on the login page (stored in a cookie) and in the user menu/profile (persisted to `users.locale`).
- **Message catalogs:** JSON files per locale and namespace: `apps/web/messages/<locale>/<namespace>.json`, e.g. `common`, `auth`, `admin`, `errors`, `subsystems.<key>`. Use **ICU MessageFormat** for plurals, genders and interpolation. Keys are descriptive and stable (e.g. `admin.users.form.email.label`), never the English sentence itself.
- **Backend:** localized e-mails (password reset, invitation, lockout notice) rendered in the **recipient's** locale. API errors return **codes** + parameters; no localized text in API responses except e-mails. Backend catalogs live in `apps/api/src/i18n/<locale>/`.
- **Formatting:** dates, times, numbers, currencies and lists formatted with `Intl` / next-intl formatters according to locale and the user's timezone (`users.timezone`, fallback to organization). Store all timestamps in UTC.
- **Subsystems:** every subsystem registers its own translation namespace and ships catalogs for all enabled locales; manifests reference i18n keys (`nameKey`, ...), not literal names. The `_template` subsystem demonstrates this.
- **Layout robustness:** use CSS logical properties (`margin-inline-start`, etc.) and avoid fixed-width text containers so RTL languages (e.g. Arabic, Hebrew) can be added later; `dir` attribute set from locale metadata.
- **Fallback:** a missing key falls back to the default locale (and is logged in dev); it must never render a raw key in production silently – CI catches missing keys first.

### 9.2. Tooling and quality gates

- [x] A script `pnpm i18n:check` (run in CI) verifies that: every key used in code exists in the source locale (`en`), every enabled locale has the same key set (no missing/extra keys), ICU syntax is valid, and no unused keys remain.
- [x] ESLint rule forbidding literal user-facing strings in JSX (allow-list for technical strings).
- [x] Type-safe keys (generated TypeScript types from the `en` catalog) so a typo in a key fails the typecheck.
- [x] Playwright e2e: switch language on the login page, log in, verify the persisted preference after re-login, and check that a localized e-mail is sent in the user's language (via Mailpit API).
- [x] Documentation `docs/i18n.md` (in English): how to add a language, how to add keys, naming conventions, how subsystems add namespaces, translation workflow (e.g. export/import for translators).

---

## 10. API (REST outline, prefix `/api/v1`)

| Area | Endpoints (abbreviated) | Who |
|---|---|---|
| Auth | `POST /auth/login`, `/auth/refresh`, `/auth/logout`, `/auth/logout-all`, `/auth/forgot-password`, `/auth/reset-password`, `/auth/accept-invitation`, `POST /auth/change-password`, `POST /auth/confirm-email-change` (Phase 6a); `POST /auth/login` accepts the EID or the e-mail (Phase 6a) | public / logged in |
| Profile | `GET /me`, `PATCH /me` (incl. `locale`, `timezone`), `POST /me/email-change` (Phase 6a), `GET /me/access`, `GET /me/sessions`, `DELETE /me/sessions/:id` | logged in |
| Organizations | `GET/POST /organizations`, `GET/PATCH/DELETE /organizations/:id` | SUPER_ADMIN |
| Divisions | `GET/POST /divisions`, `GET/PATCH/DELETE /divisions/:id` | SUPER_ADMIN (read: ADMIN in scope) |
| Properties | `GET/POST /properties`, `GET/PATCH/DELETE /properties/:id` | SUPER_ADMIN (write); ADMIN (read + edit own) |
| Departments (catalog, Phase 6a) | `GET/POST /departments`, `GET/PATCH/DELETE /departments/:id` | SUPER_ADMIN (write); ADMIN (read the catalog of own organization) |
| Property departments (Phase 6a) | `GET/PUT /properties/:id/departments` | SUPER_ADMIN; ADMIN for own Properties |
| HUBs | `GET/POST /hubs`, `GET/PATCH/DELETE /hubs/:id`, `PUT /hubs/:id/properties` | SUPER_ADMIN (write); ADMIN (read own) |
| Structure tree | `GET /org/tree` (filtered by scope) | SUPER_ADMIN / ADMIN |
| Users | `GET/POST /users`, `GET/PATCH /users/:id` (incl. `eid`; list search covers `eid`), `POST /users/:id/email-change` (Phase 6a), `POST /users/:id/disable`, `/enable`, `/reset-password`, `/invite` | SUPER_ADMIN; ADMIN in scope |
| Admin scopes | `GET/PUT /users/:id/admin-scopes` | SUPER_ADMIN |
| Memberships | `GET/PUT /users/:id/memberships` | SUPER_ADMIN; ADMIN in scope |
| Subsystems | `GET /subsystems`, `PATCH /subsystems/:key` (enable/disable), `GET /subsystems/:key/roles`, `GET /subsystems/:key/permissions` | SUPER_ADMIN (write); ADMIN (read) |
| Grants | `GET/PUT /users/:id/subsystem-grants` | SUPER_ADMIN; ADMIN in scope |
| Audit | `GET /audit-logs` (filters: actor, entity, date range) | SUPER_ADMIN; ADMIN (own scope only) |
| Health | `GET /health` (liveness), `GET /health/ready` (DB + Redis) | public (internal) |

Common: pagination (cursor/offset), sorting, search, consistent error format (`{ code, message, details }` where `message` is a developer-facing English text and `code` is what clients translate), Swagger docs at `/api/docs` (dev only or behind the SUPER_ADMIN role). All API documentation and Swagger descriptions are in English.

---

## 11. Frontend – screens and UX

**Public**
- Login (**EID or e-mail**, Phase 6a), "Forgot password", set new password, accept invitation, **confirm e-mail change** (Phase 6a). All with a **language switcher**.

**After login (portal layout)**
- Top bar: portal name, language switcher, theme switcher, user menu (profile, sessions, log out).
- Dashboard: tiles of subsystems available to the user (from `/me/access`); a message when no subsystems are assigned.
- Profile: data, **language and timezone preferences**, password change, active sessions, **e-mail change with confirmation (Phase 6a)**.

**Admin panel (`/admin`)** – visible to `ADMIN` and `SUPER_ADMIN`, content filtered by scope
- **Structure:** tree Organization → Division → Property → Department with add/edit/deactivate actions; separate **HUBs** tab (list + assigning Properties). **Phase 6a:** separate **Departments** tab (organization catalog: Super Admin adds/edits/deletes, Admin reads); in the tree a Property lists its assigned Departments with "Assign departments" (Super Admin, Admin of the Property).
- **Users:** list with filters (status, role, Property/Department), user form (incl. preferred language, **EID and "Change e-mail"**), assignments to Departments, Admin scopes (Super Admin only), **subsystem access matrix** (subsystem × role × scope). **Phase 6a:** the "Department to add" picker filters by department name and/or Property; one click adds the user to **all Departments of a Property or HUB** (only those in the caller's scope; existing memberships kept).
- **Subsystems:** list of registered subsystems, status, catalog of permissions and roles (read-only preview).
- **Audit:** table of events with filters (event types rendered via translated labels).

**UX / technical requirements**
- [x] i18n from day one (section 9); no hard-coded strings.
- [x] Responsive (desktop-first, usable on tablet). (Phase 8: `e2e/responsive.spec.ts`.)
- [x] Accessibility (WCAG AA – use Radix/shadcn, labels, focus, contrast); `lang` and `dir` attributes on `<html>` follow the active locale. (Phase 8: automated axe scan `e2e/accessibility.spec.ts`; keyboard and screen-reader wording are not machine-checked.)
- [x] Consistent states: loading (skeleton), empty, error, no permission (403).
- [x] Next.js middleware redirects unauthenticated users to `/login` (with `returnTo`); real authorization is still on the API.
- [x] Confirmations for destructive operations; soft-delete instead of hard delete.

---

## 12. Docker and environments

### 12.1. Dev (`docker compose -f docker-compose.yml -f docker-compose.dev.yml up`)
- Services: `postgres`, `redis`, `api` (watch mode, bind mount `apps/api`), `web` (Next dev, bind mount), `mailpit` (UI on :8025), optionally `adminer`/`pgadmin`.
- Hot reload works without rebuilding images; `node_modules` in a named volume (avoids host-platform problems).
- Commands in `Makefile` or `package.json`: `make up`, `make down`, `make logs`, `make migrate`, `make seed`, `make test`, `make lint`, `make i18n-check`, `make psql`.
- Migrations and seed are run explicitly (a command), not "magically" on every start.

### 12.2. Build / Prod
- **Multi-stage Dockerfile** for `api` and `web`: `deps` → `build` → `runner` (minimal image, non-root user, `NODE_ENV=production`, healthcheck). Next.js in `output: 'standalone'` mode.
- Images tagged with commit SHA + `latest`/version, published to GHCR in CI.
- `docker-compose.prod.yml`: `caddy`, `web`, `api`, `postgres`, `redis`; `restart: unless-stopped`; internal network – **only Caddy exposes 80/443**; volumes: `pgdata`, `redisdata`, `caddy_data`.
- Prod migrations: a separate step / one-off container `api migrate` (`prisma migrate deploy`) before starting the new version.
- Backup: `pg_dump` script in host cron + retention + recommendation of off-VPS copies; describe the restore procedure in `docs/operations.md`.
- Health: `healthcheck` in compose for all services; `depends_on: condition: service_healthy`.

### 12.3. CI/CD (GitHub Actions)
- `ci.yml` (PR): install (pnpm cache) → lint → typecheck → **i18n check** → unit → API e2e (Postgres/Redis services) → build images (no push).
- `deploy.yml` (merge to `main` / tag): build + push to GHCR → SSH to VPS → `docker compose pull && docker compose up -d` → migrations → smoke test `/health/ready`.
- Secrets: in GitHub Secrets / on the VPS in an `.env` file (chmod 600), never in the repo.

### 12.4. Configuration (`.env.example`)
`DATABASE_URL`, `REDIS_URL`, `JWT_ACCESS_SECRET`, `JWT_ACCESS_TTL`, `REFRESH_TTL_DAYS`, `COOKIE_DOMAIN`, `APP_URL`, `SMTP_HOST/PORT/USER/PASS/FROM`, `SEED_SUPERADMIN_EMAIL`, `SEED_SUPERADMIN_PASSWORD`, `DEFAULT_LOCALE`, `ENABLED_LOCALES`, `DEFAULT_TIMEZONE`, `ENABLE_DEMO_SUBSYSTEM`, `LOG_LEVEL`, `RATE_LIMIT_*`. Env validation at startup (the app does not start with a bad configuration). Every variable in `.env.example` has an English explanatory comment.

---

## 13. Implementation plan (phases)

Each phase ends with: a working `docker compose up`, green tests, a commit (Conventional Commits) and an update of this file. **Do not move to the next phase until the acceptance criteria of the previous one are met.**

### Phase 0 – Repo foundation and Docker
- [x] pnpm monorepo, `apps/api`, `apps/web`, `packages/shared`, `packages/config`.
- [x] ESLint/Prettier/tsconfig, Husky + lint-staged, commitlint; lint rules for English doc comments and no literal UI strings.
- [x] Dockerfiles (dev + prod), `docker-compose*.yml`, Caddyfile, `.env.example`, Makefile.
- [x] `GET /health` in the API, start page in web; Caddy proxies both.
- [x] **i18n skeleton:** `SUPPORTED_LOCALES`/`DEFAULT_LOCALE` in `packages/shared`, next-intl configured, `en` + `pl` catalogs with `common` namespace, language switcher stub, `pnpm i18n:check` script wired into CI.
- [x] `CLAUDE.md` (conventions incl. language rules, commands, rules for adding subsystems) and `README.md` – in English.
- **Acceptance:** `make up` starts everything; `/` and `/api/health` work through Caddy; start page renders in both `en` and `pl`; CI passes (including i18n check).

### Phase 1 – Database and organizational structure (backend)
- [x] Prisma schema (section 6.1) with English `///` comments, migrations, demo-structure seed (dev, English names).
- [x] `org` module: CRUD for Organization/Division/Property/Department/HUB + `hub_properties`, `GET /org/tree`.
- [x] Integrity validations (unique codes, no deletion of units with active children – cascading deactivation or a block).
- [x] Soft-delete, change audit (interceptor).
- **Acceptance:** e2e tests of CRUD and integrity rules; Swagger describes all endpoints; all exported symbols have English doc comments.

### Phase 2 – Users and login (backend)
- [x] `users` module (incl. `locale`, `timezone`) + `SUPER_ADMIN` seed.
- [x] `auth` module: login, refresh with rotation, logout, password reset, invitations, password change, account lockout, rate limiting.
- [x] E-mail sending (`MailService` abstraction, Mailpit in dev) with **localized templates** (`en`, `pl`) rendered in the recipient's locale.
- [x] Stable error codes for all auth failures.
- [x] `/me`, `/me/sessions`.
- **Acceptance:** tests of happy paths and attacks (refresh-token reuse, brute force, expired tokens); login audit; e-mail language test.

### Phase 3 – Authorization and scopes (backend)
- [x] `AccessService`, `admin_scopes`, guards (`RolesGuard`, `ScopeGuard`), cache + invalidation in Redis.
- [x] List filtering by scope, user endpoints with Admin restrictions.
- [x] Test "every route has an explicit access policy".
- **Acceptance:** test matrix: SUPER_ADMIN / ADMIN (Property, HUB, out of scope) / USER × operations → expected `200/403/404`.

### Phase 4 – Subsystem registry and grants (backend)
- [x] `SubsystemRegistry`, `SubsystemManifest` contract (i18n-key based), DB synchronization.
- [x] Tables and endpoints for roles/permissions/grants, `SubsystemPermissionGuard`, `/me/access`.
- [x] `demo` subsystem (behind a flag) + `_template` + README "How to add a subsystem" (incl. how to add its translations).
- **Acceptance:** a user with a grant in `demo` sees and calls endpoints; without a grant `403`; downward scope inheritance works (tests).

### Phase 5 – Frontend: login and portal shell
- [x] Layout, theme, full i18n wiring (`en`, `pl`), locale resolution order (section 9.1), language switcher (login page + user menu), generated API client from OpenAPI, TanStack Query.
- [x] Pages: login, forgot/reset, accept-invitation, profile (+ language/timezone, sessions, password change).
- [x] Redirect middleware, session-expiry handling (silent refresh).
- [x] Dashboard with subsystem tiles + route `/s/[subsystem]` (renders module from `src/subsystems`, loads its translation namespace).
- **Acceptance:** Playwright tests: login, wrong password (localized error), logout, password reset, redirect of an unauthenticated user, language switch persisted per user.

### Phase 6 – Frontend: admin panel
- [x] Structure: tree + forms + HUBs.
- [x] Users: list, form, memberships, Admin scopes, subsystem access matrix.
- [x] Subsystems (preview), Audit (translated event labels).
- [x] UI element visibility according to `/me/access` (without relying on it for security).
- **Acceptance:** e2e: Super Admin creates a structure → creates an Admin with a scope → the Admin logs in and sees/edits only their scope → the Admin grants a user access to `demo` → the user sees the tile. Every admin screen is fully translated in `en` and `pl`.

### Phase 6a – Change requests (2026-12-05): shared departments, EID, membership tools
Requested by the project owner after Phase 6; details decided in section 15, Q12. Done 2026-12-05 (see the Decision log for deviations from this text).
- [x] **Department catalog per organization:** migration `departments` → catalog (`organization_id`, `unique(organization_id, code)`) + `property_departments` (old department ids kept as assignment ids); memberships and `DEPARTMENT` grants move to `property_departments`; integrity rules and audit (`department.*` for the catalog, `property.departments_replaced` for assignments).
- [x] **Access rules:** catalog writes SUPER_ADMIN only; ADMIN reads the catalog of their organization and replaces the Departments of own Properties (`PUT /properties/:id/departments`, `@ManagedScope`). Removing an assignment that still has members is blocked (`ORG_UNIT_HAS_CHILDREN`, as deleting a department was); deleting a catalog Department is blocked while any Property uses it; grants on a removed assignment are removed (audited) and the access cache invalidated. `AccessService` fragments (departments in scope, users in scope, audit scope, grant inheritance) follow the new model; access matrix and route-policy tests updated.
- [x] **User EID as login name:** `users.eid` – **required**, 5–10 characters (letters, digits, `-`; never `@`, so a login identifier is unambiguous), **unique across the portal** (case-insensitive: at login the organization is not known yet). Set when the user is created (Super Admin, or an Admin for users in scope) and editable by whoever may edit the user; shown in the users list and searchable; audited. Existing accounts get the column empty and must be given an EID: the users list flags accounts without one, saving such a user requires it, and the dev seed sets EIDs. Stored upper-cased with a plain unique index (nulls allowed only for those legacy rows).
- [x] **Login with EID or e-mail:** the login field accepts either (contains `@` → e-mail, else EID); same generic `AUTH_INVALID_CREDENTIALS`, lockout and rate limits per account and per typed identifier; "Forgot password" still asks for the e-mail (required for every user). Login page label and Playwright tests updated in `en`/`pl`.
- [x] **E-mail change with confirmation:** the user in their profile, and SUPER_ADMIN/ADMIN (in scope, USER accounts for Admins) in the user form, request a new address; a single-use link (`email_change_tokens`, localized mail `emailChange`) goes to the new address and a notice (`emailChanged`) to the old one; the address changes only when the link is opened (`POST /auth/confirm-email-change`), uniqueness is checked again then, and all other sessions of the user are revoked. Audited (`user.email_change_requested`, `user.email_changed`, actor kept). Removed from docs/ideas.md.
- [x] **Membership editor:** "Department to add" picker with a name filter and a Property filter; "Add all departments of…" a Property or HUB in one click (adds the missing assignments in the caller's scope, keeps existing ones, saved with the existing whole-list `PUT /users/:id/memberships`).
- [x] **Admin UI:** Departments tab (catalog), assignment dialog per Property in the structure tree; `make openapi`, `en` + `pl` catalogs.
- **Acceptance:** API e2e for the catalog and assignments (Super Admin vs Admin vs User, out-of-scope = 404), the migration keeps existing memberships/grants working (test on data created with the old model), EID validation and uniqueness; Playwright: Super Admin creates catalog Departments → Admin assigns them to own Property → Admin adds a user to all Departments of that Property with one click and sets the user's EID; both locales.

### Phase 7 – Hardening and VPS deployment
- [x] Security headers, CSP, cookie review, dependency review (`pnpm audit`).
- [x] Prod images, `docker-compose.prod.yml`, Caddy with TLS, deploy pipeline, backup + restore procedure.
- [x] `docs/operations.md` (deploy, rollback, migrations, backup, secret rotation, creating the first Super Admin) and `docs/i18n.md` – in English.
- [x] Basic login load test (e.g. k6) and DB index review.
- **Acceptance:** deployment from scratch on a clean VPS following the docs; smoke tests green; rollback verified.
  - Verified 2026-12-05 on a stand-in VPS (bundle-only directory, images pulled from a registry, TLS via Caddy, smoke tests, backup with S3 upload, restore, rollback to a release that does not know the newest migration). The run on the real VPS is done by the project owner following docs/operations.md (section 15 Q10).

### Phase 8 – Polish before the first subsystem
Requested by the project owner on 2026-12-10, after the first production deployment.
- [x] **Branding** (section 15 Q8): portal name, logo, favicon, theme colors, e-mail sender name and texts in `en` and `pl`. (2026-12-11: VaultDesk, see the Decision log.)
- [x] **Accessibility check** (section 11): an automated axe scan (WCAG 2.1 A/AA rules) of every page in Playwright, signed out and signed in, in `en` and `pl`; fix the findings.
- [x] **Tablet check** (section 11): the key Playwright scenarios at a tablet viewport (768×1024, portrait); fix layouts that overflow or hide controls.
- [x] **Plan bookkeeping:** tick the items finished in earlier phases (security headers, `docs/i18n.md`) and record the outcome of the MFA/SSO hook item.
- **Acceptance:** no axe violations on any page in either locale; the tablet run is green; the new branding shows on every screen and in every e-mail in both locales.

---

## 14. Testing and quality

- **Unit:** `AccessService` (most important logic – coverage as complete as possible), auth services, validations, i18n locale-resolution helper.
- **API e2e (Supertest + real Postgres/Redis in Docker):** role × scope matrix, auth paths.
- **UI e2e (Playwright):** key scenarios from phases 5–6, in at least two locales.
- **Definition of Done for each task:** code + tests + types without errors + lint clean + **English doc comments on all exported/non-trivial code** + **no hard-coded UI strings; `pnpm i18n:check` passes** + OpenAPI docs updated + audit entry (if it changes data) + no secrets in the repo.

---

## 15. Open questions / assumptions to confirm

Adopt the stated defaults until the project owner decides otherwise (record them in the "Decision log"), but **flag them after Phase 1**:

1. **HUB** – is it a grouping of Properties (assumed), or an independent parent/parallel unit with its own Departments?
   - **Decided 2026-12-02:** a grouping of Properties of one organization (as built in Phase 1).
2. **Multiple organizations** – does the portal serve several independent Organizations (the model allows it; the UI defaults to one)?
   - **Decided 2026-12-02:** one organization in the UI; the model stays multi-org ready.
3. **Admin permissions scope** – can an Admin create Properties/HUBs and grant the Admin role (default: no)?
   - **Decided 2026-12-02:** no. Only SUPER_ADMIN creates Properties/HUBs and grants the ADMIN role.
4. **User membership** – must a user belong to at least one Department (default: no, optional)?
   - **Decided 2026-12-02:** optional.
5. **Super Admin access to subsystem data** – does it come from grants only (default: yes) or is it automatically full?
   - **Decided 2026-12-02:** grants only (no automatic access).
6. **Account creation** – invitations/manual by admins only (default), or also self-registration? Is an e-mail domain restriction required?
   - **Decided 2026-12-02:** invitations/manual creation by admins only; no self-registration, no domain restriction.
7. **MFA / SSO (Microsoft Entra ID, Google)** – when and for whom?
   - **Decided 2026-12-02:** not in Module 0; auth code keeps a seam for TOTP MFA and Entra ID/Google SSO (docs/ideas.md).
8. **Domain, portal name, branding** – working name, domain and colors. → *Answered 2026-12-11: name **VaultDesk**, shield logo, palette navy #0F172A / amber #D97706 / emerald #059669 / crimson #DC2626 / slate #F8FAFC, borders #E2E8F0, cards #FFFFFF; e-mail sender name VaultDesk; production domain `org.e-process.pl`.*
   - **Open:** working name "Portal", placeholder domain and default shadcn theme until decided; nothing in Phase 7 depends on it (the domain is configuration: `SITE_ADDRESS`, `APP_URL`).
9. **Data retention** – how long to keep audit logs and sessions; GDPR requirements (user data export/erasure).
   - **Decided 2026-12-05:** purge expired tokens only – sessions and e-mail links (password reset, invitation, e-mail change) are deleted 30 days after they ended, by a daily job; the audit log is kept indefinitely. GDPR export/erasure is not part of Module 0 (docs/ideas.md).
10. **VPS parameters** – RAM/CPU/disk (affects container limits and backup strategy).
   - **Decided 2026-12-05:** the owner deploys on their own VPS following docs/operations.md (sized for 2 vCPU / 4 GB); releases go through GitHub Actions + GHCR; nightly `pg_dump` with 14 days of local copies and off-site copies in S3-compatible storage. No container limits: one portal per VPS, and the load test showed the API's CPU as the only bottleneck.
11. **Languages** – besides `en` and `pl`, which languages are planned and who provides translations? Which locale is the default? Should unit names (Division/Property/Department/HUB) be translatable?
   - **Decided 2026-12-02:** `en` + `pl`; `en` is the default/fallback (an organization may default to `pl`); unit names stay single-language (translatable names in docs/ideas.md).
12. **Change requests of 2026-12-05 (Phase 6a)**
   - **Decided 2026-12-05:** a) a user works in "Department D **at Property P**" (memberships and grants point to the Property's assignment); b) EID is **required**, **5–10 characters**, and is the **login name** – the login accepts the EID or the e-mail; e-mail stays required; c) "add all departments of a HUB" adds only Departments of HUB Properties in the caller's scope; d) removing a Department from a Property is blocked while users are members there; e) the e-mail can be changed by the user in the profile and by admins in the user form, always confirmed through a link to the new address.

---

## 16. Conventions for Claude Code

- Work in **phases** from section 13, in small, coherent commits (`feat(org): …`, `fix(auth): …`).
- Before a major architectural decision not covered by the plan – **stop and ask**; make smaller decisions yourself and record them in the "Decision log".
- Do not add dependencies without need; prefer popular, maintained libraries; record the rationale for major new dependencies.
- Run all commands **in containers** (via `make` / `docker compose exec`) so the environment is reproducible.
- **Everything in the codebase is in English** – identifiers, comments, commit messages, docs, seed data. **User-facing text exists only in translation catalogs** (`en` is the source, `pl` shipped alongside).
- Write useful English comments: doc comments on exported symbols, "why" comments on non-obvious logic, and especially thorough comments in `AccessService`, guards and auth code.
- Permission logic only in `AccessService` and guards – never scattered across controllers/components.
- Do not log passwords, tokens or full personal data.
- Keep `CLAUDE.md` up to date (commands, structure, conventions) – it is your project memory.

---

## 17. Decision log

_(Claude Code fills this in as it goes: date – decision – rationale.)_

- 2026-12-02 – **Phase 0 completed.** Defaults of section 15 adopted; nothing blocking for Phase 0.
- 2026-12-02 – **Node.js 24 LTS** (`node:24-alpine`) – current LTS; all chosen tools support it.
- 2026-12-02 – **ESM everywhere** (`"type": "module"`, `module: nodenext`) – NestJS 12 is ESM-only; one module system for the whole repo.
- 2026-12-02 – **TypeScript pinned to ~6.0** (not 7.0) – typescript-eslint supports `<6.1` and the Nest 12 CLI ships TS 6.0.
- 2026-12-02 – **ESLint 9.39 (not 10)** – eslint-config-next's bundled `eslint-plugin-react`/`-import`/`-jsx-a11y` do not support ESLint 10. Dev-only tool, low risk; revisit (docs/ideas.md).
- 2026-12-02 – **pnpm 12 supply-chain defaults kept**: `minimumReleaseAge` (versions published within the last day are rejected, so Next is pinned to 16.4.6 rather than 16.5.0 released the same day) and install scripts denied except `allowBuilds` (`@swc/core`, `esbuild`).
- 2026-12-02 – **Zod** is the single validation library (env config now; DTOs shared with the web later) – section 4 asked to pick one.
- 2026-12-02 – **Vitest** for all tests (API compiled with `unplugin-swc` for decorator metadata), Supertest for API e2e – one runner across the monorepo; Nest 12's default Jest setup needs experimental VM modules for ESM.
- 2026-12-02 – **Locale not in the URL**: next-intl without i18n routing; locale resolved per request by `resolveLocale()` in `packages/shared` (user → cookie → organization → Accept-Language → default). The portal sits behind a login, so localized URLs bring no SEO value and would complicate the subsystem routes.
- 2026-12-02 – **Language names via `Intl.DisplayNames`** (autonyms), not catalogs – no translation needed per language pair.
- 2026-12-02 – **`pnpm i18n:check` implemented in `packages/i18n-tools`** using the TypeScript compiler API to bind `t()` calls to their `useTranslations`/`getTranslations` namespace (regexes cannot handle several translators per file). It also checks that translations keep the source placeholders.
- 2026-12-02 – **"English comments" enforced heuristically** by a local ESLint rule that rejects non-ASCII letters in comments; doc comments enforced by `eslint-plugin-jsdoc` (`require-jsdoc`, `publicOnly`).
- 2026-12-02 – **Web uses webpack, not Turbopack** (dev and build) – Docker Desktop on Windows does not forward bind-mount file events; webpack polling reloads in ~3 s, Turbopack's polling recompiled but kept serving stale server components. Same bundler in prod for parity.
- 2026-12-02 – **Dev containers**: one toolchain image for all Node services, repo bind-mounted, `node_modules` per workspace package in named volumes, a one-off `install` service gates the apps, a `tools` profile service runs lint/test/typecheck. Husky hooks run lint-staged/commitlint in that container so the host needs only Docker.
- 2026-12-02 – **Single Caddyfile for dev and prod** – `SITE_ADDRESS=:80` serves plain HTTP in dev (published on :8080), a domain name enables automatic HTTPS in prod.
- 2026-12-02 – **Health**: `/api/health` (liveness, version-neutral) now; `/api/health/ready` (DB + Redis) comes with Prisma in Phase 1. Web exposes `/healthz` for its container healthcheck.
- 2026-12-02 – **Dev Postgres published on 127.0.0.1:15432** (not 5432) to avoid clashing with a locally installed PostgreSQL.
- 2026-12-02 – **Phase 1 completed.** Section 15 questions flagged in the phase report; defaults still apply.
- 2026-12-02 – **Prisma 7** with the `prisma-client` generator (ESM output in `apps/api/src/generated`, git-ignored, generated on `postinstall`) and the `@prisma/adapter-pg` driver adapter; config in `prisma.config.ts`. `prisma` is a runtime dependency so the API image can run `prisma migrate deploy`.
- 2026-12-02 – **IDs are UUID v7** (`uuid(7)`, time-ordered, good index locality); timestamps are `timestamptz(3)`.
- 2026-12-02 – **Integrity policy: block, not cascade.** Delete is refused while non-deleted children exist (409 `ORG_UNIT_HAS_CHILDREN`); deactivation is refused while active children exist (409 `ORG_UNIT_HAS_ACTIVE_CHILDREN`); creating or re-activating a unit needs an active parent (422 `ORG_PARENT_NOT_FOUND` / 409 `ORG_PARENT_INACTIVE`). Explicit bottom-up changes are easier to reason about and audit than silent cascades. Parent rows are locked (`SELECT … FOR UPDATE`) so concurrent child creation and parent deletion cannot leave orphans.
- 2026-12-02 – **Units do not move between parents** (parent ids are not updatable). Moving a property would silently change Admin scopes (Phase 3); if needed it becomes an explicit operation (docs/ideas.md).
- 2026-12-02 – **Codes are unique including soft-deleted rows** (plain unique indexes; Prisma has no partial indexes). A deleted unit's code stays reserved, which also keeps audit history unambiguous. Codes are normalized to upper case.
- 2026-12-02 – **HUB rules**: a HUB groups properties of its own organization only; newly added properties must be ACTIVE, inactive members may stay; `PUT /hubs/:id/properties` replaces the whole set. Deleting a property removes its HUB links; deleting a HUB dissolves its links (both audited).
- 2026-12-02 – **Audit written in the same transaction as the change** by `AuditService`, with before/after snapshots. The "interceptor" part is `RequestContextInterceptor`, which captures actor/IP/User-Agent in AsyncLocalStorage; an interceptor alone could not see the before-state or guarantee atomicity.
- 2026-12-02 – **Zod DTOs without nestjs-zod** (its peers stop at Nest 11): a small `createZodDto` + global `ZodValidationPipe`, and OpenAPI schemas generated with `z.toJSONSchema()` through Swagger's `_OPENAPI_METADATA_FACTORY`. Schemas live in `packages/shared` for reuse by the web.
- 2026-12-02 – **One error format** `{ code, message, details }` from a global exception filter; Prisma unique/not-found errors are mapped to `CONFLICT`/`NOT_FOUND`, unknown errors to `INTERNAL_ERROR` (logged, never leaked).
- 2026-12-02 – **Temporary `PreAuthGuard`**: until Phase 2 adds login, non-`@Public()` routes are refused (401 `AUTH_REQUIRED`) in production and open only in development/test. Keeps "deny by default" true from the first endpoint.
- 2026-12-02 – **Swagger at `/api/docs` outside production only.**
- 2026-12-02 – **Readiness** `/api/health/ready` checks PostgreSQL and Redis with a 2 s timeout each, 503 `SERVICE_UNAVAILABLE` with per-dependency status otherwise; liveness stays dependency-free.
- 2026-12-02 – **E2E tests use a separate `<db>_test` database** (created and migrated by Vitest global setup, truncated between tests, files run sequentially); the dev database is never touched.
- 2026-12-02 – **Migrations in production** run as a one-off `migrate` service from the API image before the API starts.
- 2026-12-02 – **Section 15 answered by the project owner** (Q1–Q7, Q11; all plan defaults confirmed): HUB = grouping of properties; single organization in the UI on a multi-org model; ADMIN cannot create structure or grant ADMIN; department membership optional; SUPER_ADMIN reaches subsystem data only through grants; accounts by invitation only; MFA/SSO deferred with a seam in the auth code; `en` default + `pl`, unit names untranslated. Q8–Q10 (branding, retention, VPS) stay open until Phase 7.
- 2026-12-02 – **Phase 2 completed.** Security headers (§8) stay with Phase 7 (Caddy); MFA/SSO seams are documented in docs/ideas.md rather than built as empty interfaces (owner deferred MFA/SSO).
- 2026-12-02 – **Session cookies**: `access_token` = HS256 JWT (`iss` portal-api, `aud` portal, `sub` user, `sid` session family), 15 min, `Path=/`; `refresh_token` = opaque 256-bit random value stored as SHA-256, `Path=/api/v1/auth`, 14 days sliding. Both `HttpOnly; SameSite=Lax`, `Secure` in production. The JWT is never trusted alone: every request loads the live session family and user, so logout, disable and password changes take effect immediately (one indexed query; Redis caching is an idea).
- 2026-12-02 – **Refresh rotation**: one `sessions` row per refresh token, grouped by `family_id`; rotation atomically claims the row (`UPDATE … WHERE revoked_at IS NULL`), so two concurrent refreshes cannot both win. Presenting a rotated token revokes the whole family (`REUSE_DETECTED`, audited, 401 `AUTH_REFRESH_REUSED`). No grace period for concurrent tabs yet (docs/ideas.md).
- 2026-12-02 – **Lockout and rate limits in Redis**: per-IP login limit (default 20 / 15 min, 429 `RATE_LIMITED`) and a per-e-mail failure counter (default 5 / 15 min) kept for unknown addresses too, so lockout cannot reveal which accounts exist. Reaching it sets `LOCKED` + `locked_until`, mails the owner and answers 423 `AUTH_ACCOUNT_LOCKED` (with `Retry-After`) even for the right password. A lock does not end existing sessions (otherwise anyone could sign a user out). argon2id runs against a dummy hash for unknown users; `DISABLED` is revealed only after the correct password.
- 2026-12-02 – **CSRF**: `SameSite=Lax` plus a required `X-Requested-With` header on mutating methods (`CsrfGuard`, 403 `CSRF_HEADER_MISSING`). Guard order: CSRF → `JwtAuthGuard` (deny by default, `@Public()` opt-out) → temporary `RolePolicyGuard`.
- 2026-12-02 – **Temporary `RolePolicyGuard`** replaces `PreAuthGuard` until Phase 3's `AccessService`: `@Public()` routes open, `@SignedIn()` routes for any signed-in user, everything else SUPER_ADMIN only. Memberships and `admin_scopes` are Phase 3 work.
- 2026-12-02 – **Links carry the token in the URL fragment** (`/reset-password#token=…`), so it never reaches server logs or `Referer` headers. Reset links live 60 min, invitations 7 days, both single-use and stored hashed; issuing a new link invalidates older ones. Forgot-password always answers 202 and caps mails at 3 per address per window.
- 2026-12-02 – **Password policy**: 12–128 characters, rejected if among the ~49k most common passwords (`@zxcvbn-ts/language-common` list), if it contains the e-mail's local part, or equals the current one (422 `AUTH_PASSWORD_TOO_WEAK` with `details.reasons`). argon2id via `@node-rs/argon2` (prebuilt, no install scripts, OWASP defaults). A reset unlocks the account and ends all sessions; a change keeps the current session and ends the others.
- 2026-12-02 – **`invitations.user_id`** added to the planned table: the account is created as `INVITED` up front (so admins see pending people), the invitation only sets its password. **`users.organization_id` is nullable** for SUPER_ADMIN only (enforced in the service).
- 2026-12-02 – **Mail after commit**: invitation mail is sent after the user row is committed; a failure answers 503 with `details.userId` and the admin re-sends with `POST /users/:id/invite`. Anti-enumeration mails (reset, lockout) are fire-and-forget. Templates are ICU catalogs in `apps/api/src/i18n/<locale>/mail.json`, locale = user → organization → `DEFAULT_LOCALE`; one shared layout, all interpolated values HTML-escaped. `nodemailer` behind a `MailTransport` interface.
- 2026-12-02 – **Last active SUPER_ADMIN is protected** (demote/disable refused, all Super Admin rows locked `FOR UPDATE`); administrators cannot change their own role or disable themselves. Production seeds the first Super Admin in the `migrate` service after `migrate deploy` (idempotent, `must_change_password`).
- 2026-12-02 – **Fastify body parsing**: the app is created with `bodyParser: false` and `configureApp()` registers a JSON parser that treats an empty body as "no body" (browsers send `Content-Type: application/json` with an empty `POST /auth/refresh`) and otherwise delegates to Fastify's parser (prototype-poisoning protection kept).
- 2026-12-03 – **"Facility" renamed to "Property" everywhere** (owner decision): models, tables (`properties`, `hub_properties`), columns (`property_id`), API routes (`/api/v1/properties`, `propertyIds`), error/audit codes (`ORG_HUB_PROPERTY_INVALID`, `property.*`, `hub.properties_replaced`), schemas, seed, tests and docs. Done before Phase 3 so scopes and the frontend start with the final term. Migration `20261203090000_rename_facility_to_property` renames in place (no data loss) and rewrites existing audit `action`/`entity_type` values; JSON snapshots stay as recorded. Earlier log entries were updated to the new term.
- 2026-12-03 – **Phase 3 completed.** `GET /me/access` stays with Phase 4 (it reports subsystem grants); `GET /audit-logs` (section 10) is not in any phase yet and was not built.
- 2026-12-03 – **Users in an Admin's scope** (owner decision): a user is in scope when they have a membership in a department of one of the Admin's properties (memberships stay optional; users without one are Super Admin territory). Admins see such users of any role but change only USER accounts (owner decision: no Admin can disable or reset another Admin or a Super Admin), never change roles, and may disable/reset a shared user who also works elsewhere (owner decision: one account, one login). Creating a user as Admin requires at least one membership in scope, in the same transaction, so the account never drops out of sight.
- 2026-12-03 – **Memberships and Admin scopes built in Phase 3** (`GET/PUT /users/:id/memberships`, `GET/PUT /users/:id/admin-scopes`, section 10): Admin scope over users depends on memberships, so they could not wait for Phase 6. Admins see and replace only memberships in their properties; others are kept. Setting a primary clears any other primary of the user. A department with members cannot be deleted (block, not cascade); inactive departments/units keep existing members/scopes but take no new ones (as for HUBs).
- 2026-12-03 – **Admin scope reach**: an Admin reads divisions that contain a managed property, reads the HUBs assigned to them, reads and edits (name and address only; code and status are Super Admin fields) their properties, and fully manages departments of those properties. Organizations are Super Admin only; Admins see their organization in `GET /org/tree`. HUB status does not limit the scope; deleted units never count.
- 2026-12-03 – **403 vs 404**: a role that may never perform an operation gets 403 (`RolesGuard`); an entity outside the caller's scope answers 404 exactly like a missing one (`ScopeGuard`), so Admins cannot probe ids. A parent outside the scope in a create body answers 422 `ORG_PARENT_NOT_FOUND`, like a missing parent.
- 2026-12-03 – **Policies are metadata, checked by a test**: `@Public()`, `@SignedIn()` or `@Roles()` on every route (none = 403 at runtime and a failing route-policy test, which also requires `@ManagedScope` on every ADMIN route with an `:id`). Scope checks for lists are Prisma `where` fragments from `AccessService`, ANDed into each list query.
- 2026-12-03 – **Access cache**: an Admin's property/HUB ids are cached in Redis (TTL 5 min) under a global generation number; every change that can alter any scope bumps the generation after its commit. Simpler and safer than per-user invalidation for rare structural changes; per-user keys are an idea. Redis failures fall back to the database.
- 2026-12-03 – **`admin_scopes` keeps the planned polymorphic `scope_type` + `scope_id`** (no foreign key); integrity is kept by the services: units are locked while scopes are set, and deleting a property/HUB or leaving the ADMIN role removes the rows (audited).
- 2026-12-03 – **`AccessService` tests run against the real database** (`test/access-rules.e2e-spec.ts`) instead of mocked unit tests: its logic is mostly query construction, which mocks would not verify. Guards keep pure unit tests.
- 2026-12-03 – **`make migrate-dev` now also runs `prisma generate`**: Prisma 7's `migrate dev` no longer generates the client.
- 2026-12-03 – **Phase 4 completed.** Web catalogs for the demo subsystem's i18n keys and the frontend side of subsystems come with Phase 5 (the keys live only in the manifest until then).
- 2026-12-03 – **Roles are system roles from manifests only**: `subsystem_roles.is_system` stays for later, but there is no endpoint to create custom roles in Module 0 (idea). Sync makes permissions and system roles follow the manifest exactly; removed roles take their grants with them (cascade), and grants on levels a subsystem stops supporting are removed. Subsystems missing from the build are marked `registered = false` (hidden, 404, grants kept so a flag can bring them back). Sync runs in one transaction under a Postgres advisory lock and writes nothing (no audit) when nothing changed; changes are audited as `subsystem.synced` with no actor.
- 2026-12-03 – **Subsystem API under `/api/v1/s/<key>/...`**, mirroring the frontend `/s/<key>`; every route there carries `@RequireSubsystemPermission(key, permission, scope?)` as its access policy (the route-policy test checks that such routes live under `/s/` and nowhere else). `SubsystemPermissionGuard` runs after `ScopeGuard`: unknown/unregistered subsystem 404, disabled 403 `SUBSYSTEM_DISABLED`, missing permission 403 `SUBSYSTEM_PERMISSION_DENIED` (with `details.permission`). Portal roles give no subsystem access (section 15 q5): Super Admins need grants too.
- 2026-12-03 – **Grant evaluation** (`AccessService.hasPermission`): a grant covers its unit and everything below it; a target is covered by itself, its property, division and organization, and every live HUB containing its property. Department grants cover only that department (no upward inheritance). Deleted targets are covered by nothing. Without a `scope` on the route, a grant anywhere is enough (for overview routes; data must still be filtered by the subsystem). Expiry is checked at evaluation time, so expired grants need no cleanup or invalidation; grants are cached per user under the access-cache generation.
- 2026-12-03 – **Who grants what**: Super Admins grant on any unit of the user's organization (any unit when the user has none); Admins see and replace grants only on their properties, the departments of those properties and their HUBs, for users in their scope (USER accounts only, like other writes); grants on divisions/organizations and elsewhere are invisible to them and kept. New grants need an ACTIVE unit and a future expiry. Grants live in `/users/:id/subsystem-grants` (section 10 lists them under users). Deleting a unit removes the grants on it in the same transaction (audited as `removedGrantsFrom`).
- 2026-12-03 – **Phase 5 completed.** Acceptance: Playwright tests (`make test-ui`, `apps/web/e2e/`) for the unauthenticated redirect with `returnTo`, invitation acceptance, a wrong password shown in English and Polish, sign-out, silent renewal of an expired access token, password reset by e-mail (Mailpit: the e-mail arrives in the user's profile language, not the page's) and the language chosen in the portal following the user to a fresh browser.
- 2026-12-03 – **Route protection in the web app** is Next 16's Proxy (`src/proxy.ts`, the successor of middleware). It cannot verify a session (that is the API's job); it only redirects to `/login?returnTo=` when neither `access_token` nor the new **`has_session`** cookie is present. `has_session=1` is an httpOnly, non-secret marker with the refresh token's lifetime and path `/`, set and cleared together with the auth cookies: the refresh cookie itself is scoped to `/api/v1/auth`, so without the marker an expired access cookie would look like "signed out" and skip the silent refresh.
- 2026-12-03 – **Silent refresh** in the API client (`src/lib/api/client.ts`): a 401 from a non-auth endpoint triggers one `POST /auth/refresh` shared by all concurrent requests (refresh tokens rotate; reuse counts as theft), then the request is retried once; if the refresh fails the browser goes to `/login?returnTo=...&reason=expired`.
- 2026-12-03 – **API client generated from OpenAPI**: the API e2e test `test/openapi.e2e-spec.ts` compares the live Swagger document with the committed `apps/web/src/lib/api/openapi.json` (`make openapi` rewrites it and regenerates `schema.d.ts` with `openapi-typescript`); the web app calls the API through `openapi-fetch` with those types and TanStack Query. Fetching happens in client components; server components render layouts only, so the web server never calls the API with the user's cookies. Zod DTO properties that are objects with required fields are emitted as `allOf` + `type: object` so the generated types keep nested fields required.
- 2026-12-03 – **Locale and time zone in the web app**: the web server does not call the API, so `request.ts` reads only cookies. After `/me` loads (and right after login) the client aligns them with the profile (`syncPreferencesAction`): the language cookie becomes `users.locale` (else the existing cookie, else the organization's effective locale) and `portal_tz` the effective time zone; the page refreshes only when something changed. The language switcher on public pages only sets the cookie; in the portal it also saves `users.locale` (`PATCH /me`), so the choice follows the user to other devices and to e-mails.
- 2026-12-03 – **Subsystem frontend convention**: `apps/web/src/subsystems/<key>/` with a `WebSubsystem` (`key`, `icon`, `Page`) registered in `WEB_SUBSYSTEMS`; its texts live in the namespace file `messages/<locale>/subsystems.<key>.json`, nested under `subsystems.<key>` in the message tree (so manifest keys such as `subsystems.demo.permissions.notes.read` resolve unchanged). All namespaces are loaded on every request (small catalogs; per-route loading is an idea). `/s/<key>/...` shows a module only when `/me/access` lists the subsystem; the API still authorizes every call.
- 2026-12-03 – **Forms never submit natively**: auth forms use `method="post"` and keep their submit button disabled until hydration (`useHydrated`). Found by Playwright: a login submitted before hydration was a GET that put the e-mail and password into the URL (and so into access logs). One-time link tokens are read from the URL fragment once (a ref survives Strict Mode's double effects) and removed from the address bar.
- 2026-12-03 – **Playwright setup**: a `playwright` compose service (profile `tools`) runs the official Playwright image with the repo and dev `node_modules` mounted (the dev image is Alpine/musl, Playwright's browsers need glibc). Tests drive the running dev stack through Caddy (`http://caddy`, allowed via `allowedDevOrigins`), create invited users directly in the dev database (no Super Admin password or argon2 needed) and activate them through the real API, read e-mails from Mailpit's API, and soft-delete their `@e2e.test` accounts in the global teardown. `make test-ui` clears the `rl:*` rate-limit counters first. Not part of CI yet (idea).
- 2026-12-04 – **Phase 6 completed.** Admin panel under `/admin` (structure tree with unit dialogs, HUBs with property assignment, users list with filters, user creation, account details and actions, departments, Admin scopes, module access, modules preview, audit log). Acceptance: Playwright `e2e/admin.spec.ts` (Super Admin builds a structure, creates an Admin with a property scope; the Admin sees and edits only that property, creates a user and grants `demo`; the user opens the tile), plus every admin screen in Polish and no administration for plain users.
- 2026-12-04 – **`GET /audit-logs` for Admins = own scope, decided by the owner**: entries about their properties, the departments of those properties (deleted ones included, so history survives deletion), their HUBs, the users currently in their scope, and their own actions; one `AccessService.auditLogWhere()` fragment ANDed into the query, evaluated at request time (scope changes apply to history too). Filters (action, entity type/id, actor, date range) cannot widen it. IP and User-Agent are returned to Super Admins only. Entries carry `entityName`, resolved per page (unit name, user's full name, module key), so the UI needs no extra lookups.
- 2026-12-04 – **Users list filters by property/department** (`propertyId`, `departmentId`: users with a live membership there), ANDed with the scope like every other filter.
- 2026-12-04 – **Admin UI conventions**: `useAdminPermissions()` derives button visibility from `/me` and `/me/access` and the plan's rules, for the UI only (the API decides). All admin queries share the `admin` key prefix and every mutation invalidates it (and `/me/access`). Edit forms send only changed fields (`PATCH`); departments, Admin scopes and grants are edited as whole lists and saved with one `PUT` (the API's replace semantics). The structure tree from `GET /org/tree` is indexed once (`indexTree`) to label units by their path (`Division › Property`). Manifest texts are translated only under `subsystems.`; destructive actions (delete, disable account, turn a module off) ask for confirmation.
- 2026-12-04 – **Playwright against the dev server**: a global setup requests every page once before the tests and the dev server keeps compiled pages (`onDemandEntries`), because each on-demand compile pushed a Fast Refresh rebuild to all open tabs, which aborted navigations and delayed hydration in parallel tests. Admin tests create the Super Admin directly in the database (invitation + real acceptance) and use `E2E…` unit codes that the teardown soft-deletes.
- 2026-12-05 – **Change requests from the project owner, planned as Phase 6a** (before Phase 7): Departments become one catalog per organization (Super Admin adds/edits/deletes; Admins read it and assign catalog Departments to own Properties), users get an optional EID (up to 10 characters), and the membership editor gets a name/Property filter and "add to all departments of a Property or HUB" in one click. This replaces the Phase 1/3 rule that Admins fully manage departments of their properties. Memberships and `DEPARTMENT` grants move to a new `property_departments` assignment (Department at a Property) so Property-based Admin scope and grant inheritance keep working; old department ids are reused as assignment ids in the migration. Open details in section 15, Q12.
- 2026-12-05 – **Phase 6a details decided by the owner** (section 15, Q12): EID required, 5–10 characters, used as login name next to the e-mail, so it is unique across the portal rather than per organization (the organization is unknown at login); e-mail stays required (invitations, resets) and becomes changeable by the user and by admins, effective only after confirmation from the new address. Existing accounts get no invented EID: they are flagged until an admin sets one.
- 2026-12-05 – **Phase 6a completed.** Acceptance: API e2e (`property-departments`, `eid-email` and the updated access matrix, access rules, integrity, tree, audit and subsystem specs), Playwright `admin.spec.ts` (Super Admin creates catalog Departments; the Admin signs in with the EID, assigns them to the own Property, creates a user with an EID and adds them to all Departments of the Property with one click) and `auth.spec.ts` (own e-mail change confirmed from Mailpit, in Polish). The migration is covered by `test/migration-6a.e2e-spec.ts`: in a scratch database it applies the earlier migrations, inserts old-model data (shared codes across properties, inactive and deleted departments, a second organization, memberships, a `DEPARTMENT` grant, audit entries), applies 6a and checks the merge rules, kept ids and references, and that `prisma migrate diff` against `schema.prisma` is empty. It was also applied to the dev data (18 catalog rows, 30 assignments, memberships intact).
- 2026-12-05 – **Assignments have no status and are soft-deleted**: a `property_departments` row is live or removed; the catalog Department's status applies to all of its assignments (inactive: members stay, no new ones, not assignable to more Properties). Removing a Department from a Property soft-deletes the row and removes grants on it; assigning it again restores the same row and id, so history, audit entries and ids stay continuous. Deactivating a Property no longer checks Departments (they have no own status); deleting a Property is blocked while it has assignments; deleting or deactivating an Organization also checks its catalog.
- 2026-12-05 – **Two meanings of "department" in the API, kept apart by name**: `departmentId` is always a catalog Department (`/departments`, users list filter, `propertyIds` on a catalog row), `propertyDepartmentId` is a Department at a Property (memberships). In `GET /org/tree`, grants and grant targets a `DEPARTMENT` unit is an assignment (its node also carries `departmentId`), because that is where people work. `ScopedEntity DEPARTMENT` (catalog) is readable by Admins of the organization and never writable; Admins see only their own Properties in a catalog row's `propertyIds`. The Admin audit scope covers assignments of their Properties (removed ones too) and the catalog Departments used by them.
- 2026-12-05 – **`ScopeGuard` field rules apply to PATCH only**: `PUT /properties/:id/departments` is open to Admins of the Property, while `PATCH /properties/:id` still limits Admins to name and address.
- 2026-12-05 – **Login by EID or e-mail** (`{ login, password }`): a value with `@` is an e-mail (lower-cased), otherwise an EID (upper-cased). The failure counter belongs to the account (`accountFailureKey(userId)`), so failures by EID and by e-mail lock the same account; unknown identifiers lock per typed value as before and are audited with reason `UNKNOWN_LOGIN`. EIDs of deleted accounts stay taken (like e-mails). The Super Admin seed reads `SEED_SUPERADMIN_EID` (default `SUPERADMIN`) and gives an existing seeded account without an EID that value, since no screen lets an administrator set their own EID.
- 2026-12-05 – **E-mail change flow**: the own request needs the current password; an Admin may request it for USER accounts in scope (`@ManagedScope`). A newer request revokes older links; the link (24 h, in the fragment, `/confirm-email`) changes the address only after an explicit click (mail scanners open links), re-checks uniqueness, revokes all sessions and then mails a notice to the old address (best effort). Requests are rate-limited per account, confirmations per IP. A failed mail answers 503 and the request can simply be repeated.
- 2026-12-05 – **Membership editor tools are client-side**: the name/Property filter and "add all departments of a Property or HUB" work on the scope-filtered `GET /org/tree`, so they only ever offer Departments in the caller's scope (and of ACTIVE units); the result is saved with the existing whole-list `PUT /users/:id/memberships`, which checks everything again.
- 2026-12-05 – **Phase 7 completed** (acceptance on the real VPS by the owner, section 15 Q10).
- 2026-12-05 – **CSP with a per-request nonce in the web app, other headers in Caddy**: `src/proxy.ts` sets `script-src 'self' 'nonce-…' 'strict-dynamic'` (plus `'unsafe-eval'` in dev for React Refresh) on the request and response, Next applies the nonce to its scripts and next-themes gets it as a prop; styles allow `'unsafe-inline'` (Next and Radix inject style attributes). Every page is therefore rendered per request, which the portal already did (cookies). Caddy adds HSTS, `nosniff`, `X-Frame-Options: DENY`, Referrer-Policy, Permissions-Policy, COOP/CORP to every response and `Cache-Control: no-store` plus a deny-all CSP to `/api/*`. The web container gets only its three locale variables, no secrets.
- 2026-12-05 – **Cookie review**: auth cookies are `HttpOnly`, `SameSite=Lax`, host-only and `Secure` in production; the preference cookies use the same attributes. No change needed.
- 2026-12-05 – **`pnpm audit` findings fixed with overrides** in `pnpm-workspace.yaml` (`effect` via the Prisma CLI, which the prod migrate job runs; `minimatch` via `@nestjs/cli`); remove them once the parents ship the fixes.
- 2026-12-05 – **Deployment model**: the VPS holds only compose files, the Caddyfile, `scripts/` and `.env`; `deploy.yml` (on a `v*` tag, after the full CI as a reusable workflow) pushes immutable tags to GHCR and runs `scripts/deploy.sh <tag>` over SSH (host key pinned via a secret). The deployed tag lives in `.deploy/release.env`, so `.env` is never rewritten. Deploys pull only the portal images first (a registry failure changes nothing) and never update Postgres/Redis/Caddy, so a rollback cannot either; a failed start or smoke test is reported, not rolled back automatically (an operator decides).
- 2026-12-05 – **Rollback = images only; migrations forward-only and expand/contract**, so the previous release runs on the new schema; `prisma migrate deploy` of an older image ignores newer applied migrations (verified).
- 2026-12-05 – **Backups**: `pg_dump -Fc` in the postgres container, verified with `pg_restore --list` before it counts, 14 days local, upload via the `amazon/aws-cli` image with the dump on stdin and credentials passed by name in the environment (never in a command line). Restore runs in one transaction and flushes Redis (cached scopes and grants belong to the old data).
- 2026-12-05 – **Token retention job** (`node dist/cli/purge-expired.js`, cron): sessions are deleted per family and only when the whole family ended before the cutoff, because rotated rows of a live family are what refresh-token reuse detection matches; each run writes one `system.tokens_purged` audit entry (entity type `SYSTEM`, visible to Super Admins only).
- 2026-12-05 – **Load test and indexes**: k6 sign-in baseline ~33 sign-ins/s on 4 CPUs, limited by Argon2id in the API (docs/load-testing.md). Index review: no new indexes – composite audit indexes were measured on 300k rows and brought no gain; unindexed FKs are "who did it" columns and `subsystem_id`, never filtered by.
- 2026-12-10 – **Phase 8 (polish) started at the owner's request, before the first subsystem.** Accessibility and tablet checks are Playwright specs that run with `make test-ui`: `accessibility.spec.ts` scans every page with axe-core (`@axe-core/playwright`, WCAG 2.0/2.1 A + AA tags) signed out and signed in as a Super Admin, in `en`/`pl` and light/dark; `responsive.spec.ts` opens every page at 768×1024 and fails on horizontal page scrolling (screenshots attached to the report). Findings fixed: the account menu's accessible name did not contain its visible text (WCAG 2.5.3; now screen-reader text + name instead of `aria-label`), white text on the dark-theme danger button was below 4.5:1 (new `--destructive-solid` token, the same red in both themes), and action-column header cells were `sr-only` on the `<th>` itself, which took them out of the row (now the text inside is hidden). The scans cover each page's resting state only; open dialogs and menus, keyboard order and screen-reader wording still need a manual review. MFA/SSO hook item: kept as deferred (Phase 2 decision), recorded at its checkbox.
- 2026-12-11 – **Branding (Q8) done; Phase 8 complete.** Portal name **VaultDesk** (`common.appName`, `mail.common.portalName` in both locales; `.env.example` `SMTP_FROM` uses the sender name, the real sender stays in each server's `.env`). The owner's 62×71 px PNG logo was traced into an SVG (two strokes on a 64×64 grid): `apps/web/src/app/icon.svg` is the favicon (Next.js file convention, no `public/` asset) and `components/brand-mark.tsx` the same drawing inline in the public and portal headers (decorative, `aria-hidden`; the name is always next to it). The palette is Tailwind's slate/amber/emerald/red scale, mapped onto the design tokens in `globals.css`: light = slate-50 page, white cards (new `--card` token for cards, dialogs, menus and inputs), navy primary; dark = navy page, slate-800 cards, amber primary with navy text (5.6:1). New tokens `--brand` (logo, focus ring, active-navigation underline; never text), `--success`/`--success-text`, `--warning`/`--warning-text`: the brand amber and emerald are below 4.5:1 as small text on white, so text uses one shade darker (light) or lighter (dark). The portal top bar carries the `dark` class, so it is navy in both themes (the custom `dark` variant and the tokens apply to that region only). E-mails: text header with the name over an amber rule (no image: clients block images and do not render SVG) and a navy button.
