#!/usr/bin/env bash
# Runs the ZAP baseline scan against the deployed shop and applies the gate. The
# baseline only follows links and looks at the answers: it does not attack. The
# active API scan stays in staging, where changing data does no harm.
#
# Usage: bash .github/scripts/zap-production.sh \
#          <host name> <load balancer address> <region> <output directory>
#
# <output directory> must be an absolute path. It receives production.html, .json
# and .log.
#
# The scan does not follow DNS: the host name is tied to the addresses of the load
# balancer that the cluster reported. So even when the name points elsewhere, no
# other system is scanned. Only scan systems you own.
set -euo pipefail

host="$1"
address="$2"
region="$3"
out="$4"
scripts="$(dirname "$0")"
image="$(awk '$1 == "FROM" { print $2 }' "$scripts/../tools/zap/Dockerfile")"
target="https://$host"

if ! [[ "$host" =~ ^[a-z0-9.-]+$ && "$region" =~ ^[a-z]{2}-[a-z]+-[0-9]$ &&
  "$address" =~ ^[A-Za-z0-9-]+\.$region\.elb\.amazonaws\.com$ ]]; then
  echo "::error::$address is not a load balancer of $region, or $host is not a host name"
  exit 1
fi
ip="$(getent ahostsv4 "$address" | awk 'NR == 1 { print $1 }')"
if ! [[ "$ip" =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]]; then
  echo "::error::Cannot resolve $address"
  exit 1
fi

mkdir -p "$out"
# The container runs as its own user and has to write the reports here.
chmod 0777 "$out"

# -silent stops ZAP from downloading newer add-ons, so that the pinned image is
# what runs. -I keeps warnings from deciding the exit code: the gate below reads
# the report instead. Any other exit code means the scan did not finish properly.
status=0
docker run --rm --add-host "$host:$ip" --cap-drop ALL --security-opt no-new-privileges \
  --volume "$out:/zap/wrk" "$image" zap-baseline.py -t "$target" \
  -J production.json -r production.html -I -z -silent 2>&1 | tee "$out/production.log" || status=$?
if [ "$status" != 0 ]; then
  echo "::error::The ZAP scan of production ended with exit code $status"
  exit 1
fi

# A scan that reached nothing reports nothing, which would look like a clean one.
# The page itself and at least its script and style files.
urls="$(sed -nE 's/.*Total of ([0-9]+).*/\1/p' "$out/production.log" | head -n 1)"
if [ "${urls:-0}" -lt 3 ]; then
  echo "::error::ZAP only found ${urls:-no} URLs"
  exit 1
fi

node "$scripts/zap-gate.mjs" "$out/production.json" "$target" "$scripts/../zap-exceptions.json"
