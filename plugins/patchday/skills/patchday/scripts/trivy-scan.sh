#!/usr/bin/env bash
# trivy-scan.sh — compact Trivy findings through the Trivy container (no local install).
#
#   trivy-scan.sh fs <dir> [--prod-only]        lockfiles/manifests under <dir>; dev deps
#                                               included unless --prod-only
#   trivy-scan.sh image <image-ref>...          OS packages + language packages in images
#
# Environment: TRIVY_IMAGE (default aquasec/trivy:0.70.0 — pin a digest in CI),
#              TRIVY_SEVERITY (default HIGH,CRITICAL), TRIVY_CACHE (default ~/.cache/trivy).
# Prints one line per distinct (package, installed, fixed) with the CVE ids, and only
# findings that HAVE a fixed version (--ignore-unfixed): this lists what a rebuild or a bump
# can fix today. Exit status: 0 clean, 1 findings, 2 usage/scan error.
#
# fs mode mounts ~/.m2 read-only and scans offline when ~/.m2 exists, so Maven parent BOMs
# resolve from the local repository instead of Maven Central (Central rate-limits Trivy).
# Run the project's dependency resolution first (for Maven: ./mvnw dependency:resolve).
# Scan a clean export (`git archive HEAD | tar -x -C <dir>`) rather than a checkout: build
# output, node_modules and nested worktrees otherwise add findings that do not ship.
set -uo pipefail
IMG="${TRIVY_IMAGE:-aquasec/trivy:0.70.0}"
SEV="${TRIVY_SEVERITY:-HIGH,CRITICAL}"
CACHE="${TRIVY_CACHE:-$HOME/.cache/trivy}"
mkdir -p "$CACHE"
MODE="${1:-}"; shift || true

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
summarize() { python3 "$HERE/trivy-summary.py"; }

case "$MODE" in
  fs)
    DIR="$(cd "${1:?usage: trivy-scan.sh fs <dir> [--prod-only]}" && pwd)"
    DEV="--include-dev-deps"; [[ "${2:-}" == "--prod-only" ]] && DEV=""
    M2=(); OFF=()
    [[ -d "$HOME/.m2" ]] && M2=(-v "$HOME/.m2:/root/.m2:ro") && OFF=(--offline-scan)
    echo "== fs $DIR (${DEV:-production dependencies only})"
    docker run --rm -v "$DIR:/src:ro" "${M2[@]}" -v "$CACHE:/root/.cache/trivy" "$IMG" \
      fs --scanners vuln $DEV "${OFF[@]}" --severity "$SEV" --ignore-unfixed \
      --skip-version-check --format json -q /src | summarize
    ;;
  image)
    [[ $# -gt 0 ]] || { echo "usage: trivy-scan.sh image <image-ref>..." >&2; exit 2; }
    rc=0
    for ref in "$@"; do
      echo "== image $ref"
      docker run --rm -v /var/run/docker.sock:/var/run/docker.sock \
        -v "$CACHE:/root/.cache/trivy" \
        ${DOCKER_CONFIG_MOUNT:+-v "$HOME/.docker/config.json:/root/.docker/config.json:ro"} \
        "$IMG" image --scanners vuln --severity "$SEV" --ignore-unfixed \
        --skip-version-check --format json -q "$ref" | summarize
      r=$?; [[ $r -gt $rc ]] && rc=$r
    done
    exit $rc
    ;;
  *) sed -n 2,8p "$0" >&2; exit 2 ;;
esac
