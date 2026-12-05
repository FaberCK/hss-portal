#!/bin/sh
# Redeploys the tag that was live before the last deploy (docs/operations.md, Rollback).
# Images only: migrations are forward-only and written so the previous release still
# works on the new schema (expand/contract), so the database is not touched.
set -eu
. "$(dirname "$0")/lib.sh"

[ -f .deploy/previous-tag ] || { log "no previous deployment recorded"; exit 1; }
previous=$(cat .deploy/previous-tag)
log "rolling back to $previous"
exec scripts/deploy.sh "$previous"
