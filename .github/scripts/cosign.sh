#!/usr/bin/env bash
# Runs cosign from the image pinned in .github/tools/cosign.
#
# Usage: bash .github/scripts/cosign.sh <cosign arguments>
#
# Signing is keyless: cosign asks GitHub for a short-lived token that proves which
# workflow is running, and receives a certificate for that identity. There is no
# signing key to store or leak. The job needs "id-token: write".
set -euo pipefail

image="$(awk '$1 == "FROM" { print $2 }' "$(dirname "$0")/../tools/cosign/Dockerfile")"
config="${DOCKER_CONFIG:-$HOME/.docker}/config.json"

# The container gets only what signing needs: the registry login, read-only, and
# the two variables used to ask for the token. They are empty outside GitHub.
mounts=()
if [ -f "$config" ]; then
  mounts+=(--volume "$config:/docker/config.json:ro")
fi

docker run --rm --cap-drop ALL --security-opt no-new-privileges \
  --user "$(id -u):$(id -g)" --env HOME=/tmp --tmpfs /tmp \
  --env DOCKER_CONFIG=/docker \
  --env ACTIONS_ID_TOKEN_REQUEST_URL \
  --env ACTIONS_ID_TOKEN_REQUEST_TOKEN \
  "${mounts[@]}" "$image" "$@"
