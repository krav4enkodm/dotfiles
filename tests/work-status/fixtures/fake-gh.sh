#!/usr/bin/env bash
# Stands in for `gh pr view <url> --json ...` with one answer per fixture PR.
case "$3" in
  */pull/41) echo '{"state":"MERGED","isDraft":false,"updatedAt":"2026-12-01T09:00:00Z","statusCheckRollup":[],"comments":[],"reviews":[]}' ;;
  */pull/5|*/pull/6) echo '{"state":"MERGED","isDraft":false,"updatedAt":"2026-11-20T09:00:00Z","statusCheckRollup":[],"comments":[],"reviews":[]}' ;;
  */pull/42) echo '{"state":"OPEN","isDraft":true,"updatedAt":"2026-12-01T09:30:00Z","reviewDecision":"REVIEW_REQUIRED","statusCheckRollup":[{"status":"COMPLETED","conclusion":"SUCCESS"},{"status":"COMPLETED","conclusion":"SUCCESS"}],"comments":[{"body":"Why a fixture here?"}],"reviews":[]}' ;;
  *) exit 1 ;;
esac
