# Operations

How the portal runs in production: VPS setup from scratch, deployment, rollback,
migrations, backups, scheduled jobs, secret rotation, the first Super Admin,
database access, troubleshooting and a LAN server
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

   | Variable                                                 | Production value                                                                                          |
   | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
   | `POSTGRES_PASSWORD`, password in `DATABASE_URL`          | the same long random value: `openssl rand -hex 32`                                                        |
   | `JWT_ACCESS_SECRET`                                      | `openssl rand -base64 48` (the API refuses `change-me...` in production)                                  |
   | `APP_URL`                                                | `https://portal.example.com`: the same host as `SITE_ADDRESS` (e-mail links, smoke test)                  |
   | `SITE_ADDRESS`                                           | `portal.example.com` (enables Let's Encrypt). **Never leave the `.env.example` value `:80`** (section 12) |
   | `ACME_EMAIL`                                             | a monitored address for certificate expiry notices                                                        |
   | `CADDY_HTTP_PORT`, `CADDY_HTTPS_PORT`                    | remove (defaults 80/443)                                                                                  |
   | `SMTP_*`                                                 | your mail provider; `SMTP_FROM` with a domain that has SPF/DKIM for that provider                         |
   | `SEED_SUPERADMIN_EMAIL`, `_PASSWORD` (16+ chars), `_EID` | the first Super Admin (section 9)                                                                         |
   | `ENABLE_DEMO_SUBSYSTEM`                                  | `false`                                                                                                   |
   | `IMAGE_REGISTRY`                                         | `ghcr.io/<GitHub owner in lower case>`; remove `IMAGE_TAG` (deploy.sh manages it)                         |
   | `BACKUP_*`                                               | section 6                                                                                                 |
   | `DEFAULT_LOCALE`, `ENABLED_LOCALES`, `DEFAULT_TIMEZONE`  | e.g. `en`, `en,pl`, `Europe/Warsaw`                                                                       |
   | `MAILPIT_UI_PORT`, `POSTGRES_HOST_PORT`                  | remove (dev only)                                                                                         |

6. **Scheduled jobs:** section 7.

## 2. GitHub setup (once)

The repository's `.github/workflows/deploy.yml` builds, publishes and deploys.

1. **Deploy key.** Create a key pair for the workflow on your machine, in `~/.ssh` (never
   inside the repository), **without a passphrase** (the workflow cannot type one):

   ```sh
   ssh-keygen -t ed25519 -C deploy@hss-portal -f hss_deploy_key
   ```

   Press Enter twice at the passphrase prompts. (`-N ''` does the same on Linux/macOS, but
   Windows PowerShell drops the empty argument.) Add `hss_deploy_key.pub` to the VPS
   (section 1.3) and test it alone:
   `ssh -o IdentitiesOnly=yes -i ~/.ssh/hss_deploy_key deploy@<host> "docker ps"`. Keep
   the private key in your password manager; GitHub never shows a secret again.

2. **Known hosts.** The workflow connects only to a server whose key it knows in advance.
   Use the VPS's **IP address** both here and as `VPS_HOST` (the two must be identical).
   Run the scan on the VPS itself and save the result locally: OpenSSH on Windows fails
   with `choose_kex: unsupported KEX method sntrup761x25519-sha512@openssh.com` against
   Ubuntu 24.04, and a server reading its own keys cannot be intercepted.

   ```sh
   ssh <admin>@<ip> "ssh-keyscan <ip> 2>/dev/null" > vps_known_hosts.txt   # PowerShell: | Set-Content -Encoding ascii vps_known_hosts.txt
   ssh-keygen -lf vps_known_hosts.txt
   ```

   The `(ED25519)` fingerprint must equal `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`
   run on the VPS.

3. **Secrets and variables.** Where they go depends on the plan:
   - **GitHub Free with a private repository** has no environments: Settings -> Secrets
     and variables -> Actions -> **Repository** secrets and variables. The workflow reads
     them the same way.
   - Public repository or a paid plan: Settings -> Environments -> **production**, then
     the same names there. Required reviewers (approve each deployment) need a public
     repository or GitHub Enterprise.

   | Kind     | Name              | Value                                               |
   | -------- | ----------------- | --------------------------------------------------- |
   | secret   | `VPS_HOST`        | the VPS's IP address                                |
   | secret   | `VPS_USER`        | `deploy`                                            |
   | secret   | `VPS_SSH_KEY`     | whole content of `hss_deploy_key` (BEGIN/END lines) |
   | secret   | `VPS_KNOWN_HOSTS` | whole content of `vps_known_hosts.txt`              |
   | variable | `VPS_PATH`        | `/opt/hss-portal`                                   |
   | variable | `VPS_PORT`        | only if SSH is not on 22                            |

4. After the first publish, the packages `hss-portal-api` and `hss-portal-web` appear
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

**Database password.** `POSTGRES_PASSWORD` only initializes an empty data volume: editing
`.env` alone changes nothing in a running database. Change it in PostgreSQL first, then
write the same value into both `.env` lines, then restart (as `deploy`, in the deployment
directory; the user name is `POSTGRES_USER`, `portal` by default):

```sh
scripts/backup.sh
pw=$(openssl rand -hex 32)   # hex only: @ / : # would break DATABASE_URL
scripts/compose.sh exec -T postgres sh -c 'psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB"' <<SQL
ALTER USER portal PASSWORD '$pw';
SQL
sed -i "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$pw/; s#^DATABASE_URL=.*#DATABASE_URL=postgresql://portal:$pw@postgres:5432/portal?schema=public#" .env
unset pw
grep -E '^(POSTGRES_PASSWORD|DATABASE_URL)=' .env   # the same value twice
scripts/compose.sh up -d --wait && scripts/smoke.sh
```

`psql` inside the container needs no password (local connections are trusted). If the
API then reports `password authentication failed`, the two values differ: run the
`ALTER USER` again with `pw=$(sed -n 's/^POSTGRES_PASSWORD=//p' .env)`. Update the copy
of `.env` in your password manager.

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

## 11. Database access

The database is never published to the internet; reach it through SSH.

**psql on the VPS** (as `deploy`, in the deployment directory):

```sh
scripts/compose.sh exec postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

`\dt` lists the tables, `\d users` shows a table, `\q` quits.

**A GUI on your machine (DBeaver, pgAdmin) through an SSH tunnel:**

1. On the VPS, the container's address on the internal network (it can change when the
   container is recreated; repeat this step if the tunnel stops working):

   ```sh
   sudo docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}' hss-portal-postgres-1
   ```

2. On your machine, keep this running while you work (Ctrl+C closes it):

   ```sh
   ssh -N -L 25432:<container ip>:5432 <admin>@<vps ip>
   ```

   Don't use 15432: the local dev stack publishes its database there, and mixing up the
   two databases is easy. On Windows, `bind [127.0.0.1]:<port>: Permission denied` means
   the port is in a range Windows reserves (Hyper-V, WSL, Docker Desktop); list them
   with `netsh interface ipv4 show excludedportrange protocol=tcp` and pick another.

3. Connect to `localhost:25432`, **database `portal`** (a client's default `postgres`
   database exists too and is empty), user `portal`, password `POSTGRES_PASSWORD` from
   `.env`. Name the connection so it is clearly production.

Treat it as read-only. Direct `INSERT`/`UPDATE`/`DELETE` bypasses the portal's integrity
rules and the audit log; use the admin panel, and take `scripts/backup.sh` before any
unavoidable manual change.

**Data and releases.** The data lives in a named Docker volume. Deployments, rollbacks,
`scripts/compose.sh down`, restarts and reboots never touch it; a release changes the
database only through its new migrations (section 5). These commands **do** delete data:

| Command                                                | Effect                                  |
| ------------------------------------------------------ | --------------------------------------- |
| `scripts/compose.sh down -v`, `docker compose down -v` | removes the volumes: the whole database |
| `docker volume rm ...`, `docker volume prune`          | removes volumes                         |
| `docker system prune --volumes`                        | removes unused volumes                  |
| `scripts/restore.sh <dump>`                            | replaces all data (asks first)          |

## 12. Troubleshooting

**Check from outside first.** The deploy's smoke test runs on the VPS itself, so it
passes even when the internet cannot reach the portal. From your machine:
`Test-NetConnection <vps ip> -Port 443` (PowerShell) or `curl -sSI https://<host>`.

