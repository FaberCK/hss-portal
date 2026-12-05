#!/bin/sh
# Deploys one image tag on the VPS (run by .github/workflows/deploy.yml over SSH, or by
# hand): pull -> switch tag -> migrate (the `migrate` one-off runs before the API) ->
# start -> smoke test. Remembers the previous tag for scripts/rollback.sh.
#   scripts/deploy.sh v1.4.0
set -eu
. "$(dirname "$0")/lib.sh"

tag=${1:?usage: scripts/deploy.sh <image tag>}
mkdir -p .deploy
current=$(sed -n 's/^IMAGE_TAG=//p' .deploy/release.env 2>/dev/null || true)

# Pull first: a missing image or registry outage fails here, with nothing changed.
# Only the portal's own images: Postgres, Redis and Caddy are updated on purpose
# (docs/operations.md), never as a side effect of a deploy or a rollback.
log "pulling $tag"
IMAGE_TAG=$tag scripts/compose.sh pull --quiet migrate api web

if [ -n "$current" ] && [ "$current" != "$tag" ]; then
  printf '%s\n' "$current" >.deploy/previous-tag
fi
printf 'IMAGE_TAG=%s\n' "$tag" >.deploy/release.env
log "deploying $tag (previous: ${current:-none})"

# --wait: returns once the migrate job finished and every service is healthy.
if ! scripts/compose.sh up -d --wait --remove-orphans; then
  log "start failed; see: scripts/compose.sh logs migrate api web"
  log "to go back: scripts/rollback.sh"
  exit 1
fi
if ! scripts/smoke.sh; then
  log "smoke test failed; to go back: scripts/rollback.sh"
  exit 1
fi
# Removes only dangling layers; tagged images stay available for a rollback.
docker image prune -f >/dev/null
log "deployed $tag"
