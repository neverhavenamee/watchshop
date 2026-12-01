#!/usr/bin/env bash
# Scans the temporary staging shop with OWASP ZAP and applies the gate.
#
#   bash .github/scripts/zap-scan.sh baseline <output directory>
#   bash .github/scripts/zap-scan.sh api      <output directory>
#
# "baseline" crawls the web pages and only looks at the answers. "api" reads
# apps/api/openapi.yaml and ATTACKS every operation, with a customer token, so it
# changes data. The target is therefore written here and cannot be passed in: it
# is the cluster made by staging-deploy.sh. Only scan systems you own.
#
# <output directory> must be an absolute path. It receives <mode>.html, .json and
# .log.
set -euo pipefail

mode="$1"
out="$2"
scripts="$(dirname "$0")"
repo="$scripts/../.."
image="$(awk '$1 == "FROM" { print $2 }' "$scripts/../tools/zap/Dockerfile")"
cluster=watchshop-staging
# The ingress, as seen from a container on the network of the cluster.
host="$cluster-control-plane"
target="http://$host:30080"
# The same ingress, as seen from this machine.
local_url=http://127.0.0.1:8088

case "$mode" in
  baseline) scan=(zap-baseline.py -t "$target") ;;
  api) scan=(zap-api-scan.py -t /zap/wrk/openapi.yaml -f openapi -O "$target") ;;
  *)
    echo "Unknown mode: $mode" >&2
    exit 2
    ;;
esac

mkdir -p "$out"
# The container runs as its own user and has to write the reports here.
chmod 0777 "$out"

# ZAP reads these two and adds the header to its requests. Empty means no header.
export ZAP_AUTH_HEADER_VALUE='' ZAP_AUTH_HEADER_SITE=''

if [ "$mode" = api ]; then
  cp "$repo/apps/api/openapi.yaml" "$out/openapi.yaml"
  chmod 0644 "$out/openapi.yaml"

  # A throwaway customer, so that routes behind the login are scanned too. The
  # password is sent on standard input and the token only in the environment.
  email="zap-$(openssl rand -hex 8)@example.com"
  password="$(openssl rand -hex 24)"
  post() {
    curl --fail --silent --show-error --max-time 20 \
      --header 'content-type: application/json' --data-binary @- "$local_url$1"
  }
  printf '{"email":"%s","password":"%s","firstName":"Zap","lastName":"Scan"}' \
    "$email" "$password" | post /api/auth/register >/dev/null
  token="$(printf '{"email":"%s","password":"%s"}' "$email" "$password" |
    post /api/auth/login |
    node -e 'process.stdout.write(JSON.parse(require("fs").readFileSync(0, "utf8")).token)')"
  if [ -n "${GITHUB_ACTIONS:-}" ]; then
    echo "::add-mask::$token"
  fi
  ZAP_AUTH_HEADER_VALUE="Bearer $token"
  ZAP_AUTH_HEADER_SITE="$host"
fi

started="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

# -silent stops ZAP from downloading newer add-ons, so that the pinned image is
# what runs. -I keeps warnings from deciding the exit code: the gate below reads
# the report instead. Any other exit code means the scan did not finish properly.
status=0
docker run --rm --network kind --cap-drop ALL --security-opt no-new-privileges \
  --env ZAP_AUTH_HEADER_VALUE --env ZAP_AUTH_HEADER_SITE \
  --volume "$out:/zap/wrk" "$image" "${scan[@]}" \
  -J "$mode.json" -r "$mode.html" -I -z -silent 2>&1 | tee "$out/$mode.log" || status=$?
if [ "$status" != 0 ]; then
  echo "::error::The ZAP $mode scan ended with exit code $status"
  exit 1
fi

# A scan that reached nothing reports nothing, which would look like a clean one.
count_from_log() {
  sed -nE "s/.*$1 ([0-9]+).*/\1/p" "$out/$mode.log" | head -n 1
}
if [ "$mode" = baseline ]; then
  urls="$(count_from_log 'Total of')"
  # The page itself and at least its script and style files.
  if [ "${urls:-0}" -lt 3 ]; then
    echo "::error::ZAP only found ${urls:-no} URLs"
    exit 1
  fi
else
  imported="$(count_from_log 'Number of Imported URLs:')"
  operations="$(grep -cE '^    (get|put|post|patch|delete):' "$repo/apps/api/openapi.yaml")"
  if [ "${imported:-0}" -lt "$operations" ]; then
    echo "::error::ZAP imported ${imported:-no} URLs for $operations operations"
    exit 1
  fi

  # Without a working token every protected route answers 401, and only the login
  # check would be scanned. The API log shows whether ZAP really got in.
  # The single quotes are meant: what is between them is JavaScript.
  # shellcheck disable=SC2016
  kubectl --context "kind-$cluster" -n watch-shop logs \
    --selector app.kubernetes.io/component=api --since-time "$started" --tail=-1 |
    node -e '
      const signedIn = require("fs").readFileSync(0, "utf8").split("\n").filter((line) => {
        try {
          const { req, res } = JSON.parse(line);
          return Boolean(req.headers.authorization) && res.statusCode === 200 &&
            /^\/api\/(orders|auth\/me)\/?(\?|$)/.test(req.url);
        } catch {
          return false;
        }
      }).length;
      console.log(`Signed-in requests of the scan that succeeded: ${signedIn} or more`);
      if (signedIn === 0) {
        console.log("::error::The API scan never got past the login");
        process.exit(1);
      }'
fi

node "$scripts/zap-gate.mjs" "$out/$mode.json" "$target" "$scripts/../zap-exceptions.json"
