#!/usr/bin/env bash
# Tests for claude/skills/work-work/scripts/work-state.mjs and the work-events
# hook script. Runs from check.sh.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$HERE/../.."
STATE="$REPO/claude/skills/work-work/scripts/work-state.mjs"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
export WORK_WORK_DIR="$TMP/root"

FAILED=0
pass() { printf '  \033[32mok\033[0m    %s\n' "$1"; }
fail() { FAILED=1; printf '  \033[31mfail\033[0m  %s\n' "$1"; printf '%s\n' "$2" | sed 's/^/        /'; }

# expect <label> <exit code> <text the output must contain> <command...>
expect() {
  local label="$1" code="$2" want="$3"; shift 3
  local out rc=0
  out="$("$@" 2>&1)" || rc=$?
  if [ "$rc" = "$code" ] && grep -qF -- "$want" <<<"$out"; then pass "$label"; else fail "$label (exit $rc)" "$out"; fi
}
ws() { node "$STATE" "$@"; }
hook() { node "$STATE" hook "$TMP/root/.panes/$1.json" <<<"$2"; }
show() { ws show --repo web --json; }

expect "a command before init fails" 1 "no run in" ws set --repo web 01 working
expect "init starts a run" 0 "run started" ws init --repo web --plan ~/work-work/plans/members
expect "init again for the same plan continues it" 0 "continuing it" ws init --repo web --plan ~/work-work/plans/members
ws ticket --repo web 01 --title "Members API" --wave 1 --plan-ticket 01 >/dev/null
expect "an unknown state is refused" 1 "state must be one of" ws set --repo web 01 reviewing
expect "blocked needs the question" 1 "blocked needs --question" ws set --repo web 01 blocked
expect "paused needs a reason" 1 "paused needs --reason" ws set --repo web 01 paused
expect "a PR must be a GitHub pull request URL" 1 "GitHub pull request URL" ws pr --repo web 01 "#12"
expect "a check must be name=command" 1 '--check must be' ws register --repo web 01 --worker 01 --pane w1:p1 --cwd /wt/01 --check "pnpm test"
ws register --repo web 01 --worker 01 --pane w1:p1 --cwd /wt/01 --check "unit tests=pnpm test" >/dev/null
ws coordinator --repo web --pane w0:p1 --cwd /repos/web >/dev/null
ws set --repo web 01 working >/dev/null

hook w1:p1 '{"hook_event_name":"PostToolUseFailure","tool_name":"Bash","cwd":"/wt/01","tool_input":{"command":"pnpm test"},"error":"Exit code 1","duration_ms":900}'
expect "a failed check is recorded" 0 '"status": "fail"' show
hook w1:p1 '{"hook_event_name":"PostToolUse","tool_name":"Bash","cwd":"/wt/01","agent_id":"x","tool_input":{"command":"pnpm test"},"tool_response":{"stdout":""}}'
expect "a worker's subagent running the check isn't the worker" 0 '"status": "fail"' show
hook w1:p1 '{"hook_event_name":"PostToolUse","tool_name":"Bash","cwd":"/other","tool_input":{"command":"pnpm test"},"tool_response":{"stdout":""}}'
expect "a session outside the worktree is ignored" 0 '"status": "fail"' show
hook w1:p1 '{"hook_event_name":"PostToolUse","tool_name":"Bash","cwd":"/wt/01","tool_input":{"command":"gh pr create --draft"},"tool_response":{"stdout":"https://github.com/example/web/pull/9\n"}}'
expect "a PR opened with gh is recorded" 0 '"pr": "https://github.com/example/web/pull/9"' show
hook w1:p1 '{"hook_event_name":"Stop","cwd":"/wt/01","last_assistant_message":"Report written.\nWORK-WORK: NEEDS-APP"}'
expect "the end-of-turn marker is recorded" 0 '"marker": "NEEDS-APP"' show

