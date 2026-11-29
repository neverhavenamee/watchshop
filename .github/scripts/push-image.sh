#!/usr/bin/env bash
# Pushes an image under a version that must not exist yet, and prints the digest the
# registry stored it as. The digest, unlike the tag, can never mean another image.
#
# Usage: bash .github/scripts/push-image.sh <local image> <repository> <version>
#
# The only line on standard output is the digest. Docker must be logged in.
set -euo pipefail

source_image="$1"
reference="$2:$3"

# A published version is never replaced. Only a clear "does not exist" answer lets
# the push continue: not being able to check is not the same as being free.
if answer="$(docker manifest inspect "$reference" 2>&1)"; then
  echo "::error::$reference already exists. Release a new version instead." >&2
  exit 1
elif ! grep -qiE 'no such manifest|manifest unknown' <<<"$answer"; then
  echo "::error::Cannot tell whether $reference exists: $answer" >&2
  exit 1
fi

docker tag "$source_image" "$reference"

log="$(mktemp)"
trap 'rm -f "$log"' EXIT
docker push "$reference" | tee "$log" >&2

# Taken from what was just pushed. The digests stored on this machine can describe
# a different manifest.
digest="$(sed -nE 's/^.*: digest: (sha256:[0-9a-f]{64}) size: [0-9]+.*$/\1/p' "$log")"
if ! [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]; then
  echo "::error::Could not read the digest of $reference from the push output" >&2
  exit 1
fi

echo "$digest"
