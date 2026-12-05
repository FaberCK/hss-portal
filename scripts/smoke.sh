#!/bin/sh
# Smoke test of a running deployment through Caddy (the public URL from APP_URL):
# API readiness (database + Redis), the login page, and the security headers.
# SMOKE_CURL_OPTS adds curl options, e.g. "-k" for Caddy's internal CA in a local test.
set -eu
. "$(dirname "$0")/lib.sh"

base=$(env_get APP_URL)
[ -n "$base" ] || { log "APP_URL is not set in .env"; exit 1; }
# shellcheck disable=SC2086 # SMOKE_CURL_OPTS is a list of options.
# Prints the response headers (up to the first empty line), without CRs.
fetch() { curl -sS -i --max-time 10 ${SMOKE_CURL_OPTS:-} "$base$1" | sed -n -e 's/\r$//' -e '1,/^$/p'; }

failed=0
check() {
  # $1 path, $2 description, $3.. header patterns that must be present
  path=$1
  what=$2
  shift 2
  attempt=0
  until headers=$(fetch "$path") && printf '%s' "$headers" | head -n 1 | grep -q ' 200'; do
    attempt=$((attempt + 1))
    if [ "$attempt" -ge 10 ]; then
      log "FAIL $what ($base$path)"
      failed=1
      return
    fi
    sleep 3
  done
  for pattern in "$@"; do
    if ! printf '%s' "$headers" | grep -qi "^$pattern"; then
      log "FAIL $what: missing header $pattern"
      failed=1
    fi
  done
  log "ok   $what"
}

check /api/health/ready 'API ready' 'cache-control: no-store'
check /login 'login page' 'content-security-policy: .*nonce-' 'x-frame-options: DENY' \
  'x-content-type-options: nosniff'
exit "$failed"
