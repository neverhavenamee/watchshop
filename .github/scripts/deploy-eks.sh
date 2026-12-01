#!/usr/bin/env bash
# Installs the promoted images on EKS and checks the result. A version that does
# not start, or that fails the check, is replaced by the one that ran before.
#
# Usage: AWS_REGION=... AWS_DEPLOY_ROLE_ARN=... APP_HOSTNAME=... \
#          ACM_CERTIFICATE_ARN=... \
#          bash .github/scripts/deploy-eks.sh <directory from promote-to-ecr.sh>
#
# Needs kubectl, Helm 4 and a kubectl context called watch-shop-prod. A rollback
# does not undo database migrations: each migration must keep the previous version
# of the API working.
set -euo pipefail

promoted="$(cd "$1" && pwd)"
cd "$(dirname "$0")/../.."
scripts=.github/scripts
context=watch-shop-prod
namespace=watch-shop
release=watch-shop

bash "$scripts/check-deploy-settings.sh"

k() { kubectl --context "$context" --namespace "$namespace" "$@"; }
h() { helm --kube-context "$context" --namespace "$namespace" "$@"; }

# Made by infra/terraform/envs/prod-addons. Only their existence is asked for: the
# content of the Secret is never printed.
for object in secret/watch-shop-secrets configmap/watch-shop-database-ca; do
  if ! k get "$object" -o name >/dev/null; then
    echo "::error::Cannot find $object. Is infra/terraform/envs/prod-addons applied, and the ExternalSecret ready?"
    exit 1
  fi
done

# The revision to go back to, or nothing for a first installation.
previous=''
if history="$(h history "$release" -o json 2>&1)"; then
  previous="$(node -e '
    const revisions = JSON.parse(require("fs").readFileSync(0, "utf8"));
    const running = revisions.filter((entry) => entry.status === "deployed").pop();
    process.stdout.write(running ? String(running.revision) : "");' <<<"$history")"
elif ! grep -qF 'release: not found' <<<"$history"; then
  echo "::error::Cannot read the history of the release: $history"
  exit 1
fi
echo "Revision running now: ${previous:-none}"

# The two settings that differ between accounts. JSON is valid YAML, and the values
# were checked above.
host_values="$(mktemp)"
trap 'rm -f -- "${host_values:?}"' EXIT
printf '{"ingress":{"host":"%s","annotations":{"alb.ingress.kubernetes.io/certificate-arn":"%s"}}}\n' \
  "$APP_HOSTNAME" "$ACM_CERTIFICATE_ARN" >"$host_values"

# Runs the migration, then replaces the pods. When they do not become ready, Helm
# goes back on its own, and the old pods never stopped serving.
h upgrade --install "$release" deploy/helm/watch-shop --reset-values \
  --values deploy/eks/values.yaml --values "$promoted/values.yaml" --values "$host_values" \
  --wait --rollback-on-failure --timeout 10m

# From here Helm considers the release good, so going back is up to this script.
go_back() {
  if [ -z "$previous" ]; then
    echo "::error::This was the first installation, so there is nothing to go back to. It is still installed; remove it with: helm uninstall $release -n $namespace"
  elif h rollback "$release" "$previous" --wait --timeout 10m; then
    echo "::error::Rolled back to revision $previous. Database migrations were not undone."
  else
    echo "::error::The rollback to revision $previous FAILED. Look at the cluster now."
  fi
  exit 1
}

# Reads back what the cluster was told to run.
require_image() {
  local name="$1" expected running
  shift
  expected="$(awk -v name="$name" '$1 == name { print $2 }' "$promoted/images.txt")"
  running="$(k get "$@" \
    -o jsonpath='{range .items[*]}{.spec.template.spec.containers[*].image}{"\n"}{end}' | sort -u)"
  if [ -z "$expected" ] || [ "$running" != "$expected" ]; then
    echo "::error::Expected ${expected:-a digest} for $name, found: ${running:-nothing}"
    return 1
  fi
}
require_image api deployments -l app.kubernetes.io/component=api || go_back
require_image web deployments -l app.kubernetes.io/component=web || go_back
require_image migrate jobs -l app.kubernetes.io/component=migrate || go_back

# The controller writes the address here once it has made the load balancer.
address=''
deadline=$((SECONDS + ${ADDRESS_WAIT_SECONDS:-300}))
while [ -z "$address" ] && [ "$SECONDS" -lt "$deadline" ]; do
  address="$(k get ingress "$release" -o jsonpath='{.status.loadBalancer.ingress[0].hostname}')" || address=''
  [ -n "$address" ] || sleep "${CHECK_PAUSE_SECONDS:-5}"
done
# Only a load balancer of this region: the next scan is sent to this address.
if ! [[ "$address" =~ ^[A-Za-z0-9-]+\.$AWS_REGION\.elb\.amazonaws\.com$ ]]; then
  echo "::error::The Ingress has no load balancer of $AWS_REGION (found: ${address:-nothing}). See: kubectl -n $namespace describe ingress $release"
  go_back
fi
echo "Load balancer: $address"

bash "$scripts/check-production.sh" "$APP_HOSTNAME" "$address" || go_back

if [ -n "${GITHUB_OUTPUT:-}" ]; then
  echo "address=$address" >>"$GITHUB_OUTPUT"
fi
if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then
  {
    echo "### Deployed https://$APP_HOSTNAME"
    echo "DNS record needed: \`$APP_HOSTNAME\` CNAME \`$address\`"
  } >>"$GITHUB_STEP_SUMMARY"
fi
echo "Deployed. The DNS record of $APP_HOSTNAME must be a CNAME to $address"
