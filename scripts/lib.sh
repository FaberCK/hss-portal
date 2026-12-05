# Shared helpers of the operations scripts (sourced, not run). See docs/operations.md.
# POSIX sh: the scripts run on the VPS host, which needs only Docker and a shell.

# Every script works from the deployment directory (the parent of scripts/).
cd "$(dirname "$0")/.." || exit 1

# Prints a variable from .env without sourcing the file (values may contain characters a
# shell would interpret). Usage: env_get NAME [default]
env_get() {
  _value=$(sed -n "s/^$1=//p" .env 2>/dev/null | tail -n 1)
  _value=${_value#\"}
  _value=${_value%\"}
  _value=${_value#\'}
  _value=${_value%\'}
  printf '%s' "${_value:-${2:-}}"
}

# Prints a timestamped message to stderr.
log() {
  printf '%s %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$*" >&2
}
