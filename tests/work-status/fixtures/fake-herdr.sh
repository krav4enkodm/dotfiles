#!/usr/bin/env bash
# Stands in for `herdr agent list` and `herdr workspace list`.
case "$1 $2" in
  "agent list") echo '{"result":{"agents":[
    {"name":"02","agent_status":"idle","pane_id":"w3:p1","workspace_id":"w3"},
    {"name":"04","agent_status":"working","pane_id":"w4:p1","workspace_id":"w4"},
    {"name":"05","agent_status":"idle","pane_id":"w5:p1","workspace_id":"w5"},
    {"name":"08","agent_status":"blocked","pane_id":"w6:p1","workspace_id":"w6"},
    {"name":"09","agent_status":"working","pane_id":"w8:p1","workspace_id":"w8"},
    {"name":"10","agent_status":"working","pane_id":"w9:p1","workspace_id":"w9"},
    {"name":"03","agent_status":"idle","pane_id":"w7:p1","workspace_id":"w7"}]}}' ;;
  "workspace list") echo '{"result":{"workspaces":[{"workspace_id":"w9","label":"10 Members CSV import"}]}}' ;;
  *) exit 1 ;;
esac
