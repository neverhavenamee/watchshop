#!/usr/bin/env bash
# Searches the whole git history for secrets. A secret that was committed and later
# removed is still public, so scanning only the current files is not enough.
#
# Usage: bash .github/scripts/gitleaks.sh [repository directory]
set -euo pipefail

repo="${1:-$PWD}"
image="$(awk '$1 == "FROM" { print $2 }' "$(dirname "$0")/../tools/gitleaks/Dockerfile")"

# A shallow clone has no history to search.
if [ "$(git -C "$repo" rev-parse --is-shallow-repository)" != "false" ]; then
  echo "::error::Shallow clone: check out with fetch-depth 0"
  exit 1
fi

log="$(mktemp)"
trap 'rm -f "$log"' EXIT

# The container has no network, cannot change the repository and has no privileges.
# Git needs safe.directory because the files belong to another user than its own.
# --redact keeps a found secret out of the log, which anyone can read.
status=0
docker run --rm --network none --cap-drop ALL --security-opt no-new-privileges \
  --user "$(id -u):$(id -g)" \
  --env GIT_CONFIG_COUNT=1 \
  --env GIT_CONFIG_KEY_0=safe.directory \
  --env GIT_CONFIG_VALUE_0=/repo \
  --volume "$repo:/repo:ro" \
  "$image" git /repo --redact --verbose --no-banner --no-color --exit-code 1 \
  2>&1 | tee "$log" || status=$?

# Gitleaks 8.30 exits with 0 and says "no leaks found" even when git fails and
# nothing was read. Such a run must never pass.
if grep -q 'fatal:' "$log" || ! grep -qE '(^| )[1-9][0-9]* commits scanned' "$log"; then
  echo "::error::Gitleaks did not scan the history"
  exit 1
fi

exit "$status"
