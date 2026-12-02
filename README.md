# Portal

Company portal built in stages. Module 0 provides login, access management and the
organizational structure (Organization → Division → Facility → Department, plus HUBs); business
subsystems plug in later. The full plan is in [plan.md](plan.md); conventions for contributors
(human or AI) are in [CLAUDE.md](CLAUDE.md).

**Stack:** TypeScript monorepo (pnpm) · NestJS + Fastify · Prisma + PostgreSQL 17 · Redis 7 ·
Next.js (App Router) + Tailwind + shadcn/ui + next-intl · Caddy · Docker Compose · GitHub Actions.
Multilanguage from day one (`en`, `pl`).

## Quick start

Prerequisites: Docker (Docker Desktop on Windows/macOS) and `make`.

```sh
make up
```

This creates `.env` from `.env.example` (development defaults), builds the dev image, installs
dependencies into Docker volumes, and starts PostgreSQL, Redis, the API, the web app, Mailpit
and Caddy. It returns once every service is healthy (the first run takes a few minutes).

| URL                              | What                                   |
| -------------------------------- | -------------------------------------- |
| http://localhost:8080            | Portal (through Caddy)                 |
| http://localhost:8080/api/health | API liveness probe → `{"status":"ok"}` |
| http://localhost:8080/api/docs   | API explorer (Swagger, dev only)       |
| http://localhost:8025            | Mailpit (captured e-mails)             |

Verify:

```sh
curl http://localhost:8080/api/health                          # {"status":"ok"}
curl -H "Accept-Language: pl" http://localhost:8080/ | grep h1  # Witamy w portalu
make check                                                     # lint, types, i18n, tests
```

Database: `make migrate` applies migrations, `make seed` loads a demo structure (organization
`ACME` with two divisions, four facilities, departments and two HUBs), `make db-reset` starts
over. The seed also creates the first Super Admin from `SEED_SUPERADMIN_EMAIL` /
`SEED_SUPERADMIN_PASSWORD` (see `.env`); the first sign-in must change that password. Sign in
with `POST /api/v1/auth/login` (Swagger at http://localhost:8080/api/docs; mutating requests
need the header `X-Requested-With: XMLHttpRequest`). Invitations and reset links arrive in
Mailpit at http://localhost:8025.

Code changes reload automatically. Stop with `make down` (`make clean` also deletes volumes).
Run `make help` for all commands.

### Windows without make

Install it (`winget install ezwinports.make`), or run the underlying commands directly, e.g.:

```powershell
Copy-Item .env.example .env   # first time only
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build --wait
docker compose -f docker-compose.yml -f docker-compose.dev.yml run --rm --no-deps tools pnpm check
```

## Repository

| Path                  | Contents                                                       |
| --------------------- | -------------------------------------------------------------- |
| `apps/api`            | NestJS REST API (`/api/v1/...`, health at `/api/health`)       |
| `apps/web`            | Next.js frontend, message catalogs in `apps/web/messages`      |
| `packages/shared`     | Code shared by API and web (locales, error codes, Zod schemas) |
| `packages/config`     | tsconfig bases and the ESLint config                           |
| `packages/i18n-tools` | `pnpm i18n:check` translation quality gate                     |
| `docker/`             | Dockerfiles and the Caddyfile                                  |
| `docs/`               | [i18n guide](docs/i18n.md), [ideas backlog](docs/ideas.md)     |

## Production

Production images are multi-stage, non-root builds (`docker/api.Dockerfile`,
`docker/web.Dockerfile`); `docker-compose.prod.yml` runs them behind Caddy with automatic HTTPS
(`SITE_ADDRESS=<domain>`). Try them locally with `make prod-build && make prod-up`. VPS deployment
and operations are documented in Phase 7 (`docs/operations.md`).
