#!/usr/bin/env bash
# Checks the Helm chart and the local cluster manifests: lint, schema validation
# and a Trivy configuration scan of the rendered result.
#
# Usage: bash .github/scripts/chart-check.sh <repository directory> <output directory>
#
# The rendered manifests are what gets checked. Trivy can read a chart itself, but
# its report then silently leaves out some templates, such as the migration job.
set -euo pipefail

repo="$1"
out="$2"
scripts="$(dirname "$0")"
tool_image() { awk '$1 == "FROM" { print $2 }' "$scripts/../tools/$1/Dockerfile"; }
helm_image="$(tool_image helm)"
kubeconform_image="$(tool_image kubeconform)"
# The version of the local cluster, in deploy/kind/cluster.yaml.
kubernetes_version=1.35.8
rendered="$out/rendered"
mkdir -p "$rendered"

sandbox=(docker run --rm --cap-drop ALL --security-opt no-new-privileges
  --user "$(id -u):$(id -g)" --env HOME=/tmp)

# Helm needs neither a network nor a cluster here.
helm() {
  "${sandbox[@]}" --network none --volume "$repo:/repo:ro" "$helm_image" "$@"
}

helm lint --strict /repo/deploy/helm/watch-shop

helm template watch-shop /repo/deploy/helm/watch-shop --namespace watch-shop \
  >"$rendered/chart.yaml"
# Settings that are off by default must render too.
helm template watch-shop /repo/deploy/helm/watch-shop --namespace watch-shop \
  --set ingress.host=shop.example.com \
  --set "api.image.digest=sha256:$(printf '0%.0s' {1..64})" \
  >"$rendered/chart-options.yaml"
# As deployed to EKS. The deployment adds the images and the certificate.
helm template watch-shop /repo/deploy/helm/watch-shop --namespace watch-shop \
  --values /repo/deploy/eks/values.yaml --set ingress.host=shop.example.com \
  >"$rendered/chart-eks.yaml"
for file in namespace postgres seed-job; do
  cp "$repo/deploy/kind/$file.yaml" "$rendered/kind-$file.yaml"
done

# The NetworkPolicies for EKS name subnets of the network that Terraform builds.
# When they drift apart, nothing reaches the API, or the API not the database.
network="$(sed -n '/^variable "vpc_cidr"/,/^}/s/^ *default *= *"\([0-9]*\.[0-9]*\)\.0\.0\/16"$/\1/p' \
  "$repo/infra/terraform/envs/prod/variables.tf")"
if [ -z "$network" ]; then
  echo "::error::Could not read the default of vpc_cidr"
  exit 1
fi
expected="$(printf '%s\n' "$network".{0,1,48,49}.0/24 | sort)"
named="$(sed -nE 's/^ +cidr: (.+)$/\1/p' "$repo/deploy/eks/values.yaml" | sort)"
if [ "$named" != "$expected" ]; then
  echo "::error::deploy/eks/values.yaml must name the public and database subnets of $network.0.0/16"
  exit 1
fi

# The chart that Terraform installs for the application's secrets. Its objects are
# External Secrets' own types, which kubeconform has no schema for.
secrets_chart=/repo/infra/terraform/envs/prod-addons/charts/app-secrets
secrets_values=(--set region=ap-southeast-1 --set database.host=db.example.internal
  --set database.name=watchshop --set database.secretArn=example-secret
  --set database.ca=example-certificate --set jwtSecretName=example-jwt)
helm lint --strict "$secrets_chart" "${secrets_values[@]}"
secrets="$(helm template app-secrets "$secrets_chart" --namespace watch-shop "${secrets_values[@]}")"

# Each tool must get the string that makes it check the database's certificate.
# The migration tool accepts the API's string and then checks nothing.
require_ending() {
  if ! grep -A1 -E "^ +$1: >-$" <<<"$secrets" | grep -qE -- "\?$2\$"; then
    echo "::error::The connection string $1 does not end in ?$2"
    exit 1
  fi
}
require_ending DATABASE_URL 'sslmode=verify-full&sslrootcert=/etc/database-ca/ca\.pem'
require_ending MIGRATE_DATABASE_URL 'sslmode=require&sslaccept=strict&sslcert=/etc/database-ca/ca\.pem'
if ! grep -qE '^ +key: MIGRATE_DATABASE_URL$' "$rendered/chart-eks.yaml"; then
  echo "::error::On EKS the migration job must use MIGRATE_DATABASE_URL"
  exit 1
fi

# Trivy 0.76 passes every check for an object named only by generateName, so such
# an object would not really be scanned.
if grep -nE '^[[:space:]]*generateName:' "$rendered"/*.yaml; then
  echo "::error::Give every object a fixed name: Trivy does not check generateName objects"
  exit 1
fi

# A template that stopped producing an object would otherwise go unnoticed.
for kind in Deployment Service Job Ingress NetworkPolicy; do
  if ! grep -qx "kind: $kind" "$rendered/chart.yaml"; then
    echo "::error::The rendered chart has no $kind"
    exit 1
  fi
done

# Rejects unknown or mistyped fields. The schemas are downloaded, so this
# container needs the network. Nothing may be skipped.
summary="$("${sandbox[@]}" --volume "$rendered:/manifests:ro" "$kubeconform_image" \
  -strict -summary -kubernetes-version "$kubernetes_version" /manifests)" || {
  echo "$summary"
  exit 1
}
echo "$summary"
if ! grep -qE 'Summary: [1-9][0-9]* resources .*Invalid: 0, Errors: 0, Skipped: 0' <<<"$summary"; then
  echo "::error::kubeconform did not validate every resource"
  exit 1
fi

bash "$scripts/trivy.sh" k8s "$rendered" "$out/trivy"
