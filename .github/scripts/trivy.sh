#!/usr/bin/env bash
# Scans the repository (dependencies, Dockerfiles and Terraform) or a saved image,
# or lists what a saved image contains.
#
#   bash .github/scripts/trivy.sh repo  <repository directory> <output directory>
#   bash .github/scripts/trivy.sh image <image.tar>            <output directory>
#   bash .github/scripts/trivy.sh sbom  <image.tar>            <output directory>
#   bash .github/scripts/trivy.sh k8s   <manifest directory>   <output directory>
#
# <output directory>/trivy.sarif lists every HIGH and CRITICAL finding. The script
# fails only for those that can be fixed: a vulnerability with a patched version,
# or any misconfiguration. See docs/security-policy.md. "sbom" writes
# <output directory>/sbom.cdx.json (CycloneDX) and has no gate.
#
# The scanner gets no Docker socket (which would amount to control of the machine)
# and no environment variables or tokens. Images are handed to it as files.
set -euo pipefail

mode="$1"
target="$2"
out="$3"
root="$(dirname "$0")/../.."
image="$(awk '$1 == "FROM" { print $2 }' "$(dirname "$0")/../tools/trivy/Dockerfile")"
cache="${TRIVY_CACHE_DIR:-${RUNNER_TEMP:-/tmp}/trivy-cache}"
mkdir -p "$out" "$cache"

mounts=(--volume "$cache:/cache" --volume "$out:/out")
common=(--cache-dir /cache --severity "HIGH,CRITICAL" --skip-version-check --disable-telemetry)

# Exceptions must say why and until when. Trivy itself requires neither, and its
# plain .trivyignore format cannot express them.
if [ -f "$root/.trivyignore" ]; then
  echo "::error::Use .trivyignore.yaml, which records a reason and an expiry date"
  exit 1
fi
if [ -f "$root/.trivyignore.yaml" ]; then
  count() { grep -cE "$1" "$root/.trivyignore.yaml" || true; }
  ids="$(count '^ *- +id:')"
  if [ "$ids" != "$(count '^ +statement: *[^ ]')" ] ||
    [ "$ids" != "$(count '^ +expired_at: *[0-9]{4}-[0-9]{2}-[0-9]{2} *$')" ]; then
    echo "::error::Every entry in .trivyignore.yaml needs id, statement and expired_at"
    exit 1
  fi
  mounts+=(--volume "$root/.trivyignore.yaml:/ignore/.trivyignore.yaml:ro")
  common+=(--ignorefile /ignore/.trivyignore.yaml)
fi

case "$mode" in
  repo)
    mounts+=(--volume "$target:/repo:ro")
    # Development dependencies are included because they run in CI. The tool
    # Dockerfiles are never built, so their settings do not matter.
    scan=(fs --scanners "vuln,misconfig" --include-dev-deps
      --skip-dirs "**/node_modules" --skip-dirs "**/.terraform"
      --skip-dirs ".github/tools" /repo)
    expected=(apps/api/package-lock.json apps/web/package-lock.json
      apps/api/Dockerfile apps/web/Dockerfile
      infra/terraform/bootstrap infra/terraform/envs/prod
      infra/terraform/envs/prod-addons)
    ;;
  image)
    mounts+=(--volume "$target:/image.tar:ro")
    scan=(image --scanners vuln --input /image.tar)
    expected=()
    ;;
  sbom)
    mounts+=(--volume "$target:/image.tar:ro")
    ;;
  k8s)
    mounts+=(--volume "$target:/repo:ro")
    scan=(fs --scanners misconfig /repo)
    # Every manifest in the directory has to appear in the report.
    expected=()
    for file in "$target"/*.yaml; do expected+=("$(basename "$file")"); done
    ;;
  *)
    echo "Unknown mode: $mode" >&2
    exit 2
    ;;
esac

trivy() {
  docker run --rm --cap-drop ALL --security-opt no-new-privileges \
    --user "$(id -u):$(id -g)" --env HOME=/tmp "${mounts[@]}" "$image" "$@"
}

if [ "$mode" = sbom ]; then
  trivy image --cache-dir /cache --skip-version-check --disable-telemetry \
    --input /image.tar --format cyclonedx --output /out/sbom.cdx.json
  # An empty list would be signed and published as if it were the truth.
  if ! grep -qF 'pkg:apk/' "$out/sbom.cdx.json"; then
    echo "::error::The SBOM does not list the operating system packages of the image"
    exit 1
  fi
  exit 0
fi

trivy "${scan[0]}" "${common[@]}" "${scan[@]:1}" --format json --output /out/trivy.json

# A scan that looked at nothing finds nothing and would pass. Check that what has
# to be scanned really was.
for file in "${expected[@]}"; do
  if ! grep -qF "\"Target\": \"$file\"" "$out/trivy.json"; then
    echo "::error::Trivy did not scan $file"
    exit 1
  fi
done
if [ "$mode" = image ] && ! grep -qF '"Class": "os-pkgs"' "$out/trivy.json"; then
  echo "::error::Trivy did not read the operating system packages of the image"
  exit 1
fi

trivy convert --cache-dir /cache --format sarif --output /out/trivy.sarif /out/trivy.json

# The gate: vulnerabilities without a patched version are reported, not blocking.
trivy "${scan[0]}" "${common[@]}" "${scan[@]:1}" \
  --ignore-unfixed --show-suppressed --exit-code 1 --format table
