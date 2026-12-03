# Subsystems (API)

A subsystem is a business module plugged into the portal (plan.md section 5.2): one
folder here = one NestJS module. The core gives it users, the organizational structure,
grants and permission checks; the subsystem brings its own manifest, API and (Phase 5)
frontend.

```
src/subsystems/
  index.ts        subsystemModules(): the modules compiled into this build (+ flags)
  demo/           example subsystem (ENABLE_DEMO_SUBSYSTEM=true), fixture of the grant tests
  _template/      copy this to start a new subsystem (not loaded)
```

## How it works

1. The module registers its `SubsystemManifest` with `SubsystemRegistry` in `onModuleInit`.
   The manifest is validated with `subsystemManifestSchema` (`@portal/shared`); an invalid
   or duplicate manifest stops the start.
2. After startup the registry synchronizes all manifests with the database
   (`subsystems`, `subsystem_permissions`, `subsystem_roles`): permissions and roles follow
   the manifest exactly (removed roles take their grants with them). Subsystems no longer
   in the build are marked `registered = false` (hidden, grants kept).
3. Administrators grant roles to users on a unit (`PUT /users/:id/subsystem-grants`). A
   grant covers the unit and everything below it: organization > division > property >
   department, and HUB > its properties > their departments.
4. Every route of the subsystem carries `@RequireSubsystemPermission(key, permission,
scope?)`. `SubsystemPermissionGuard` answers 404 for an unknown subsystem, 403
   `SUBSYSTEM_DISABLED` when a Super Admin switched it off, and 403
   `SUBSYSTEM_PERMISSION_DENIED` without a live grant. Portal roles do not count: a Super
   Admin also needs a grant.
5. `GET /me/access` lists the active subsystems the user has grants in; the frontend
   builds its navigation from it.

## How to add a subsystem

1. **Pick a key**: lower kebab-case, e.g. `warehouse`. It is the URL segment
   (`/api/v1/s/<key>`, frontend `/s/<key>`) and the i18n prefix (`subsystems.<key>.`).
2. **Copy the template**: `cp -r _template <key>`, rename the files and identifiers
   (`TEMPLATE_MANIFEST` -> `WAREHOUSE_MANIFEST`, ...), replace `template` with the key.
3. **Write the manifest** (`<key>.manifest.ts`):
   - `permissions`: dotted lower-case codes (`stock.read`, `orders.approve`);
   - `defaultRoles`: the roles administrators grant, each a set of permission codes;
   - `supportedScopes`: the levels on which access can be granted;
   - every text is an **i18n key** starting with `subsystems.<key>.`, never a literal.
4. **Shapes**: request/response Zod schemas go to `packages/shared/src/subsystems/<key>.schemas.ts`
   (export them from `packages/shared/src/index.ts`); wrap them with `createZodDto()` in
   `<key>.dto.ts`.
5. **Routes**: controller path `s/<key>`; a class-level `@RequireSubsystemPermission` as
   default, per-handler overrides with `scope: { type, from: 'param:x' | 'body:x' | 'query:x' }`
   for routes about one unit. Every route must have a policy (the route-policy test fails
   otherwise). Data the subsystem stores must be filtered to the units the user has grants
   on (`AccessService.hasPermission`, or the grants in `/me/access`); never trust the client.
6. **Tables** (if any): add models to `prisma/schema.prisma` prefixed with the key
   (`warehouse_items`), `make migrate-dev NAME=<key>_init`, audit every change with
   `AuditService.record` inside the transaction, add the tables to `resetState` in
   `test/support/app.ts`.
7. **Register the module** in `index.ts` (behind a flag in `config/env.ts` if it should be
   optional; document the flag in `.env.example`).
8. **Translations**: the manifest's keys are resolved by the web app from the subsystem's
   own message namespace, `apps/web/messages/<locale>/subsystems-<key>.json` with the
   top-level object `subsystems.<key>` (name, description, `permissions.*`, `roles.*`),
   for **every** supported locale (`en` is the source; `pnpm i18n:check` requires the same
   keys everywhere). Register the namespace in `apps/web/src/i18n/messages.ts`. The web
   side of subsystems (mounting under `/s/[subsystem]`) arrives in Phase 5; until then the
   keys exist only in the manifest. API errors stay codes, never text.
9. **Tests**: e2e tests for "with grant -> 200, without -> 403" and the inheritance your
   routes rely on (see `test/subsystems.e2e-spec.ts`); the manifest unit test
   (`manifests.spec.ts`) should list the new manifest.
