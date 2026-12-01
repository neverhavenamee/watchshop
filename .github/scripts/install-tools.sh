#!/usr/bin/env bash
# Downloads kind, kubectl and Helm at fixed versions and checks each file against
# the SHA-256 written here. The runner has these tools too, but its versions change
# with the runner image.
#
# Usage: bash .github/scripts/install-tools.sh <directory>
#
# Linux amd64 only. Dependabot does not see these versions: to update one, change
# the version and take the checksum from the project's release page.
set -euo pipefail

directory="$1"
mkdir -p "$directory"
download="$(mktemp -d)"
trap 'rm -rf -- "${download:?}"' EXIT

# Nothing is made executable before its checksum matched.
fetch() {
  local url="$1" sha256="$2" file="$3"
  curl --fail --silent --show-error --location --retry 3 --output "$file" "$url"
  echo "$sha256  $file" | sha256sum --check --quiet -
}

# The same versions as the local cluster: see docs/kubernetes-local.md.
fetch https://github.com/kubernetes-sigs/kind/releases/download/v0.33.0/kind-linux-amd64 \
  aee6151561422756b764a4ae28e7f44cda5af5a9eead3cc9985112b1de8d8e0d "$download/kind"
fetch https://dl.k8s.io/release/v1.35.8/bin/linux/amd64/kubectl \
  874d5e72dbb819f43cff16bcd1e4f8bac5b7f2361fe1e55049b0a6c676fb0cbf "$download/kubectl"
fetch https://get.helm.sh/helm-v4.3.2-linux-amd64.tar.gz \
  d1c0278d46beab79582d7e50f5b3dc206944ba8e577cde618513fd07daa53983 "$download/helm.tar.gz"

tar -xzf "$download/helm.tar.gz" -C "$download" linux-amd64/helm
install -m 0755 "$download/kind" "$download/kubectl" "$download/linux-amd64/helm" "$directory"
