#!/usr/bin/env bash
# Creates a throwaway kind cluster and installs a verified release in it, the same
# way as docs/kubernetes-local.md, but with every image pinned by digest.
#
# Usage: bash .github/scripts/staging-deploy.sh <directory from verify-release.sh>
#
# Needs docker, kind, kubectl and Helm 4. The cluster is called watchshop-staging;
# an existing cluster is never reused, so a learning cluster is not touched. It
# uses port 8088 like the local one, so only one of the two can run at a time.
set -euo pipefail

verified="$(cd "$1" && pwd)"
cd "$(dirname "$0")/../.."
cluster=watchshop-staging
context="kind-$cluster"

image_of() {
  awk -v name="$1" '$1 == name { print $2 }' "$verified/images.txt"
}
for name in api migrate web; do
  if ! [[ "$(image_of "$name")" =~ @sha256:[0-9a-f]{64}$ ]]; then
    echo "::error::$verified/images.txt has no digest for $name"
    exit 1
  fi
done

k() { kubectl --context "$context" "$@"; }

# Fails when the cluster already exists. It also makes it the current context,
# which create-secrets.sh relies on.
kind create cluster --name "$cluster" --config deploy/kind/cluster.yaml --wait 3m
if [ "$(kubectl config current-context)" != "$context" ]; then
  echo "::error::The current context is not $context"
  exit 1
fi

# The same chart version as in docs/kubernetes-local.md.
helm --kube-context "$context" upgrade --install traefik traefik \
  --repo https://traefik.github.io/charts --version 42.4.1 \
  --namespace traefik --create-namespace \
  --values deploy/kind/traefik-values.yaml --skip-crds --wait --timeout 5m

k apply -f deploy/kind/namespace.yaml
bash deploy/kind/create-secrets.sh
k apply -f deploy/kind/postgres.yaml
k -n watch-shop rollout status statefulset/postgres --timeout=4m

# The only setting that differs from the chart's defaults. With the normal limit of
# 10, ZAP would mostly get "429 Too Many Requests" from the register and login
# routes and barely test them. 1000 is the highest value the API accepts. The limit
# itself is covered by the API tests.
helm --kube-context "$context" upgrade --install watch-shop deploy/helm/watch-shop \
  --namespace watch-shop --reset-values --values "$verified/values.yaml" \
  --set api.config.authRateLimit=1000 \
  --wait --rollback-on-failure --timeout 5m

# The seed manifest names an image by tag. Here it gets the verified digest, and
# the replacement is checked because a changed manifest could silently skip it.
migrate="$(image_of migrate)"
seed="$(sed -E "s|^( +image: ).*|\1$migrate|" deploy/kind/seed-job.yaml)"
if [ "$(grep -cE '^ +image: ' <<<"$seed")" != 1 ] || ! grep -qF "image: $migrate" <<<"$seed"; then
  echo "::error::Could not set the image of the seed job"
  exit 1
fi
k apply -f - <<<"$seed"
k -n watch-shop wait --for=condition=Complete job/watch-shop-seed --timeout=3m

# Reads back what the cluster was told to run. This catches a chart that ignores
# the digest and falls back to a tag.
require_image() {
  local expected="$1" running
  shift
  running="$(k -n watch-shop get "$@" \
    -o jsonpath='{range .items[*]}{.spec.containers[*].image}{"\n"}{end}' | sort -u)"
  if [ "$running" != "$expected" ]; then
    echo "::error::Expected only $expected for $*, found: ${running:-nothing}"
    exit 1
  fi
}
require_image "$(image_of api)" pods -l app.kubernetes.io/component=api
require_image "$(image_of web)" pods -l app.kubernetes.io/component=web
running="$(k -n watch-shop get job watch-shop-migrate \
  -o jsonpath='{.spec.template.spec.containers[*].image}')"
if [ "$running" != "$migrate" ]; then
  echo "::error::The migration job ran $running instead of $migrate"
  exit 1
fi

k -n watch-shop get pods
echo "The verified release is running in the cluster $cluster"
