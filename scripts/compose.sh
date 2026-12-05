#!/bin/sh
# docker compose for the production stack: base + prod override, .env for configuration
# and .deploy/release.env (written by deploy.sh) for the image tag that is deployed, so
# a manual `up` never switches to another version by accident.
#   scripts/compose.sh ps | logs -f api | exec api sh | ...
set -eu
. "$(dirname "$0")/lib.sh"

if [ -f .deploy/release.env ]; then
  exec docker compose -f docker-compose.yml -f docker-compose.prod.yml \
    --env-file .env --env-file .deploy/release.env "$@"
fi
exec docker compose -f docker-compose.yml -f docker-compose.prod.yml "$@"
