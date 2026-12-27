# Shared by the scripts in this folder. They run in the repository of an app and add nothing to it:
# how that app is started and tested stands beside them, in projects/<name of its repository>.
set -euo pipefail
KIT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$(git rev-parse --show-toplevel)"
fail() { echo "$*" >&2; exit 1; }
tool() { node "$KIT/factory.mjs" "$@"; }
APP_DIR="$PWD"; FACTORY_DIR="$KIT/projects/$(basename "$(git remote get-url origin)" .git)"; export APP_DIR FACTORY_DIR
# The certificates of this machine, for the downloads of an image build: some machines inspect their traffic.
BUILD_CA="${SSL_CERT_FILE:-/etc/ssl/certs/ca-certificates.crt}"; [ -r "$BUILD_CA" ] || BUILD_CA="$KIT/no-certificates.txt"; export BUILD_CA
[ -f "$FACTORY_DIR/profile.env" ] || fail "This repository has no test set-up: $FACTORY_DIR/profile.env is missing"
# Plain NAME=value lines only: this file is read, not run.
while IFS='=' read -r name value; do
  case "$name" in ''|\#*) ;; PROFILE|SUITES|TOOLS|MIN_DISK_GB|MIN_MEMORY_GB|START_SECONDS|MAX_MAP_COUNT|STAGING_URL|STAGING_WORKFLOW|SQL_BUILDERS) printf -v "$name" '%s' "${value%$'\r'}" ;; *) fail "profile.env: $name is not known" ;; esac
done < "$FACTORY_DIR/profile.env"
COMPOSE_PROJECT_NAME="$(tool project)"; export COMPOSE_PROJECT_NAME
case "$COMPOSE_PROJECT_NAME" in factory-?*) ;; *) fail "No safe name for the stack" ;; esac
compose() { docker compose -p "$COMPOSE_PROJECT_NAME" -f "$FACTORY_DIR/compose.yaml" "$@"; }
