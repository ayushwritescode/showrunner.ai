#!/usr/bin/env bash
# Removes this ticket's stack, and nothing else. Keeps the result of what went before: down.sh <code>
code="${1:-0}"
. "$(dirname "$0")/lib.sh"
# Docker sometimes says "done" while it still works. So look what is left, and remove it again.
left() { for kind in container volume network; do all=""; [ $kind != container ] || all=--all; docker $kind ls --quiet $all --filter "label=com.docker.compose.project=$COMPOSE_PROJECT_NAME" || echo "unknown"; done; }
for try in 1 2 3; do compose down --volumes --remove-orphans --timeout 20 || true; rest="$(left)"; [ -n "$rest" ] || break; sleep "${PAUSE_SECONDS:-5}"; done
[ -z "$rest" ] || { echo "The stack could not be removed completely" >&2; [ "$code" != 0 ] || code=1; }
exit "$code"
