# syntax=docker/dockerfile:1
#
# Development image shared by every Node service in docker-compose.dev.yml
# (install, shared, api, web, tools). Source code is bind-mounted at /app and
# node_modules live in named volumes, so this image contains only the toolchain.

FROM node:24-alpine

# git: needed by husky/lint-staged and commitlint; libc6-compat: native addons (SWC).
RUN apk add --no-cache git libc6-compat \
  && git config --system --add safe.directory /app

# Pin pnpm to the version in package.json#packageManager.
ARG PNPM_VERSION=12.25.1
RUN npm install -g --allow-scripts=pnpm pnpm@${PNPM_VERSION} \
  # Keep the pnpm store inside the root node_modules volume so packages are hard-linked
  # instead of copied across filesystems.
  && pnpm config set --global store-dir /app/node_modules/.pnpm-store

ENV CI=true \
  NEXT_TELEMETRY_DISABLED=1

WORKDIR /app
