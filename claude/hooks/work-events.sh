#!/usr/bin/env bash
# Records work-work events (checks, video, PR, end of turn, validators) for the
# sessions a work-work coordinator registered with work-state.mjs. Every other
# session stops at the first test, so this costs nothing outside work-work runs.
reg="${WORK_WORK_DIR:-$HOME/work-work}/.panes/${HERDR_PANE_ID:-none}.json"
[ -n "${HERDR_PANE_ID:-}" ] && [ -f "$reg" ] || exit 0
exec node "$HOME/.claude/skills/work-work/scripts/work-state.mjs" hook "$reg"
