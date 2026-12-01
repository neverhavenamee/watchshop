#!/usr/bin/env bash
# Checks the format and the validity of every Terraform root module. It needs no
# AWS account and creates nothing.
#
# Usage: bash .github/scripts/terraform-check.sh <repository directory>
#
# Misconfigurations are checked by "trivy.sh repo". "validate" does not contact
# AWS, so it cannot tell whether AWS would accept a value.
set -euo pipefail

repo="$1"
image="$(awk '$1 == "FROM" { print $2 }' "$(dirname "$0")/../tools/terraform/Dockerfile")"

# The repository is mounted read-only and the container gets no environment, so it
# holds no credentials. It needs the network to download the providers.
docker run --rm --cap-drop ALL --security-opt no-new-privileges \
  --user "$(id -u):$(id -g)" --env HOME=/tmp --env TF_IN_AUTOMATION=1 \
  --volume "$repo:/repo:ro" --entrypoint sh "$image" -euc '
    cd /repo/infra/terraform

    # A new directory must be added here, or it would silently go unchecked.
    expected="bootstrap envs/prod envs/prod-addons"
    found="$(find . -name "*.tf" -not -path "*/.terraform/*" -exec dirname {} \; |
      sed "s|^\./||" | sort -u | tr "\n" " ")"
    if [ "$found" != "$expected " ]; then
      echo "::error::Expected Terraform in: $expected. Found: $found"
      exit 1
    fi

    terraform fmt -check -diff -recursive

    for root in $expected; do
      echo "--- $root"
      # Kept outside the repository. "readonly" fails when the lock file would
      # change, so only the locked providers, with the locked checksums, are used.
      export TF_DATA_DIR="/tmp/terraform/$root"
      terraform -chdir="$root" init -backend=false -input=false -lockfile=readonly -no-color
      terraform -chdir="$root" validate -no-color
    done
  '
