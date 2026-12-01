#!/usr/bin/env bash
# Tests for the work-status herdr plugin. Runs from check.sh.
#
# Builds a work-work root the way a real run does: plans stamped with the real
# plan.mjs, run logs written through work-state.mjs's commands and its hook,
# one old batch.md converted with `import`, and runs left on batch.md alone.
# gh and herdr are stand-in scripts. Then it checks what the main screen and
# one ticket's details show.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$HERE/../.."
PLAN="$REPO/claude/skills/work-plan/scripts/plan.mjs"
STATE="$REPO/claude/skills/work-work/scripts/work-state.mjs"
VIEW="$REPO/config/dotfiles/herdr-plugins/work-status/work-status.mjs"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
export WORK_WORK_DIR="$TMP/root"

FAILED=0
pass() { printf '  \033[32mok\033[0m    %s\n' "$1"; }
fail() { FAILED=1; printf '  \033[31mfail\033[0m  %s\n' "$1"; printf '%s\n' "$2" | sed 's/^/        /'; }

frame() {
  WORK_STATUS_PLAN_SCRIPT="$PLAN" WORK_STATUS_STATE_SCRIPT="$STATE" WORK_STATUS_GH="$HERE/fixtures/fake-gh.sh" \
    HERDR_ENV=1 HERDR_BIN_PATH="$HERE/fixtures/fake-herdr.sh" \
    node "$VIEW" --once --no-color --width 170 --root "$TMP/root" "$@"
}

# expect <label> <text a line of the frame must contain>
expect() {
  if grep -qF -- "$2" <<<"$OUT"; then pass "$1"; else fail "$1" "$OUT"; fi
}

state() { node "$STATE" "$@" >/dev/null; }
# hook <pane> <payload>: what Claude Code would send the work-events hook
hook() { node "$STATE" hook "$TMP/root/.panes/$1.json" <<<"$2"; }

mkdir -p "$TMP/root"
OUT="$(frame)"
expect "empty root says so" "Nothing in"

mkdir -p "$TMP/root/plans"
for plan in members-page legacy; do
  cp -r "$REPO/tests/work-plan/fixtures/good" "$TMP/root/plans/$plan"
  for phase in recon brief contracts split review; do node "$PLAN" stamp "$TMP/root/plans/$plan" "$phase" >/dev/null; done
done
# The legacy plan also covers the shop repo, whose run below has only a batch.md.
jq '.repos += [{"name":"shop","path":"/tmp/shop"}]' "$TMP/root/plans/legacy/state.json" >"$TMP/state.json" && mv "$TMP/state.json" "$TMP/root/plans/legacy/state.json"
node "$PLAN" init "$TMP/root/plans/demo" --slug demo --size task --repo web="$TMP/web" >/dev/null
echo "Show a member count." >"$TMP/root/plans/demo/input/concept.md"
node "$PLAN" stamp "$TMP/root/plans/demo" recon >/dev/null
printf '\n## Q1 · open · blocker · brief\nWhich teams see the count?\nChecked: the members page.\n' >>"$TMP/root/plans/demo/questions.md"

# The web run: a coordinator, workers in several states, validators.
state init --repo web --plan "$TMP/root/plans/members-page"
state coordinator --repo web --pane w1:p1 --cwd /repos/web
for t in 02:1 04:2 05:2 06:3 08:2 09:2 10:2; do state ticket --repo web "${t%%:*}" --wave "${t##*:}"; done
state ticket --repo web 08 --title "Members CSV export" --blocked-by 02
state ticket --repo web 09 --title "Members search"
for t in 02 04 05 08 09 10; do state register --repo web "$t" --worker "$t" --pane "w$t:p1" --cwd "/wt/$t" --check "unit tests=pnpm test" --check "lint=pnpm lint"; done
state set --repo web 02 done && state pr --repo web 02 https://github.com/example/web/pull/42
state set --repo web 04 working
hook w04:p1 '{"hook_event_name":"PreToolUse","tool_name":"Bash","cwd":"/wt/04","tool_input":{"command":"pnpm lint"}}'
hook w04:p1 '{"hook_event_name":"PostToolUse","tool_name":"Bash","cwd":"/wt/04","tool_input":{"command":"pnpm lint"},"tool_response":{"stdout":""},"duration_ms":3000}'
hook w04:p1 '{"hook_event_name":"PreToolUse","tool_name":"Bash","cwd":"/wt/04/web","tool_input":{"command":"pnpm test --filter members"}}'
state set --repo web 05 validating --round 1
hook w1:p1 '{"hook_event_name":"PostToolUse","tool_name":"Agent","cwd":"/repos/web","tool_input":{"subagent_type":"ticket-validator","prompt":"Ticket: 05\nWorktree: /wt/05"},"tool_response":{"status":"async_launched","agentId":"v1"}}'
hook w1:p1 '{"hook_event_name":"PostToolUse","tool_name":"Agent","cwd":"/repos/web","tool_input":{"subagent_type":"rules-reviewer","prompt":"Ticket: 05\nWorktree: /wt/05"},"tool_response":{"status":"async_launched","agentId":"v2"}}'
hook w1:p1 '{"hook_event_name":"PostToolUse","tool_name":"SubagentHandback","cwd":"/repos/web","agent_id":"v1","agent_type":"ticket-validator","tool_input":{"message":"Verdict: PASS"}}'
state set --repo web 08 working
state set --repo web 09 finishing
hook w09:p1 '{"hook_event_name":"PreToolUse","tool_name":"Bash","cwd":"/wt/09","tool_input":{"command":"npx agent-video-recorder record scenario.json"}}'
state set --repo web 10 done
hook w04:p1 '{"hook_event_name":"Stop","cwd":"/elsewhere","last_assistant_message":"WORK-WORK: BLOCKED"}'

