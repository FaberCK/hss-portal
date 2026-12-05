#!/bin/sh
# Nightly database backup (cron, docs/operations.md): pg_dump in the postgres container
# -> backups/portal-<UTC time>.dump (custom format, checked with pg_restore --list),
# local copies older than BACKUP_RETENTION_DAYS (default 14) are deleted, then the file
# is uploaded to S3-compatible storage when BACKUP_S3_BUCKET is set.
set -eu
. "$(dirname "$0")/lib.sh"
umask 077

dir=backups
keep_days=$(env_get BACKUP_RETENTION_DAYS 14)
mkdir -p "$dir"
file="$dir/portal-$(date -u +%Y%m%dT%H%M%SZ).dump"

log "dumping database to $file"
# The container's own POSTGRES_* variables: no credentials pass through this script.
scripts/compose.sh exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' \
  >"$file.partial"
# A truncated or empty dump must never replace a good one.
scripts/compose.sh exec -T postgres pg_restore --list <"$file.partial" >/dev/null
mv "$file.partial" "$file"
log "dump ok ($(wc -c <"$file") bytes)"

find "$dir" -name 'portal-*.dump' -type f -mtime +"$keep_days" -delete
find "$dir" -name '*.partial' -type f -mtime +1 -delete

bucket=$(env_get BACKUP_S3_BUCKET)
if [ -z "$bucket" ]; then
  log "BACKUP_S3_BUCKET not set; local copy only"
  exit 0
fi
prefix=$(env_get BACKUP_S3_PREFIX portal/)
endpoint=$(env_get BACKUP_S3_ENDPOINT)
# Exported, then passed to the container by name: the secret never appears in a
# command line (visible in the host's process list).
AWS_ACCESS_KEY_ID=$(env_get BACKUP_S3_ACCESS_KEY_ID)
AWS_SECRET_ACCESS_KEY=$(env_get BACKUP_S3_SECRET_ACCESS_KEY)
AWS_DEFAULT_REGION=$(env_get BACKUP_S3_REGION us-east-1)
export AWS_ACCESS_KEY_ID AWS_SECRET_ACCESS_KEY AWS_DEFAULT_REGION

log "uploading to s3://$bucket/$prefix"
# The dump goes in on stdin, so the container needs no access to the host's files.
docker run --rm -i -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY -e AWS_DEFAULT_REGION \
  "$(env_get BACKUP_AWS_CLI_IMAGE amazon/aws-cli:2.17.0)" \
  s3 cp - "s3://$bucket/$prefix$(basename "$file")" \
  --only-show-errors ${endpoint:+--endpoint-url "$endpoint"} <"$file"
log "upload ok"
