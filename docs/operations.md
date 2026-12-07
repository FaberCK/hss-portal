# Operations

How the portal runs in production: VPS setup from scratch, deployment, rollback,
migrations, backups, scheduled jobs, secret rotation and the first Super Admin
(plan.md Phase 7). Every command below runs on the VPS in the deployment directory
(`/opt/hss-portal` in the examples) unless marked otherwise.

## Overview

```
GitHub (tag v1.2.0) ── CI ── images ──> GHCR (ghcr.io/<owner>/hss-portal-api|web:v1.2.0)
                                  └─ SSH ─> VPS: scripts/deploy.sh v1.2.0
VPS (Docker only, no source code):
  caddy :80/:443 (Let's Encrypt, security headers) ─┬─ /api/* -> api (NestJS)
                                                    └─ /*     -> web (Next.js)
  api, migrate (one-off) ── postgres, redis (internal network only, named volumes)
```

- One origin: Caddy terminates TLS and routes `/api/*` to the API and everything else to
  the web app. Only Caddy publishes ports.
- The deployment directory holds `docker-compose.yml`, `docker-compose.prod.yml`,
  `docker/caddy/Caddyfile`, `scripts/` (copied by the deploy workflow), `.env` (written by
  you, never in git), `.deploy/` (deployed and previous tag) and `backups/`.
- Always use `scripts/compose.sh` instead of `docker compose`: it selects the production
  files and the deployed image tag (`scripts/compose.sh ps`, `... logs -f api`).

## 1. VPS setup (once)

Tested target: Ubuntu 24.04 LTS, 2 vCPU, 4 GB RAM, 40 GB disk (the stack idles at about
1 GB RAM). Any Linux with Docker Engine 25+ and the Compose plugin v2.20+ works.

**First time on a server?** [vps-setup.md](vps-setup.md) walks through steps 1–3 in
detail for Ubuntu 24.04: SSH keys, an admin user, the firewall, and Docker installed from
Docker's own apt repository. The short version follows.

1. **DNS:** an `A` (and `AAAA`, if IPv6) record for the portal host name, e.g.
   `portal.example.com`, pointing at the VPS. Caddy needs it before the first start to get
   a certificate.
2. **Base system** (as root):

   ```sh
   apt update && apt -y upgrade && apt -y install ca-certificates curl unattended-upgrades
   # Docker Engine + Compose plugin from Docker's apt repository: vps-setup.md section 7
   adduser --disabled-password --gecos '' deploy && usermod -aG docker deploy
   mkdir -p /opt/hss-portal && chown deploy:deploy /opt/hss-portal
   ```

   Membership in `docker` is root-equivalent: the `deploy` account is for deployments
   only, logs in with a key only, and has no sudo.

3. **SSH and firewall:** put the deploy workflow's public key (see section 2) and your own
   into `/home/deploy/.ssh/authorized_keys`; disable password logins
   (`PasswordAuthentication no` in `/etc/ssh/sshd_config`, `systemctl reload ssh`); allow
   only SSH and web traffic:

   ```sh
   ufw allow OpenSSH && ufw allow 80/tcp && ufw allow 443/tcp && ufw allow 443/udp && ufw enable
   ```

   Docker publishes only Caddy's ports; Postgres and Redis are not reachable from outside.

4. **Registry access:** GHCR packages of a private repository need a login. Create a
   GitHub token (classic) with only `read:packages`, then as `deploy`:

   ```sh
   read -rs GHCR_TOKEN      # paste the token, press Enter (nothing is shown)
   printf '%s' "$GHCR_TOKEN" | docker login ghcr.io -u <github user> --password-stdin
   unset GHCR_TOKEN
   ```

   `read` keeps the token out of the shell history (an `echo '<token>'` would be saved
   in `~/.bash_history`).

