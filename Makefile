# Developer entry points. Everything runs in containers; the host needs only Docker
# (and make). Run `make help` for the list.

DEV  := docker compose -f docker-compose.yml -f docker-compose.dev.yml
# Separate project name so a local prod smoke test never touches dev volumes.
PROD := docker compose -p hss-portal-prod -f docker-compose.yml -f docker-compose.prod.yml
# One-off container with the repo and node_modules mounted; no dependent services.
RUN  := $(DEV) run --rm --no-deps tools

.DEFAULT_GOAL := help

.PHONY: help
help: ## Show this help
	@grep -E '^[a-zA-Z_-]+:.*?## ' $(MAKEFILE_LIST) | awk 'BEGIN {FS = ":.*?## "}; {printf "  \033[36m%-14s\033[0m %s\n", $$1, $$2}'

.env:
	cp .env.example .env
	@echo "Created .env from .env.example (development defaults)."

# --- Lifecycle -------------------------------------------------------------------

.PHONY: up
up: .env ## Build and start the dev stack (http://localhost:8080)
	$(DEV) up -d --build --wait
	@echo "Portal:  http://localhost:8080   API health: http://localhost:8080/api/health   Mailpit: http://localhost:8025"

.PHONY: down
down: ## Stop the dev stack (data volumes are kept)
	$(DEV) down

.PHONY: clean
clean: ## Stop the dev stack and DELETE its volumes (database, node_modules)
	$(DEV) down -v

.PHONY: logs
logs: ## Follow logs (S=service to filter, e.g. make logs S=api)
	$(DEV) logs -f $(S)

.PHONY: ps
ps: ## Show service status
	$(DEV) ps

.PHONY: install
install: .env ## Install/update dependencies (after editing a package.json)
	$(DEV) run --rm install

.PHONY: sh
sh: .env ## Open a shell in the tools container
	$(RUN) sh

# --- Quality ---------------------------------------------------------------------

.PHONY: lint
lint: .env ## ESLint + Prettier check
	$(RUN) sh -c "pnpm lint && pnpm format:check"

.PHONY: format
format: .env ## Format all files with Prettier
	$(RUN) pnpm format

.PHONY: typecheck
typecheck: .env ## TypeScript typecheck of all packages
	$(RUN) pnpm typecheck

.PHONY: test
test: .env ## Unit tests of all packages
	$(RUN) pnpm test

.PHONY: test-e2e
test-e2e: .env ## API e2e tests
	$(RUN) pnpm test:e2e

.PHONY: test-ui
test-ui: .env ## Playwright browser tests against the running dev stack (make up first)
	$(DEV) exec -T redis sh -c "redis-cli --scan --pattern 'rl:*' | xargs -r redis-cli del" > /dev/null
	$(DEV) run --rm --no-deps playwright

.PHONY: openapi
openapi: .env ## Export the API's OpenAPI document to the web app and regenerate client types (stack must be up)
	$(DEV) run --rm --no-deps -e UPDATE_OPENAPI=1 tools pnpm --filter @portal/api exec vitest run --project e2e test/openapi.e2e-spec.ts
	$(RUN) pnpm --filter @portal/web api:generate

.PHONY: i18n-check
i18n-check: .env ## Verify translation catalogs (missing/extra/unused keys, ICU syntax)
	$(RUN) pnpm i18n:check

.PHONY: check
check: .env ## Everything CI runs: lint, format, typecheck, i18n, unit + e2e tests
	$(RUN) sh -c "pnpm check && pnpm test:e2e"

# --- Database ----------------------------------------------------------------------

.PHONY: migrate
migrate: ## Apply pending database migrations (stack must be up)
	$(RUN) pnpm --filter @portal/api db:migrate

.PHONY: migrate-dev
migrate-dev: ## Create a migration from schema changes: make migrate-dev NAME=add_x
	$(RUN) pnpm --filter @portal/api exec prisma migrate dev --name $(NAME)
	$(RUN) pnpm --filter @portal/api exec prisma generate

.PHONY: seed
seed: ## Seed the demo organizational structure (idempotent, dev only)
	$(RUN) pnpm --filter @portal/api db:seed

.PHONY: db-reset
db-reset: ## Drop the dev database, re-apply migrations and seed
	$(RUN) sh -c "pnpm --filter @portal/api db:reset && pnpm --filter @portal/api db:seed"

.PHONY: psql
psql: ## Open psql in the database container
	$(DEV) exec postgres sh -c 'psql -U "$$POSTGRES_USER" -d "$$POSTGRES_DB"'

# --- Production images (local smoke test) ------------------------------------------

.PHONY: prod-build
prod-build: .env ## Build the production api/web images
	$(PROD) build api web

.PHONY: prod-up
prod-up: .env ## Run the production stack locally (needs prod-build)
	$(PROD) up -d --wait

.PHONY: prod-down
prod-down: ## Stop the local production stack
	$(PROD) down
