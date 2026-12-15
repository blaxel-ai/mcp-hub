#!/usr/bin/env bash
# Prints the commit a build workflow diffs HEAD against to find what to build.
#
# A push builds what its own commit changed: HEAD^. A workflow_dispatch without
# inputs (the deploy-to-dev label dispatches the build on develop) builds what
# changed since this workflow's last successful run on the branch. So a run
# that lands on top of another merge, or retries after a failed build, still
# covers every merge since the last good build. Falls back to HEAD^ when there
# is no such run or its commit cannot be fetched.
#
# Needs GH_TOKEN with actions: read, and a checkout with an origin remote.
set -euo pipefail

base="HEAD^"
if [[ "${GITHUB_EVENT_NAME:-}" == "workflow_dispatch" ]]; then
  workflow_file=$(basename "${GITHUB_WORKFLOW_REF%@*}")
  last=$(gh api "repos/${GITHUB_REPOSITORY}/actions/workflows/${workflow_file}/runs?branch=${GITHUB_REF_NAME}&status=success&per_page=1" \
    --jq '.workflow_runs[0].head_sha // empty' 2>/dev/null || true)
  if [[ "$last" =~ ^[0-9a-f]{40}$ ]] && git fetch -q --depth=1 origin "$last" 2>/dev/null; then
    base="$last"
  fi
fi
echo "$base"
