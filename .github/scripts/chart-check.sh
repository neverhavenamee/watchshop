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
for file in namespace postgres seed-job; do
  cp "$repo/deploy/kind/$file.yaml" "$rendered/kind-$file.yaml"
done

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