ws ticket --repo web 02 --wave 1 >/dev/null
hook w0:p1 '{"hook_event_name":"PostToolUse","tool_name":"Agent","cwd":"/repos/web","tool_input":{"subagent_type":"rules-reviewer","prompt":"Ticket: 02\n…"},"tool_response":{"status":"completed","content":[{"type":"text","text":"FAIL: two violations"}]}}'
expect "a foreground validator's verdict is recorded" 0 '"rules": {' show
hook w0:p1 '{"hook_event_name":"PostToolUse","tool_name":"Agent","cwd":"/repos/web","tool_input":{"subagent_type":"design-validator","prompt":"Ticket: 02\n…"},"tool_response":{"status":"async_launched","agentId":"d1"}}'
hook w0:p1 '{"hook_event_name":"SubagentStop","cwd":"/repos/web","agent_id":"d1","agent_type":"design-validator","last_assistant_message":"Verdict: PASS"}'
expect "a background validator's verdict from SubagentStop is recorded" 0 '"status":"pass"' bash -c "node '$STATE' show --repo web --json | node -e 'const r=JSON.parse(require(\"fs\").readFileSync(0)); console.log(JSON.stringify(r.tickets.find(t=>t.id===\"02\").validators.design))'"
hook w0:p1 '{"hook_event_name":"PostToolUse","tool_name":"Agent","cwd":"/repos/web","tool_input":{"subagent_type":"Explore","prompt":"Ticket: 02"},"tool_response":{"status":"completed","content":"FAIL"}}'
expect "other subagents aren't validators" 0 '"design"' show

expect "a broken payload doesn't fail the hook" 0 "" hook w1:p1 'not json'
expect "it goes to the hook error log" 0 "SyntaxError" cat "$TMP/root/.panes/hook-errors.log"
echo '{"at":"2026-12-01T00:00:00Z","type":"from-a-newer-version","id":"01"}' >>"$TMP/root/web/events.jsonl"
expect "an unknown event type is skipped" 0 '"id": "01"' show

expect "init for another plan keeps the earlier run" 0 "run started" ws init --repo web --plan ~/work-work/plans/billing
expect "as events-<slug>.jsonl" 0 "events-members.jsonl" ls "$TMP/root/web"

mkdir -p "$TMP/root/cgp"
cat >"$TMP/root/cgp/batch-old.md" <<'EOF'
Plan: ~/work-work/plans/contact.

| Ticket | Wave | Blocked by | Worker | State | PR |
|---|---|---|---|---|---|
| KEY-7 | 1 | — | key-7 | merged, worktree removed | https://github.com/example/cgp/pull/3 |
| KEY-8 | 2 | KEY-7 (merged) | key-8 | fixing round 2 | — |
EOF
expect "import converts an old batch.md" 0 "events-old.jsonl" ws import "$TMP/root/cgp/batch-old.md" --map KEY-7=01
expect "with the plan" 0 '"plan":"~/work-work/plans/contact"' cat "$TMP/root/cgp/events-old.jsonl"
expect "the plan ticket mapping" 0 '"plan_ticket":"01"' cat "$TMP/root/cgp/events-old.jsonl"
expect "the fix round" 0 '"round":2' cat "$TMP/root/cgp/events-old.jsonl"
expect "and clean blockers" 0 '"blocked_by":["KEY-7"]' cat "$TMP/root/cgp/events-old.jsonl"
expect "import never overwrites a log" 1 "already exists" ws import "$TMP/root/cgp/batch-old.md"

# The hook script as installed: it stops before node in unregistered sessions.
mkdir -p "$TMP/home/.claude/skills/work-work/scripts"
cp "$STATE" "$TMP/home/.claude/skills/work-work/scripts/"
HOOK="$REPO/claude/hooks/work-events.sh"
expect "the hook script ignores sessions outside herdr" 0 "" env -u HERDR_PANE_ID HOME="$TMP/home" bash "$HOOK" <<<'{}'
expect "and unregistered panes" 0 "" env HERDR_PANE_ID=w99:p1 HOME="$TMP/home" bash "$HOOK" <<<'{}'
ws init --repo web2 --plan none >/dev/null && ws ticket --repo web2 05 >/dev/null
ws register --repo web2 05 --worker 05 --pane w5:p1 --cwd /wt/05 >/dev/null
env HERDR_PANE_ID=w5:p1 HOME="$TMP/home" bash "$HOOK" <<<'{"hook_event_name":"Stop","cwd":"/wt/05","last_assistant_message":"WORK-WORK: DONE"}'
expect "and records for a registered one" 0 '"marker": "DONE"' ws show --repo web2 --json

exit "$FAILED"
