# Load testing and database index review

Phase 7 baseline (plan.md): a k6 test of the sign-in path and a review of the database
indexes. Repeat both before a large rollout or after changes to authentication or the
audit log.

## Login load test (k6)

`load/login.js`: each iteration signs in (`POST /auth/login`), loads `/me` and signs
out, at an arrival rate that ramps to `PEAK_RATE` sign-ins per second (default 20) and
holds it for a minute. Thresholds: under 1% errors, login p95 < 1.5 s, `/me` p95 < 300 ms.

**Run it against a production-like stack, never against production with real accounts.**

1. Start the stack: a staging VPS or the local production stack (`make prod-build`,
   `make prod-up` with `SITE_ADDRESS=localhost`).
2. Create a dedicated test account (an invited user who set a password) and sign in once
   so it has no pending password change.
3. Every request comes from one IP, so raise the per-IP login limit for the run:
   `RATE_LIMIT_LOGIN_PER_IP=1000000` in `.env`, then `scripts/compose.sh up -d --wait api`
   (or `make prod-up`). **Remove it afterwards** – it is a brute-force protection.
4. Run k6 in Caddy's network namespace (TLS and host name match the site):

   ```sh
   docker run --rm -i --network container:<project>-caddy-1 \
     -e BASE_URL=https://localhost -e INSECURE=1 -e LOGIN=<eid> -e PASSWORD=<password> \
     -e PEAK_RATE=20 grafana/k6:0.57.0 run - <load/login.js
   ```

   Against a staging host: `BASE_URL=https://staging.example.com` without `INSECURE`
   (and without `--network`).

### Baseline (2026-12-05)

Local production stack (Docker Desktop, 4 CPUs, 16 GB; images of this release, TLS via
Caddy, Postgres 17, Redis 7):

| Peak rate     | Result    | Login p95 | `/me` p95 | Errors | Notes                                  |
| ------------- | --------- | --------- | --------- | ------ | -------------------------------------- |
| 20 sign-ins/s | passed    | 75 ms     | 15 ms     | 0%     | 1,765 sign-ins in 2 min 10 s           |
| 80 sign-ins/s | saturated | 2.75 s    | 2.0 s     | 0%     | capacity ~33 sign-ins/s; API ~1.7 CPUs |

- The limit is the API's CPU: every sign-in verifies an Argon2id hash (deliberately
  expensive). Postgres stayed at about 30% of one CPU. Past the limit requests queue;
  nothing fails.
- 33 sign-ins per second is far above the expected peak of a company portal (a
  morning sign-in wave of 1,000 people within 10 minutes is under 2 per second).
- Idle footprint: API ~120 MB, web ~60 MB, Postgres ~30 MB, Caddy ~30 MB, Redis ~10 MB.
- More capacity, if ever needed: more vCPUs, or a second API container behind Caddy
  (the API is stateless; sessions live in Postgres, rate limits and caches in Redis).

## Index review

Method: `pg_stat` listing of foreign keys without a supporting index, and `EXPLAIN
ANALYZE` of the hot queries on the production schema, with 300,000 synthetic audit
entries over 3,000 users (in a rolled-back transaction).

| Query                                       | Plan                                              | Time         |
| ------------------------------------------- | ------------------------------------------------- | ------------ |
| Session by id (every authenticated request) | `sessions_pkey`                                   | 0.07 ms      |
| Session by refresh-token hash (refresh)     | `sessions_refresh_token_hash_key`                 | 0.06 ms      |
| Login by e-mail / EID                       | unique indexes `users_email_key`, `users_eid_key` | 0.05–0.09 ms |
| Audit log, newest first                     | backward scan of `audit_logs_created_at_idx`      | 0.2 ms       |
| Audit history of one entity                 | `audit_logs_entity_type_entity_id_idx` + sort     | 0.2 ms       |
| Audit entries of one actor                  | `audit_logs_actor_user_id_idx` + sort             | 0.3 ms       |

Decision: **no new indexes.** Composite indexes ending in `created_at` for the entity and
actor filters were measured and brought no gain at this scale (the per-entity sort is on
tens to hundreds of rows). Revisit when one entity collects tens of thousands of entries.

Foreign keys without an index, deliberately:

- `email_change_tokens.requested_by`, `invitations.invited_by`,
  `user_subsystem_grants.granted_by_id` – who did it; never filtered by, and users are
  only soft-deleted, so the `ON DELETE SET NULL` never runs.
- `user_subsystem_grants.subsystem_id` – grants are always read by user (indexed);
  subsystems are never deleted (unregistered ones are only flagged).
