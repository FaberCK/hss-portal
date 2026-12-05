#!/bin/sh
# Restores a backup made by backup.sh into the running stack (docs/operations.md):
# stops api/web, replaces all data in one transaction, clears Redis (cached scopes,
# grants and rate limits belong to the replaced data), starts again. Pending migrations
# of a dump older than the deployed release run on start (the migrate job).
#   scripts/restore.sh backups/portal-20261205T023000Z.dump [--yes]
set -eu
. "$(dirname "$0")/lib.sh"

file=${1:?usage: scripts/restore.sh <file.dump> [--yes]}
[ -f "$file" ] || { log "no such file: $file"; exit 1; }
scripts/compose.sh exec -T postgres pg_restore --list <"$file" >/dev/null

if [ "${2:-}" != "--yes" ]; then
  printf 'This REPLACES ALL portal data with %s. Type "restore" to continue: ' "$file"
  read -r answer
  [ "$answer" = restore ] || { log "aborted"; exit 1; }
fi

log "stopping api and web"
scripts/compose.sh stop api web
log "restoring $file"
scripts/compose.sh exec -T postgres sh -c \
  'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists --no-owner --single-transaction' \
  <"$file"
scripts/compose.sh exec -T redis redis-cli FLUSHALL >/dev/null
log "starting"
scripts/compose.sh up -d --wait
log "restored $file"
