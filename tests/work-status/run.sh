#!/usr/bin/env bash
# Tests for the work-status herdr plugin. Runs from check.sh.
#
# Builds a work-work root from the fixtures: two approved plans (copies of the
# work-plan fixture, stamped with the real plan.mjs), one plan still in its
# brief, runs as batch.json, batch.md and an earlier batch-*.md, and worker
# status files. gh and herdr are stand-in scripts. Then it checks what the main
# screen and one ticket's details show.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$HERE/../.."
PLAN="$REPO/claude/skills/work-plan/scripts/plan.mjs"
VIEW="$REPO/config/dotfiles/herdr-plugins/work-status/work-status.mjs"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

FAILED=0
pass() { printf '  \033[32mok\033[0m    %s\n' "$1"; }
fail() { FAILED=1; printf '  \033[31mfail\033[0m  %s\n' "$1"; printf '%s\n' "$2" | sed 's/^/        /'; }

frame() {
  WORK_STATUS_PLAN_SCRIPT="$PLAN" WORK_STATUS_GH="$HERE/fixtures/fake-gh.sh" \
    HERDR_ENV=1 HERDR_BIN_PATH="$HERE/fixtures/fake-herdr.sh" \
    node "$VIEW" --once --no-color --width 160 --root "$TMP/root" "$@"
}

# expect <label> <text a line of the frame must contain>
expect() {
  if grep -qF -- "$2" <<<"$OUT"; then pass "$1"; else fail "$1" "$OUT"; fi
}

mkdir -p "$TMP/root"
OUT="$(frame)"
expect "empty root says so" "Nothing in"

cp -r "$HERE/fixtures/root/." "$TMP/root/"
mkdir -p "$TMP/root/plans"
for plan in members-page legacy; do
  cp -r "$REPO/tests/work-plan/fixtures/good" "$TMP/root/plans/$plan"
  for phase in recon brief contracts split review; do node "$PLAN" stamp "$TMP/root/plans/$plan" "$phase" >/dev/null; done
done
node "$PLAN" init "$TMP/root/plans/demo" --slug demo --size task --repo web="$TMP/web" >/dev/null
echo "Show a member count." >"$TMP/root/plans/demo/input/concept.md"
node "$PLAN" stamp "$TMP/root/plans/demo" recon >/dev/null
printf '\n## Q1 · open · blocker · brief\nWhich teams see the count?\nChecked: the members page.\n' >>"$TMP/root/plans/demo/questions.md"

OUT="$(frame)"
expect "a question from a worker needs you" "03        worker asks: \"which error code for a missing team?\""
expect "a permission prompt needs you" "08        waiting on a permission prompt in pane w6:p1"
expect "a PR ready for review needs you" "02        PR #42 ready for your review (CI ✓, 1 comment)"
expect "an open plan question needs you" "demo Q1 (blocker): Which teams see the count?"
expect "the plan header counts its tickets" "1 merged · 1 in review · 5 working · 2 to go"
expect "a wave being worked on is marked" "wave 2     ▒▒▒▒▒  5 working  ← now"
expect "a wave not started names what it waits on" "wave 3     ░  1 ticket, waiting on 04, 05"
expect "a worker's running checks show" "04 Members list section"
expect "running checks are named" "list rows from the fixtures · unit tests running"
expect "manual-test recording shows its case" "recording manual test M2 of 3"
expect "the stage strip marks the current stage" "build ✓ check ✓ video ● PR ○"
expect "a run ticket the plan doesn't list still shows" "08 Members CSV export"
expect "a busy worker the batch calls done has no guessed stage" "09 Members search        build ? check ? video ? PR ?"
expect "its latest message says what it's doing" "Recording M4 again with the search box cleared first."

expect "PRs in review show CI and comments" "IN REVIEW  02 #42 CI ✓ 1 comment"
expect "waiting tickets show their blockers" "06 after 04, 05"
expect "merged tickets are listed" "MERGED     01"
expect "an earlier run pairs with the plan by wave order" "MERGED     KEY-201 · KEY-202"
expect "an ended earlier run without a plan is finished" "✓ shop · old (no plan)"
expect "a plan still being planned shows its phases" "✓ recon ─ ● brief ─ ○ split ─ ○ review"
expect "its open question shows next to it" "Q1 open"

OUT="$(frame --detail members-page:05)"
expect "details show the stage" "stage      build ✓ check ✓ video ● PR ○ recording manual test M2 of 3"
expect "details show the validators and round" "validators ticket ✓ rules ✓ design ✓   round 2"
expect "details show each manual-test case" "manual     ✓ M1 ● M2 ○ M3"
expect "details show the checks" "checks     ✓ unit tests"

OUT="$(frame --detail members-page:02)"
expect "details show the PR from GitHub" "PR         #42 draft · CI 2/2 passed · 1 comment · review required"

echo '{' >"$TMP/root/web/batch.json"
OUT="$(frame)"
expect "a broken batch.json is reported" "batch.json doesn't parse"

exit "$FAILED"
