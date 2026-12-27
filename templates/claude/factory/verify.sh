#!/usr/bin/env bash
# Runs the project's own tests against the running app. A required suite that is empty or skipped is a failure. Only a suite that says
# with code 77 that this repository has no such tests is left out, and the request then says so.
. "$(dirname "$0")/lib.sh"
[ -n "${SUITES:-}" ] || fail "profile.env names no SUITES"
rev="$(git rev-parse HEAD)" && [ -n "$rev" ] || fail "Git did not name the revision"
[ -f evidence/built-from.txt ] && [ "$(< evidence/built-from.txt)" = "$rev" ] || fail "The running app was built from another revision. Run up.sh again"
rm -rf ./evidence/results ./evidence/summary.json; mkdir -p evidence/results
code=0; ran=""
for suite in $SUITES; do
  [ -f "$FACTORY_DIR/tests/$suite.sh" ] || fail "tests/$suite.sh is missing"
  bash "$FACTORY_DIR/tests/$suite.sh" "evidence/results/$suite.xml" && r=0 || r=$?
  if [ "$r" = 77 ] && [ ! -e "evidence/results/$suite.xml" ]; then echo "This repository has no $suite tests" | tee "evidence/results/$suite.absent"; continue; fi
  ran="$ran $suite"; [ "$r" = 0 ] || { code=$r; echo "$suite ended with $r" | tee "evidence/results/$suite.failed" >&2; }
done
# The code rules run for every project, beside its own tests.
tool rules evidence/results/rules.xml || code=$?
# shellcheck disable=SC2086
tool summary rules $ran || [ "$code" != 0 ] || code=1
grep -q '"result": "passed"' evidence/summary.json 2> /dev/null || [ "$code" != 0 ] || { echo "There is no passed summary" >&2; code=1; }
exit "$code"