5. **Configuration:** as `deploy`, create `/opt/hss-portal/.env` from `.env.example` (copy
   it from the repository) and `chmod 600 .env`. Production values:

   | Variable                                                 | Production value                                                                  |
   | -------------------------------------------------------- | --------------------------------------------------------------------------------- |
   | `POSTGRES_PASSWORD`, password in `DATABASE_URL`          | the same long random value: `openssl rand -hex 32`                                |
   | `JWT_ACCESS_SECRET`                                      | `openssl rand -base64 48` (the API refuses `change-me...` in production)          |
   | `APP_URL`                                                | `https://portal.example.com` (used in e-mail links and by `scripts/smoke.sh`)     |
   | `SITE_ADDRESS`                                           | `portal.example.com` (enables Let's Encrypt)                                      |
   | `ACME_EMAIL`                                             | a monitored address for certificate expiry notices                                |
   | `CADDY_HTTP_PORT`, `CADDY_HTTPS_PORT`                    | remove (defaults 80/443)                                                          |
   | `SMTP_*`                                                 | your mail provider; `SMTP_FROM` with a domain that has SPF/DKIM for that provider |
   | `SEED_SUPERADMIN_EMAIL`, `_PASSWORD` (16+ chars), `_EID` | the first Super Admin (section 9)                                                 |
   | `ENABLE_DEMO_SUBSYSTEM`                                  | `false`                                                                           |
   | `IMAGE_REGISTRY`                                         | `ghcr.io/<GitHub owner in lower case>`; remove `IMAGE_TAG` (deploy.sh manages it) |
   | `BACKUP_*`                                               | section 6                                                                         |
   | `DEFAULT_LOCALE`, `ENABLED_LOCALES`, `DEFAULT_TIMEZONE`  | e.g. `en`, `en,pl`, `Europe/Warsaw`                                               |
   | `MAILPIT_UI_PORT`, `POSTGRES_HOST_PORT`                  | remove (dev only)                                                                 |

6. **Scheduled jobs:** section 7.

## 2. GitHub setup (once)

The repository's `.github/workflows/deploy.yml` builds, publishes and deploys.

1. Create a key pair for the workflow (on your machine):
   `ssh-keygen -t ed25519 -N '' -C deploy@hss-portal -f deploy_key`. The public half goes
   to the VPS (section 1.3).
2. Settings -> Environments -> **production**:
   - secrets: `VPS_HOST`, `VPS_USER` (`deploy`), `VPS_SSH_KEY` (content of `deploy_key`),
     `VPS_KNOWN_HOSTS` (output of `ssh-keyscan -H <host>`, checked against the server's
     fingerprint `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` on the VPS);
   - variables: `VPS_PATH` = `/opt/hss-portal`, `VPS_PORT` if SSH is not on 22;
   - optionally "Required reviewers" so every deployment waits for an approval.
3. After the first publish, the packages `hss-portal-api` and `hss-portal-web` appear
   under the owner's Packages; they inherit the repository's visibility.

## 3. Deploying

**Normal path:** tag a commit on `main` and push the tag.

```sh
git tag v1.2.0 && git push origin v1.2.0
```

The workflow runs the full CI suite, pushes `ghcr.io/<owner>/hss-portal-{api,web}:v1.2.0`
(and `:latest`, which is never deployed), copies the deployment bundle to the VPS and runs
`scripts/deploy.sh v1.2.0` there. "Run workflow" on the Actions tab deploys a branch as
`sha-<commit>` instead.

**What `scripts/deploy.sh <tag>` does:**

1. pulls the api/web images of the tag – a missing image or registry outage stops here
   with nothing changed;
2. records the running tag in `.deploy/previous-tag` and the new one in
   `.deploy/release.env`;
3. `up -d --wait`: the `migrate` one-off applies pending migrations and runs the Super
   Admin seed, then the API and web start; it returns when everything is healthy;
4. runs `scripts/smoke.sh` through the public URL: `/api/health/ready` (database and
   Redis), `/login`, and the security headers (CSP with nonce, `X-Frame-Options`, ...).

A failure in step 3 or 4 exits non-zero (the workflow run turns red) and leaves the new
release running so you can look at it (`scripts/compose.sh logs migrate api web`); decide
between a fix and section 4.

**First deployment / manual deployment** (without GitHub, from a checkout on your
machine):

```sh
tar czf - docker-compose.yml docker-compose.prod.yml docker/caddy/Caddyfile scripts \
  | ssh deploy@portal.example.com 'tar xzf - -C /opt/hss-portal'
ssh deploy@portal.example.com 'cd /opt/hss-portal && scripts/deploy.sh v1.2.0'
```

**Checks after the first deployment:** sign in as the first Super Admin (section 9); open
https://www.ssllabs.com/ssltest/ and https://securityheaders.com for the host (expect A or
better); `scripts/compose.sh ps` shows every service healthy.

## 4. Rollback

```sh
scripts/rollback.sh          # redeploys .deploy/previous-tag
scripts/deploy.sh v1.1.0     # or any earlier tag
```