| Symptom                                                                                              | Cause and fix                                                                                                                                                                                                                                                                                                 |
| ---------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Page loads without styles; console: `ERR_CONNECTION_REFUSED` for `.css`/`.js`, COOP header "ignored" | `SITE_ADDRESS` is still `:80` (the `.env.example` value): Caddy serves plain HTTP, and the production CSP (`upgrade-insecure-requests`) sends every asset to port 443, where nothing answers. Set `SITE_ADDRESS=<host>`, `APP_URL=https://<host>`, `ACME_EMAIL`, then `scripts/compose.sh up -d --wait`.      |
| `curl: (35) ... tlsv1 alert internal error`                                                          | Caddy has no certificate for the requested name: `APP_URL` and `SITE_ADDRESS` differ, Caddy still runs the old value (`scripts/compose.sh exec caddy printenv SITE_ADDRESS`; `up -d --force-recreate caddy`), or issuance failed. See `scripts/compose.sh logs caddy \| grep -Ei 'obtain\|challenge\|error'`. |
| Caddy log: `NXDOMAIN`, `no valid A records`                                                          | The DNS record is missing or not yet visible. Exactly one `A` record with the VPS's IP; an `AAAA` record only with the VPS's own IPv6 (Let's Encrypt tries IPv6 first).                                                                                                                                       |
| Caddy log: `Timeout during connect`; ping works but ports 80/443 time out from outside               | A firewall in the provider's panel. Allow TCP 22, TCP 80, TCP 443 and UDP 443 there.                                                                                                                                                                                                                          |
| `ss -tlnp` shows no `:80` (or another port such as `:8080`)                                          | `CADDY_HTTP_PORT`/`CADDY_HTTPS_PORT` left in `.env`: remove them, `scripts/compose.sh up -d --wait caddy`.                                                                                                                                                                                                    |
| Caddy log: `rateLimited`, `too many failed authorizations`                                           | Let's Encrypt blocks a name after repeated failures for about an hour; fix the cause and wait, Caddy retries by itself.                                                                                                                                                                                       |
| API log: `password authentication failed`                                                            | `POSTGRES_PASSWORD` and the password in `DATABASE_URL` differ from the database's (section 8).                                                                                                                                                                                                                |
| Workflow: `Permission denied (publickey)` / `Host key verification failed`                           | `VPS_SSH_KEY` or its `.pub` line in `/home/deploy/.ssh/authorized_keys`; or `VPS_KNOWN_HOSTS` was scanned for another name than `VPS_HOST` (section 2).                                                                                                                                                       |

## 13. LAN server (no public address)

The portal can also run on a server inside the company network, opened by its LAN IP
(`https://192.168.1.50` in the examples) or an internal host name. Differences from an
internet VPS (the complete step-by-step guide is [local-vps-setup.md](local-vps-setup.md)):

- **HTTPS is still required.** Production cookies are `Secure` and the page CSP upgrades
  every asset to HTTPS, so plain `http://<ip>` cannot sign in and shows an unstyled page.
  Let's Encrypt cannot certify a LAN address; Caddy issues the certificate from its own
  internal certificate authority instead (automatic for IP addresses and `localhost`),
  and the client PCs trust that authority's root certificate.
- **No GitHub deployment.** GitHub's runners cannot reach a machine inside the LAN:
  deploy by hand from a PC in the same network. The server still pulls the images from
  GHCR, so it needs outbound internet access and the registry login.

The internal CA was verified with `SITE_ADDRESS=localhost` (Phase 7 stand-in); a LAN IP
uses the same mechanism.

**Setup:**

1. Server: [vps-setup.md](vps-setup.md) without section 1 (DNS). Give the server a fixed
   address (a DHCP reservation in the router): the certificate and every e-mail link
   contain it. Optionally allow web traffic from the LAN only:
   `sudo ufw allow from 192.168.1.0/24 to any port 80,443 proto tcp` (instead of the
   80/443 rules for anywhere).
2. Registry login and `.env` as in section 1, steps 4–5, with:

   ```
   SITE_ADDRESS=192.168.1.50
   APP_URL=https://192.168.1.50
   ```

   (`ACME_EMAIL` is unused.) With an internal DNS (Active Directory, the router), prefer a
   name such as `portal.company.lan` in both: users get a readable address, and the
   server can change its IP without new certificates.

3. Deploy from a PC in the LAN, in the repository checkout. On Windows use **Git Bash**:
   Windows PowerShell 5.1 corrupts binary data piped between native programs.

   ```sh
   tar czf - docker-compose.yml docker-compose.prod.yml docker/caddy/Caddyfile scripts \
     | ssh deploy@192.168.1.50 'tar xzf - -C /opt/hss-portal && chmod +x /opt/hss-portal/scripts/*.sh'
   ssh deploy@192.168.1.50 'cd /opt/hss-portal && SMOKE_CURL_OPTS=-k scripts/deploy.sh v1.2.0'
   ```

   The tag must already be published to GHCR (a tag push runs the publish job; its deploy
   job targets the internet VPS, if one is configured). `SMOKE_CURL_OPTS=-k` lets the
   smoke test accept the internal certificate; use it for `scripts/smoke.sh` and
   `scripts/rollback.sh` too.

4. Export the root certificate (as `deploy`, in `/opt/hss-portal`):

   ```sh
   scripts/compose.sh exec -T caddy cat /data/caddy/pki/authorities/local/root.crt > caddy-root.crt
   ```

   Copy it to each client (`scp deploy@192.168.1.50:/opt/hss-portal/caddy-root.crt .`)
   and install it on Windows in PowerShell **as Administrator**:

   ```powershell
   Import-Certificate -FilePath .\caddy-root.crt -CertStoreLocation Cert:\LocalMachine\Root
   ```

   Then restart the browser. Firefox keeps its own list: set
   `security.enterprise_roots.enabled` to `true` in `about:config`. For many PCs,
   distribute the certificate with a Group Policy.

**Keep Caddy's data volume.** It holds the internal CA. The root certificate is valid for
years and Caddy renews the server certificate by itself, but if the volume is deleted
Caddy creates a new root and every client must install it again. Back up
`caddy-root.crt`; it is public (it contains no private key) and can be handed out freely.
