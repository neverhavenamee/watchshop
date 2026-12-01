#!/usr/bin/env bash
# Checks the deployed shop through its load balancer. It only reads: no account and
# no order is created, unlike the smoke test of staging.
#
# Usage: bash .github/scripts/check-production.sh <host name> <load balancer address>
#
# The requests go to the load balancer, but ask for <host name> and require a valid
# certificate for it. So the check does not wait for DNS, and cannot be answered
# by whatever the name points to today.
#
# CHECK_WAIT_SECONDS (default 600) is how long a new load balancer may take.
# CHECK_HTTPS_PORT and CHECK_HTTP_PORT exist for testing this script.
set -euo pipefail

host="$1"
address="$2"
wait_seconds="${CHECK_WAIT_SECONDS:-600}"

work="$(mktemp -d)"
trap 'rm -rf -- "${work:?}"' EXIT

# Prints the status code, or 000 when there is no answer. Headers and body are kept
# in files. Redirects are not followed.
fetch() {
  : >"$work/headers"
  : >"$work/body"
  curl --silent --show-error --max-time 15 \
    --connect-to "$host:443:$address:${CHECK_HTTPS_PORT:-443}" \
    --connect-to "$host:80:$address:${CHECK_HTTP_PORT:-80}" \
    --dump-header "$work/headers" --output "$work/body" --write-out '%{http_code}' \
    "$1" 2>"$work/error" || true
}

fail() {
  echo "::error::Production check failed: $*"
  exit 1
}

expect() {
  local status
  status="$(fetch "$1")"
  [ "$status" = "$2" ] || fail "$1 answered $status instead of $2 $(head -c 300 "$work/error")"
}

has_header() {
  grep -qiE "^$1:" "$work/headers"
}

# Only this part is retried: a new load balancer needs minutes. Several successes in
# a row are required, because it has two zones.
deadline=$((SECONDS + wait_seconds))
successes=0
while [ "$successes" -lt 5 ]; do
  status="$(fetch "https://$host/api/health/ready")"
  if [ "$status" = 200 ]; then
    successes=$((successes + 1))
  else
    successes=0
    if [ "$SECONDS" -ge "$deadline" ]; then
      fail "not ready after ${wait_seconds}s: status $status $(head -c 300 "$work/error")"
    fi
  fi
  [ "$successes" -ge 5 ] || sleep "${CHECK_PAUSE_SECONDS:-5}"
done
echo "ok   the API is ready, with a valid certificate for $host"

expect "https://$host/" 200
grep -qF '<div id="root">' "$work/body" || fail "/ is not the web page of the shop"
has_header content-security-policy || fail "/ has no Content-Security-Policy header"
# The web server does not send it, so this shows the load balancer's setting works.
has_header strict-transport-security || fail "/ has no Strict-Transport-Security header"
echo "ok   the web page is served with its security headers"

expect "https://$host/api/products" 200
grep -qF '"items":[' "$work/body" || fail "/api/products is not the catalog"
echo "ok   the catalog can be read from the database"

expect "https://$host/api/orders" 401
echo "ok   orders need a token"

expect "http://$host/" 301
grep -qiE "^location: https://$host(:443)?/" "$work/headers" ||
  fail "HTTP does not redirect to https://$host/"
echo "ok   HTTP is redirected to HTTPS"
