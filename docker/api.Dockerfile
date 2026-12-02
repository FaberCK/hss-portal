# syntax=docker/dockerfile:1
#
# Production image of the API: deps -> build -> runner (plan.md section 12.2).
# Build from the repo root: docker build -f docker/api.Dockerfile .

ARG NODE_IMAGE=node:24-alpine
ARG PNPM_VERSION=12.25.1

FROM ${NODE_IMAGE} AS base
ARG PNPM_VERSION
RUN npm install -g --allow-scripts=pnpm pnpm@${PNPM_VERSION} \
  && pnpm config set --global store-dir /pnpm/store
ENV HUSKY=0 CI=true
WORKDIR /repo

# --- deps: download packages based on the lockfile only (cached until it changes) ---
FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm fetch

# --- build: compile shared + api, then produce a pruned production bundle ---
FROM deps AS build
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
  pnpm install --offline --frozen-lockfile --filter "@portal/api..."
RUN pnpm --filter "@portal/api..." run build
# `deploy` copies the api with only its production dependencies (workspace packages
# included as real files) into a self-contained directory. Lifecycle scripts are
# skipped: `postinstall` would re-run `prisma generate` outside the workspace, but the
# client was already generated above and compiled into dist/.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
  pnpm --filter @portal/api deploy --prod --legacy --ignore-scripts /out

# --- runner: minimal, non-root ---
FROM ${NODE_IMAGE} AS runner
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build --chown=node:node /out/package.json ./package.json
COPY --from=build --chown=node:node /out/node_modules ./node_modules
COPY --from=build --chown=node:node /out/dist ./dist
# Schema, migrations and Prisma config for the `migrate` one-off service
# (`prisma migrate deploy`); the app itself only needs the generated client in dist/.
COPY --from=build --chown=node:node /out/prisma ./prisma
COPY --from=build --chown=node:node /out/prisma.config.ts ./prisma.config.ts
USER node
EXPOSE 3001
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.API_PORT||3001)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/main.js"]