Rollback switches images only and never touches data. That is safe because of the
migration rules in section 5: an older release runs on a newer schema, and its `migrate`
job ignores migrations it does not know ("No pending migrations to apply"). Verified on a
stand-in VPS: deploy `t2` -> record a migration `t1` does not know -> `rollback.sh` ->
`t1` healthy, smoke tests green.

If a release corrupted data, restore the last good backup (section 6) and deploy the
release that matches it.

## 5. Migrations

- Created in development with `make migrate-dev NAME=...` (Prisma), committed with the
  code, applied in production only by the `migrate` one-off of the deployed image
  (`prisma migrate deploy`) before the new API starts. Never edit an applied migration.
- **Forward-only, expand/contract:** a release must not break the previous release's code
  on the new schema. Add columns nullable or with defaults; to rename or drop, release
  the code that stops using the old shape first and remove it in a later release.
  Data-moving migrations get a migration test (`apps/api/test/migration-6a.e2e-spec.ts`).
- **A failed migration** stops the deploy before the new API starts (the API waits for the
  `migrate` job; see what runs with `scripts/compose.sh ps`). Read
  `scripts/compose.sh logs migrate`, then either fix forward with a new release, or mark
  the failed migration as rolled back after undoing its partial effects by hand:

  ```sh
  scripts/compose.sh run --rm migrate node node_modules/prisma/build/index.js \
    migrate resolve --rolled-back <migration_name>
  ```

  Take a backup (`scripts/backup.sh`) before any manual database change.

## 6. Backups and restore

`scripts/backup.sh` (nightly by cron, section 7):

1. `pg_dump -Fc` inside the postgres container -> `backups/portal-<UTC time>.dump` (mode
   600), checked with `pg_restore --list` before it counts;
2. deletes local dumps older than `BACKUP_RETENTION_DAYS` (default 14);
3. uploads the dump to S3-compatible storage when `BACKUP_S3_BUCKET` is set (the
   `amazon/aws-cli` image; credentials go in through the environment, never the command
   line).

**Off-site storage:** any S3-compatible provider (AWS S3, Backblaze B2, Wasabi,
Cloudflare R2, Hetzner, ...). Create a **private** bucket with encryption at rest and a
lifecycle rule that deletes objects after e.g. 90 days, and an access key limited to
that bucket. Set `BACKUP_S3_BUCKET`, `BACKUP_S3_PREFIX`, `BACKUP_S3_ENDPOINT` (empty for
AWS), `BACKUP_S3_REGION`, `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY`. Dumps
contain personal data: treat the bucket and its keys like the database itself.

What is backed up: the database (all portal data, audit log, sessions). Not backed up,
and not needed: Redis (cache and rate limits, rebuilt on demand), Caddy's certificates
(re-issued automatically), the images (in GHCR). Keep a copy of `.env` in your password
manager: without `JWT_ACCESS_SECRET` everyone signs in again; without the rest the
stack cannot start.

**Restore** (replaces all data; asks for confirmation):

```sh
scripts/restore.sh backups/portal-20261205T023000Z.dump
```

It checks the file, stops api and web, restores in one transaction (`pg_restore --clean
--single-transaction`), clears Redis (cached scopes and grants belong to the old data),
and starts the stack; the `migrate` job brings an older dump up to the deployed schema.
To restore from the bucket, download the file first:

```sh
set -a; . ./.env; set +a   # or export the BACKUP_S3_* values by hand
docker run --rm -e AWS_ACCESS_KEY_ID="$BACKUP_S3_ACCESS_KEY_ID" \
  -e AWS_SECRET_ACCESS_KEY="$BACKUP_S3_SECRET_ACCESS_KEY" -e AWS_DEFAULT_REGION="$BACKUP_S3_REGION" \
  amazon/aws-cli:2.17.0 s3 cp "s3://$BACKUP_S3_BUCKET/${BACKUP_S3_PREFIX}portal-<time>.dump" - \
  ${BACKUP_S3_ENDPOINT:+--endpoint-url "$BACKUP_S3_ENDPOINT"} >backups/restore.dump
```

**Restore drill (quarterly):** restore the latest off-site dump on a scratch machine or a
second compose project (`COMPOSE_PROJECT_NAME=portal-drill`, other `CADDY_*_PORT`s) and
sign in. A backup that was never restored is not a backup.

## 7. Scheduled jobs

