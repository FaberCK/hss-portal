# Subsystems (web)

Frontend modules of business subsystems, mounted under `/s/<key>/...` (plan.md section
5.2). The backend side (manifest, permissions, grants, `/me/access`) is described in
`apps/api/src/subsystems/README.md`; add that first.

## How it works

- `index.ts` (`WEB_SUBSYSTEMS`) lists the modules by key. A module appears on the dashboard
  and under `/s/<key>` only when `/me/access` reports the subsystem for the user (a live
  grant, subsystem active). Unknown keys show "module not found", others "no access".
- The route `app/(portal)/s/[subsystem]/[[...path]]` renders the module's `Page` with the
  remaining path segments; the module does its own routing inside if it needs pages.
- Hiding is only convenience: the API authorizes every call of the module
  (`@RequireSubsystemPermission`). Use `useMeAccess()` to hide actions the user cannot
  perform, never to grant anything.

## Adding a subsystem

1. Create `src/subsystems/<key>/` with `manifest.ts` exporting a `WebSubsystem`
   (`key` = the API manifest's key, a `lucide-react` icon, the `Page` component) and the
   page components (client components; call the API with `api` from `@/lib/api/client` and
   TanStack Query; request/response types come from the generated OpenAPI types, run
   `make openapi` after adding API routes).
2. Register it in `index.ts`.
3. Translations: `messages/<locale>/subsystems.<key>.json` for **every** locale, with
   `name`, `description`, `permissions.*` and `roles.*` (the keys of the API manifest) plus
   the module's own texts. Register the namespace in `src/i18n/messages.ts` (`NAMESPACES`
   and `Messages.subsystems.<key>`). Use `useTranslations('subsystems.<key>')`.
4. `make check` (typecheck catches wrong keys, `i18n:check` missing translations).

The `demo` module is the reference implementation.
