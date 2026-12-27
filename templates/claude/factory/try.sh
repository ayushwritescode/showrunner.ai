#!/usr/bin/env bash
# Tries the test set-up of every app on this machine, one after another: try.sh <branch of the apps> [repository…]
# Reports nothing to the dashboard. The apps' repositories lie beside this one.
set -uo pipefail
KIT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; branch="${1:?branch of the apps}"; shift
[ $# -gt 0 ] || set -- $(ls "$KIT/projects")
export FACTORY_EVENTS_URL="" FACTORY_CHECK_URL="" FACTORY_EVENTS_KEY=""
for repo in "$@"; do
  export FACTORY_HOME="/tmp/try-$repo"; log="/tmp/try-$repo.log"; : > "$log"
  cd "$KIT/../../$repo" && git fetch -q origin "$branch" && git checkout -q --detach FETCH_HEAD || { echo "$repo: no such branch"; continue; }
  echo "{\"run\":\"try/$repo/a1\",\"workflow\":\"wf-try\",\"attempt\":\"a1\",\"ticket\":\"try-$repo\",\"scope\":1,\"base\":\"$branch\",\"branch\":\"claude/try\"}" | node "$KIT/factory.mjs" begin >> "$log" 2>&1
  for step in preflight up verify down; do bash "$KIT/$step.sh" >> "$log" 2>&1; echo "$repo $step: $? (${SECONDS}s)"; done
  for f in evidence/results/*; do case "$f" in *.failed) cat "$f" ;; *) echo "$f: $(grep -cE '<testcase|<UnitTestResult ' "$f") tests, $(grep -cE '<failure|outcome="Failed"' "$f") failed" ;; esac; done
  echo "$repo leaves in git: $(git status --porcelain | wc -l) files"
done
