#!/usr/bin/env bash
# Checks the variables of the "production" environment before anything uses them.
# A missing or mistyped one stops the run with its name. The strict forms also keep
# a value from smuggling other settings into the files made from it.
#
# Usage: AWS_REGION=... AWS_DEPLOY_ROLE_ARN=... APP_HOSTNAME=... \
#          ACM_CERTIFICATE_ARN=... bash .github/scripts/check-deploy-settings.sh
set -euo pipefail

failed=0
require() {
  local name="$1" pattern="$2" example="$3"
  if ! [[ "${!name:-}" =~ $pattern ]]; then
    echo "::error::The variable $name of the production environment must look like $example"
    failed=1
  fi
}

label='[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?'
require AWS_REGION '^[a-z]{2}-[a-z]+-[0-9]$' ap-southeast-1
require AWS_DEPLOY_ROLE_ARN '^arn:aws:iam::[0-9]{12}:role/[A-Za-z0-9+=,.@_-]+$' \
  'arn:aws:iam::123456789012:role/watch-shop-prod-github-deploy'
# At least three labels, such as shop.example.com: use a subdomain, in lower case.
require APP_HOSTNAME "^($label\.){2,}[a-z]{2,63}\$" shop.example.com
require ACM_CERTIFICATE_ARN '^arn:aws:acm:[a-z0-9-]+:[0-9]{12}:certificate/[0-9a-f-]{36}$' \
  'arn:aws:acm:ap-southeast-1:123456789012:certificate/00000000-0000-0000-0000-000000000000'

# The load balancer can only use a certificate of its own region and account.
if [ "$failed" = 0 ]; then
  IFS=: read -r _ _ _ region account _ <<<"$ACM_CERTIFICATE_ARN"
  IFS=: read -r _ _ _ _ role_account _ <<<"$AWS_DEPLOY_ROLE_ARN"
  if [ "$region" != "$AWS_REGION" ] || [ "$account" != "$role_account" ]; then
    echo "::error::ACM_CERTIFICATE_ARN must be a certificate of the same account as the role, in $AWS_REGION"
    failed=1
  fi
fi

exit "$failed"
