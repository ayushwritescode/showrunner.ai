#!/usr/bin/env bash
# From the machine that built the change: waits up to an hour until GitHub has put the revision on staging, then tests it there. Usage: staging.sh <revision>
. "$(dirname "$0")/lib.sh"
[ -f "$FACTORY_DIR/tests/staging.sh" ] || fail "tests/staging.sh is missing"
[ -n "${STAGING_URL:-}" ] || fail "profile.env names no STAGING_URL"
export FACTORY_STAGING_URL="$STAGING_URL" STAGING_WORKFLOW="${STAGING_WORKFLOW:-deploy-staging.yml}"
tool staging "${1:?the merged revision}" bash "$FACTORY_DIR/tests/staging.sh"