`/etc/cron.d/hss-portal` (as root; times in the server's time zone):

```cron
SHELL=/bin/sh
PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
# Nightly database backup (section 6).
30 2 * * * deploy cd /opt/hss-portal && scripts/backup.sh >>backups/backup.log 2>&1
# Retention: sessions and e-mail links that ended more than 30 days ago (plan.md 15 Q9).
15 3 * * * deploy cd /opt/hss-portal && scripts/compose.sh exec -T api node dist/cli/purge-expired.js >/dev/null
```

- The purge writes one `system.tokens_purged` audit entry per run (counts and cutoff),
  visible to Super Admins in the audit log. Sessions are removed per sign-in (family)
  only when the whole family ended, so refresh-token reuse detection keeps working. The
  audit log itself is kept indefinitely (retention decision, plan.md section 15 Q9).
- Container logs rotate automatically (10 MB x 5 per container, `docker-compose.prod.yml`).
- Check `backups/backup.log` and the bucket after the first nights.

## 8. Secret rotation

| Secret                          | How to rotate                                                                                                                                         | Effect on users                                                   |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| `JWT_ACCESS_SECRET`             | new value in `.env`, `scripts/compose.sh up -d --wait api`                                                                                            | none: old access tokens fail, the browser refreshes them silently |
| Database password               | `ALTER USER` (below), the same value in `POSTGRES_PASSWORD` and `DATABASE_URL`, `scripts/compose.sh up -d --wait`                                     | API restarts (seconds)                                            |
| `SMTP_PASS`, `BACKUP_S3_*` keys | create the new key at the provider, update `.env`, `scripts/compose.sh up -d --wait api` (the next backup reads the S3 keys), then revoke the old key | none                                                              |
| GHCR read token                 | new token, `docker login ghcr.io` again on the VPS, revoke the old token                                                                              | none                                                              |
| Deploy SSH key                  | new key pair; add the new public key to `authorized_keys`, update `VPS_SSH_KEY`, run a deployment, remove the old public key                          | none                                                              |

`POSTGRES_PASSWORD` only initializes an empty data volume; on a running database the
password changes with SQL (the user name is `POSTGRES_USER`):

```sh
scripts/compose.sh exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
ALTER USER portal PASSWORD 'new-password';
SQL
```

**Sign out everyone** (suspected compromise): revoke every session, then rotate
`JWT_ACCESS_SECRET` so access tokens already issued stop working at once.

```sh
scripts/compose.sh exec -T postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<'SQL'
UPDATE sessions SET revoked_at = now(), revoke_reason = 'USER_REVOKED' WHERE revoked_at IS NULL;
SQL
```

## 9. The first Super Admin

The `migrate` job of every deployment runs an idempotent seed: when no account with
`SEED_SUPERADMIN_EMAIL` exists, it creates a Super Admin with that e-mail,
`SEED_SUPERADMIN_EID` as login name (default `SUPERADMIN`) and `SEED_SUPERADMIN_PASSWORD`
as a one-time password that must be changed at the first sign-in. Existing accounts are
never modified (`Super Admin seed: exists` in `scripts/compose.sh logs migrate`).

1. Before the first deployment, set the three variables (password: 16+ characters).
2. Deploy, open `APP_URL`, sign in with the EID (or e-mail) and the seed password, and set
   a new password.
3. Remove `SEED_SUPERADMIN_PASSWORD` from `.env` (the seed then reports `skipped`).
4. Create the organization structure and invite further Super Admins/Admins in the admin
   panel; accounts are created by invitation only.

A lost Super Admin password: another Super Admin sends a reset link from the user's page
in the admin panel, or the owner uses "Forgot password" on the login page (the account's
e-mail must work).

## 10. Maintenance

- **OS updates:** `unattended-upgrades` installs security updates; reboot when
  `/var/run/reboot-required` exists (containers restart automatically,
  `restart: unless-stopped`).
- **Postgres, Redis and Caddy images** are not updated by deployments (so a rollback never
  changes them). Minor updates, monthly:
  `scripts/compose.sh pull postgres redis caddy && scripts/compose.sh up -d --wait`.
  A Postgres **major** upgrade (17 -> 18) needs a dump and restore into a new volume:
  backup, change the image tag in `docker-compose.yml`, release, then `scripts/restore.sh`.
- **Disk:** `docker system df`; `docker image prune -a --filter until=720h` removes images
  older than 30 days (keep the ones of the last releases for rollbacks).
- **Logs:** `scripts/compose.sh logs --since 1h api` (JSON, one request per line; no
  passwords, tokens or cookies are logged).
- **Load test:** `docs/load-testing.md` (login throughput and the rate limiter).
