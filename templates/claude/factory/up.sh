#!/usr/bin/env bash
# Builds the ticket's code, starts it with empty databases, applies the real migrations and adds made-up data.
. "$(dirname "$0")/lib.sh"
mkdir -p evidence; rm -f evidence/built-from.txt # written last, so that verify.sh refuses when this script ends early
compose config --format json | tool stack-check || fail "The stack is not safe to start"
wanted="$(compose config --services | tr -d '\r' | sort)"
[ -n "$wanted" ] || fail "Docker did not say which services belong to the stack"
# Docker sometimes says "done" while it still works. So wait for the services, then start again: that costs nothing for
# what runs already, and waits until it is healthy.
# A command that could not answer is not a "nothing is missing": then this script ends.
missing() {
  local running one; running="$(compose ps --services --status running)" || { echo "(docker did not answer)"; return; }
  running=" ${running//[$'\r\n']/ } "; for one in $wanted; do case "$running" in *" $one "*) ;; *) echo "$one" ;; esac; done
}
for try in 1 2 3; do
  if ! compose up --detach --build --wait --wait-timeout "${START_SECONDS:-600}"; then
    compose ps --all > evidence/start.txt 2>&1 || true
    fail "The app did not start. See evidence/start.txt, and docker compose logs for one service at a time"
  fi
  rest="$(missing)"; [ -n "$rest" ] || break
  end=$((SECONDS + ${SETTLE_SECONDS:-60})); while [ -n "$(missing)" ] && [ $SECONDS -lt $end ]; do sleep 3; done
done
[ -z "$rest" ] || fail "Docker reported success, but these services do not run: $(echo $rest)"
if [ -f "$FACTORY_DIR/seed.sh" ]; then bash "$FACTORY_DIR/seed.sh"; fi
compose images --format json > evidence/images.json
rev="$(git rev-parse HEAD)" && [ -n "$rev" ] || fail "Git did not name the revision"
echo "$rev" > evidence/built-from.txt
echo "Running: $COMPOSE_PROJECT_NAME"
