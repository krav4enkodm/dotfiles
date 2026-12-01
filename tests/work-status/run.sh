#!/usr/bin/env bash
# Tests for the work-status herdr plugin. Runs from check.sh.
#
# Renders one frame of a work-work root holding a fresh plan (made with the
# real plan.mjs) and a run's batch.json, and checks what each line shows.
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

frame() { WORK_STATUS_PLAN_SCRIPT="$PLAN" HERDR_ENV='' node "$VIEW" --once --no-color --width 120 --root "$TMP/root"; }

# expect <label> <text a line of the frame must contain>
expect() {
  if grep -qF -- "$2" <<<"$OUT"; then pass "$1"; else fail "$1" "$OUT"; fi
}

mkdir -p "$TMP/root"
OUT="$(frame)"
expect "empty root says so" "Nothing in"

node "$PLAN" init "$TMP/root/plans/demo" --slug demo --size task --repo web="$TMP/web" >/dev/null
echo "Show a member count." >"$TMP/root/plans/demo/input/concept.md"
node "$PLAN" stamp "$TMP/root/plans/demo" recon >/dev/null
cp -r "$HERE/fixtures/web" "$TMP/root/web"
OUT="$(frame)"
expect "plan shows its next phase" "next: brief"
expect "plan phases come from the plan" "✓ recon ─ ● brief"
expect "done ticket shows its PR" "#41"
expect "fixing ticket shows its round" "fixing r2"
expect "blocked ticket shows its question in full" "empty-state copy?"
expect "waiting ticket names open blockers only" "on 02, 03"
expect "run tallies done tickets" "1/4 done"
expect "merge watch is listed" "watching merges of 01"

echo "And a search box." >>"$TMP/root/plans/demo/input/concept.md"
OUT="$(frame)"
expect "changed input makes the phase stale" "recon is stale: input/concept.md changed since"

cp -r "$HERE/../work-plan/fixtures/good" "$TMP/root/plans/members"
for phase in recon brief contracts split review; do node "$PLAN" stamp "$TMP/root/plans/members" "$phase" >/dev/null; done
OUT="$(frame)"
expect "approved plan collapses to one line" "PLAN members  planned $(date -u +%F)"
echo "Amended during the run." >>"$TMP/root/plans/members/brief.md"
OUT="$(frame)"
expect "edits after approval are counted, not flagged stale" "PLAN members  planned $(date -u +%F) · 1 file edited since"

jq '.tickets |= map(.state = "done")' "$HERE/fixtures/web/batch.json" >"$TMP/root/web/batch.json"
OUT="$(frame)"
expect "finished run collapses to one line" "RUN  web  4/4 done"

echo '{' >"$TMP/root/web/batch.json"
OUT="$(frame)"
expect "broken batch.json is reported" "batch.json:"

mkdir -p "$TMP/root/api" && cp "$HERE/fixtures/api-batch.md" "$TMP/root/api/batch.md"
OUT="$(frame)"
expect "a batch.md run is read from its ticket table" "RUN  api  ~/work-work/plans/members-page  from batch.md"
expect "batch.md state prose becomes the note" "waiting for the staging login file"
expect "batch.md fix rounds are read" "fixing r2"
expect "batch.md PR links are read" "#7"

echo '# batch, no table yet' >"$TMP/root/api/batch.md"
OUT="$(frame)"
expect "batch.md without a ticket table is reported" "batch.md has no ticket table"

exit "$FAILED"
