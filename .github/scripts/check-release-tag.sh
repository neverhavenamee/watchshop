#!/usr/bin/env bash
# Decides whether a tag may be released. A tag does not go through a pull request,
# so it can point at a commit that was never reviewed or checked.
#
# Usage: bash .github/scripts/check-release-tag.sh <tag> <commit>
#
# Needs the full history and the origin/main branch.
set -euo pipefail

tag="$1"
commit="$2"

# Versions such as v1.2.3 or v1.2.3-rc.1. The tag without "v" becomes the image tag.
number='(0|[1-9][0-9]*)'
if ! [[ "$tag" =~ ^v$number\.$number\.$number(-[0-9A-Za-z]+(\.[0-9A-Za-z]+)*)?$ ]]; then
  echo "::error::Tag $tag is not a version such as v1.2.3 or v1.2.3-rc.1"
  exit 1
fi

# Also fails when git cannot answer, for example in a shallow clone.
if ! git merge-base --is-ancestor "$commit" origin/main; then
  echo "::error::Tag $tag does not point to a commit on main"
  exit 1
fi

echo "Tag $tag points to a commit on main"
