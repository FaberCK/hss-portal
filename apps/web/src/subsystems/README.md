# Subsystems (web)

Frontend modules of business subsystems: one directory per subsystem
(`src/subsystems/<key>/` with `manifest.ts`, pages and its own message catalogs),
mounted under `/s/[subsystem]`. The backend side (manifests, grants, `/me/access`) is in
place since Phase 4 (see `apps/api/src/subsystems/README.md`); the frontend mechanism and
the `demo` pages arrive in Phase 5 (plan.md section 5.2).
