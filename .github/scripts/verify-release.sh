#!/usr/bin/env bash
# Verifies the three images of a release before anything runs them: signature,
# provenance and SBOM, all made by release.yml for exactly this tag and commit.
#
# Usage: bash .github/scripts/verify-release.sh <version> <output directory>
#
# <version> has no "v", for example 0.1.0. On success the directory holds
#   values.yaml  Helm values that pin every image to its verified digest
#   images.txt   one "<name> <repository>@<digest>" line per image
# Neither file is written unless all three images pass. The packages are public, so
# no registry login is needed.
set -euo pipefail

version="$1"
out="$2"
scripts="$(dirname "$0")"
repository="${GITHUB_REPOSITORY:-neverhavenamee/watchshop}"
source_url="https://github.com/$repository"

number='(0|[1-9][0-9]*)'
if ! [[ "$version" =~ ^$number\.$number\.$number(-[0-9A-Za-z]+(\.[0-9A-Za-z]+)*)?$ ]]; then
  echo "::error::$version is not a version such as 1.2.3 or 1.2.3-rc.1"
  exit 1
fi

# The commit the tag points to. An annotated tag also lists the commit as "^{}",
# which sorts last.
commit="$(git ls-remote "$source_url.git" "refs/tags/v$version" "refs/tags/v$version^{}" |
  awk 'END { print $1 }')"
if ! [[ "$commit" =~ ^[0-9a-f]{40}$ ]]; then
  echo "::error::There is no tag v$version in $repository"
  exit 1
fi

# Each of these narrows who is accepted as the signer. Without the identity,
# anyone's signature would pass.
signer=(
  --certificate-identity "$source_url/.github/workflows/release.yml@refs/tags/v$version"
  --certificate-oidc-issuer https://token.actions.githubusercontent.com
  --certificate-github-workflow-sha "$commit"
)

# Reading public packages needs no login, so cosign is not given the one of this
# machine: a path without a config.json mounts nothing.
verify() {
  DOCKER_CONFIG=/nonexistent bash "$scripts/cosign.sh" "$@" >/dev/null
}

images=()
values=''
for name in api migrate web; do
  image="ghcr.io/${repository,,}/$name"

  # The tag is read once. What gets verified and later deployed is this digest, so
  # moving the tag afterwards changes nothing.
  digest="$(docker buildx imagetools inspect "$image:$version" --format '{{.Manifest.Digest}}')"
  if ! [[ "$digest" =~ ^sha256:[0-9a-f]{64}$ ]]; then
    echo "::error::Could not read the digest of $image:$version"
    exit 1
  fi

  echo "Verifying $image@$digest"
  verify verify "${signer[@]}" "$image@$digest"
  for type in slsaprovenance1 cyclonedx; do
    verify verify-attestation --type "$type" "${signer[@]}" "$image@$digest"
  done

  images+=("$name $image@$digest")
  values+="$name:"$'\n'"  image:"$'\n'"    repository: $image"$'\n'"    digest: $digest"$'\n'
done

mkdir -p "$out"
printf '%s' "$values" >"$out/values.yaml"
printf '%s\n' "${images[@]}" >"$out/images.txt"
echo "All images of v$version were built by release.yml from commit $commit"
