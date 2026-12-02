# syntax=docker/dockerfile:1
#
# Production image of the web app: deps -> build -> runner, using Next.js
# `output: 'standalone'` (plan.md section 12.2).
# Build from the repo root: docker build -f docker/web.Dockerfile .

ARG NODE_IMAGE=node:24-alpine
ARG PNPM_VERSION=12.25.1

FROM ${NODE_IMAGE} AS base
ARG PNPM_VERSION
RUN apk add --no-cache libc6-compat \
  && npm install -g --allow-scripts=pnpm pnpm@${PNPM_VERSION} \
  && pnpm config set --global store-dir /pnpm/store
ENV HUSKY=0 CI=true NEXT_TELEMETRY_DISABLED=1
WORKDIR /repo

# --- deps ---
FROM base AS deps
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store pnpm fetch

# --- build ---
FROM deps AS build
COPY . .
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
  pnpm install --offline --frozen-lockfile --filter "@portal/web..."
RUN pnpm --filter "@portal/web..." run build

# --- runner: standalone server only, non-root ---
FROM ${NODE_IMAGE} AS runner
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
# The standalone output mirrors the monorepo layout, hence apps/web/... below.
COPY --from=build --chown=node:node /repo/apps/web/.next/standalone ./
COPY --from=build --chown=node:node /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=build --chown=node:node /repo/apps/web/public ./apps/web/public
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/web/server.js"]