# The api run of the same plan, with a blocked worker.
state init --repo api --plan "$TMP/root/plans/members-page"
state ticket --repo api 01 --wave 1 && state ticket --repo api 03 --wave 2
state register --repo api 01 --worker 01 --pane w2:p1 --cwd /wt/01
state set --repo api 01 done && state pr --repo api 01 https://github.com/example/api/pull/41
state register --repo api 03 --worker 03 --pane w7:p1 --cwd /wt/03
state set --repo api 03 blocked --question "Which error code for a missing team?"

# An old run, converted once; a run still on batch.md; a coordinator still writing batch.md.
mkdir -p "$TMP/root/cgp" && cp "$HERE/fixtures/old-runs/batch-legacy.md" "$TMP/root/cgp/"
node "$STATE" import "$TMP/root/cgp/batch-legacy.md" --map KEY-201=01,KEY-202=02 >/dev/null
mkdir -p "$TMP/root/shop" && echo '# batch' >"$TMP/root/shop/batch.md" && echo '# batch' >"$TMP/root/shop/batch-old.md"
state init --repo ops --plan none && state ticket --repo ops OPS-1 --wave 1
echo '# batch' >"$TMP/root/ops/batch.md" && touch -d '+1 minute' "$TMP/root/ops/batch.md"

OUT="$(frame)"
expect "a question from a worker needs you" "03        worker asks: \"Which error code for a missing team?\""
expect "a permission prompt needs you" "08        waiting on a permission prompt in pane w6:p1"
expect "a log out of step with the worker is flagged" "10        the log says done, but its worker is working: the coordinator didn't record a transition"
expect "a PR ready for review needs you" "02        PR #42 ready for your review (CI ✓, 1 comment)"
expect "an open plan question needs you" "demo Q1 (blocker): Which teams see the count?"
expect "a run with only batch.md is flagged" "shop: its run has only batch.md, no event log; its coordinator runs the old work-work"
expect "a coordinator still writing batch.md is flagged" "ops: the coordinator still writes batch.md after the log's last event"
expect "the plan header counts its tickets" "1 merged · 1 in review · 6 working · 2 to go"
expect "a wave being worked on is marked" "← now"
expect "a wave not started names what it waits on" "wave 3     ░  1 ticket, waiting on 04, 05"
expect "a worker's ticket shows under working now" "04 Members list section"
expect "the running check shows, from the hook" "unit tests running"
expect "validators show as they return" "validators: ticket ✓ rules ● · round 2"
expect "a video recording shows, from the hook" "recording the video"
expect "the stage strip follows the log" "build ✓ check ✓ video ● PR ○"
expect "an out-of-step ticket has no guessed stage" "build ? check ? video ? PR ?"
expect "a run ticket the plan doesn't list still shows" "08 Members CSV export"
expect "PRs in review show CI and comments" "IN REVIEW  02 #42 CI ✓ 1 comment"
expect "waiting tickets show their blockers" "06 after 04, 05"
expect "merged tickets are listed" "MERGED     01"
expect "an imported run maps to its plan's tickets" "MERGED     KEY-201 · KEY-202"
expect "a plan with an untracked repo says its counts are incomplete" "⚠ shop: run not tracked yet (only batch.md)"
expect "old runs with no log are counted, not read" "1 earlier run from before the event log (batch-*.md), not shown"
expect "a plan still being planned shows its phases" "✓ recon ─ ● brief ─ ○ split ─ ○ review"

OUT="$(frame --detail members-page:04)"
expect "details show each check from the hook" "checks     ✓ lint (3s)  ● unit tests"
OUT="$(frame --detail members-page:05)"
expect "details show the validators and round" "validators ticket ✓ rules ●   round 2"
OUT="$(frame --detail members-page:02)"
expect "details show the PR from GitHub" "PR         #42 draft · CI 2/2 passed · 1 comment · review required"
OUT="$(frame --detail members-page:03)"
expect "details show the worker's question" "question   Which error code for a missing team?"

exit "$FAILED"
