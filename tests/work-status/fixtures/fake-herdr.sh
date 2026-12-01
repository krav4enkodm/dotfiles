#!/usr/bin/env bash
# Stands in for `herdr agent list`, `herdr workspace list` and `herdr agent read`.
case "$1 $2" in
  "agent list") echo '{"result":{"agents":[
    {"name":"02","agent_status":"idle","pane_id":"w3:p1","workspace_id":"w3"},
    {"name":"04","agent_status":"working","pane_id":"w4:p1","workspace_id":"w4"},
    {"name":"05","agent_status":"working","pane_id":"w5:p1","workspace_id":"w5"},
    {"name":"08","agent_status":"blocked","pane_id":"w6:p1","workspace_id":"w6"},
    {"name":"03","agent_status":"idle","pane_id":"w7:p1","workspace_id":"w7"},
    {"name":"09","agent_status":"working","pane_id":"w8:p1","workspace_id":"w8"}]}}' ;;
  "agent read") printf '%s\n' "● Search works for M3. · summary" "  Read 1 file" "● Recording M4 again with the search box cleared first." "● Running 1 shell command · 40s…" ;;
  "workspace list") echo '{"result":{"workspaces":[{"workspace_id":"w7","label":"03 Members endpoint"}]}}' ;;
  *) exit 1 ;;
esac
