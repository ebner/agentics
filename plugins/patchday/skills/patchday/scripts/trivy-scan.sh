#!/usr/bin/env bash
# trivy-scan.sh — compact Trivy findings through the Trivy container (no local install).
#
#   trivy-scan.sh fs <dir> [--prod-only]          lockfiles/manifests under <dir>; dev deps
#                                                 included unless --prod-only
#   trivy-scan.sh image [--local] <ref> [more]    OS packages + language packages in images
#
# Prints one line per distinct (package, installed, fixed) with its CVE ids, and only findings
# that HAVE a fixed version (--ignore-unfixed): what a rebuild or a bump can fix today.
# Exit status: 0 clean, 1 findings, 2 usage, pull, scan or report error.
#
# Environment:
#   TRIVY_IMAGE     scanner image; must be pinned by digest (default: Trivy 0.70.0). Trivy tags
#                   have been rewritten upstream, so a bare tag is refused.
#   TRIVY_SEVERITY  default HIGH,CRITICAL
#   TRIVY_CACHE     default ~/.cache/patchday-trivy (owned by you: the container runs as your uid)
#
# image mode pulls every ref first, so a floating tag is scanned as the registry serves it now,
# and prints the digest it scanned; --local skips the pull for images you just built. The host's
# Docker pulls (with the host's registry login) and exports a tarball with `docker save`; the
# scanner container reads only that tarball and never gets the Docker socket or credentials.
#
# fs mode mounts only ~/.m2/repository (never settings.xml) read-only and scans offline when it
# exists, so Maven parent BOMs resolve from the local repository instead of Maven Central (which
# rate-limits Trivy). Scan a clean export (`git archive HEAD | tar -x -C <dir>`): build output,
# node_modules and nested worktrees otherwise add findings that do not ship.
set -uo pipefail
IMG="${TRIVY_IMAGE:-aquasec/trivy:0.70.0@sha256:be1190afcb28352bfddc4ddeb71470835d16462af68d310f9f4bca710961a41e}"
SEV="${TRIVY_SEVERITY:-HIGH,CRITICAL}"
CACHE="${TRIVY_CACHE:-$HOME/.cache/patchday-trivy}"
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)" || exit 2
usage() { sed -n 4,6p "$0" >&2; exit 2; }

case "$IMG" in
  *@sha256:*) ;;
  *) echo "trivy-scan: TRIVY_IMAGE must be pinned by digest (name@sha256:...): $IMG" >&2; exit 2 ;;
esac
mkdir -p "$CACHE" || exit 2
# The scanner runs as the calling user; a cache that an earlier root run left behind cannot be
# written, and Trivy fails late with "permission denied". Say so up front.
if [[ ! -w "$CACHE" ]] || [[ -n "$(find "$CACHE" ! -user "$(id -u)" -print -quit 2>/dev/null)" ]]; then
  echo "trivy-scan: $CACHE (or something in it) is not owned by you; an earlier run as root" \
       "probably wrote it. Point TRIVY_CACHE at a fresh directory, or remove that one." >&2
  exit 2
fi
WORK="$(mktemp -d "${TMPDIR:-/tmp}/patchday-trivy.XXXXXX")" || { echo "trivy-scan: mktemp failed" >&2; exit 2; }
[[ -n "$WORK" && -d "$WORK" ]] || { echo "trivy-scan: no work directory" >&2; exit 2; }
trap 'rm -rf -- "$WORK"' EXIT

# The scanner runs as the calling user with only the cache and the scan input mounted.
DOCKER=(docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$CACHE:/cache")
COMMON=(--cache-dir /cache --scanners vuln --severity "$SEV" --ignore-unfixed --skip-version-check --format json -q)

# Writes the JSON report to a file and only then summarizes it: a failing container is an
# error (2), never "clean".
scan() { # report-name, command...
  local out="$WORK/$1.json"; shift
  if ! "$@" > "$out"; then
    echo "  scan failed (the scanner container exited non-zero)" >&2
    return 2
  fi
  python3 "$HERE/trivy-summary.py" < "$out"
}

MODE="${1:-}"; [[ $# -gt 0 ]] && shift
case "$MODE" in
  fs)
    [[ $# -ge 1 ]] || usage
    DIR="$(cd -- "$1" 2>/dev/null && pwd)" || { echo "trivy-scan: no such directory: $1" >&2; exit 2; }
    DEV=(--include-dev-deps); [[ "${2:-}" == "--prod-only" ]] && DEV=()
    M2=(); OFF=()
    if [[ -d "$HOME/.m2/repository" ]]; then
      M2=(-v "$HOME/.m2/repository:/tmp/.m2/repository:ro"); OFF=(--offline-scan)
    fi
    echo "== fs $DIR (${DEV[*]:-production dependencies only})"
    scan fs "${DOCKER[@]}" -v "$DIR:/src:ro" ${M2[@]+"${M2[@]}"} "$IMG" \
      fs "${COMMON[@]}" ${DEV[@]+"${DEV[@]}"} ${OFF[@]+"${OFF[@]}"} /src
    exit $?
    ;;
  image)
    LOCAL=0
    if [[ "${1:-}" == "--local" ]]; then LOCAL=1; shift; fi
    [[ $# -gt 0 ]] || usage
    rc=0; n=0
    for ref in "$@"; do
      n=$((n + 1))
      echo "== image $ref"
      if [[ $LOCAL -eq 0 ]] && ! docker pull -q -- "$ref" >/dev/null; then
        echo "  cannot pull $ref" >&2; rc=2; continue
      fi
      if ! digest="$(docker image inspect --format '{{if .RepoDigests}}{{index .RepoDigests 0}}{{else}}{{.Id}}{{end}}' -- "$ref" 2>/dev/null)"; then
        echo "  no local image $ref" >&2; rc=2; continue
      fi
      echo "  scanned: $digest"
      if ! docker save -o "$WORK/image-$n.tar" -- "$ref"; then
        echo "  docker save failed" >&2; rc=2; continue
      fi
      scan "image-$n" "${DOCKER[@]}" -v "$WORK:/in:ro" "$IMG" \
        image "${COMMON[@]}" --input "/in/image-$n.tar"
      r=$?; [[ $r -gt $rc ]] && rc=$r
      rm -f -- "$WORK/image-$n.tar"
    done
    exit $rc
    ;;
  *) usage ;;
esac
