#!/usr/bin/env bash
# Tests for the patchday scripts. Each test builds a throwaway git repository in a temp dir,
# runs one script against it and asserts on observable output or repository state.
#   bash plugins/patchday/tests/run.sh
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPTS="$HERE/../skills/patchday/scripts"
TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
PASS=0; FAIL=0
ok()   { echo "ok   - $1"; PASS=$((PASS+1)); }
fail() { echo "FAIL - $1"; FAIL=$((FAIL+1)); }
expect() { # description, haystack, needle
  if grep -qF -- "$3" <<<"$2"; then ok "$1"; else fail "$1 (missing: $3)"; fi
}
reject() { # description, haystack, needle
  if grep -qF -- "$3" <<<"$2"; then fail "$1 (unexpected: $3)"; else ok "$1"; fi
}
newrepo() {
  local d="$TMP/$1"; mkdir -p "$d"; git -C "$d" init -q -b develop
  git -C "$d" config user.email t@example.test; git -C "$d" config user.name Test
  git -C "$d" config commit.gpgsign false
  echo "$d"
}

# --- reapply-pr-lines.py: two adjacent version bumps conflict; the second is replayed ----
R="$(newrepo reapply)"
cat >"$R/pom.xml" <<'EOF'
<properties>
    <alpha.version>1.0</alpha.version>
    <beta.version>2.0</beta.version>
</properties>
EOF
git -C "$R" add pom.xml && git -C "$R" commit -qm base
git -C "$R" checkout -qb bump-alpha && sed -i 's#<alpha.version>1.0#<alpha.version>1.1#' "$R/pom.xml" && git -C "$R" commit -qam alpha
git -C "$R" checkout -q develop && git -C "$R" checkout -qb bump-beta && sed -i 's#<beta.version>2.0#<beta.version>2.1#' "$R/pom.xml" && git -C "$R" commit -qam beta
git -C "$R" checkout -q develop && git -C "$R" merge -q --no-ff bump-alpha -m "merge alpha"
if git -C "$R" merge -q --no-ff bump-beta -m "merge beta" >/dev/null 2>&1; then
  fail "adjacent bumps should conflict (test setup)"
else
  out="$(cd "$R" && python3 "$SCRIPTS/reapply-pr-lines.py" bump-beta 2>&1)" && rc=0 || rc=$?
  [[ $rc -eq 0 ]] && ok "reapply exits 0 on a line-replacement conflict" || fail "reapply exit $rc: $out"
  body="$(cat "$R/pom.xml")"
  expect "reapply keeps our bump" "$body" "<alpha.version>1.1</alpha.version>"
  expect "reapply applies their bump" "$body" "<beta.version>2.1</beta.version>"
  reject "reapply leaves no conflict markers" "$body" "<<<<<<<"
  git -C "$R" commit -q --no-edit
  [[ "$(git -C "$R" log -1 --format=%P | wc -w)" -eq 2 ]] && ok "the resolved merge has two parents" || fail "merge parents"
fi

# --- reapply-pr-lines.py refuses a deletion and an unrelated addition in separate hunks -----
H="$(newrepo hunks)"
printf 'a=1\nkeep1\nkeep2\nkeep3\nkeep4\nb=2\nc=3\n' >"$H/conf.txt"
git -C "$H" add . && git -C "$H" commit -qm base
git -C "$H" checkout -qb theirs && printf 'keep1\nkeep2\nkeep3\nkeep4\nb=2\nc=3\nd=4\n' >"$H/conf.txt" && git -C "$H" commit -qam theirs
git -C "$H" checkout -q develop && printf 'a=10\nkeep1\nkeep2\nkeep3\nkeep4\nb=2\nc=30\n' >"$H/conf.txt" && git -C "$H" commit -qam ours
if git -C "$H" merge -q --no-ff theirs -m m >/dev/null 2>&1; then
  fail "cross-hunk case should conflict (test setup)"
else
  out="$(cd "$H" && python3 "$SCRIPTS/reapply-pr-lines.py" theirs 2>&1)" && rc=0 || rc=$?
  [[ $rc -eq 1 ]] && ok "reapply refuses unpaired hunks with exit 1" || fail "unpaired hunks exit $rc: $out"
  expect "reapply explains the unpaired hunks" "$out" "not a one-for-one line replacement in every hunk"
fi

# --- reapply-pr-lines.py refuses a lockfile conflict ----------------------------------------
L="$(newrepo lockfile)"
printf 'a: 1\n' >"$L/pnpm-lock.yaml"; git -C "$L" add . && git -C "$L" commit -qm base
git -C "$L" checkout -qb x && printf 'a: 2\n' >"$L/pnpm-lock.yaml" && git -C "$L" commit -qam x
git -C "$L" checkout -q develop && printf 'a: 3\n' >"$L/pnpm-lock.yaml" && git -C "$L" commit -qam y
git -C "$L" merge -q x >/dev/null 2>&1 || true
out="$(cd "$L" && python3 "$SCRIPTS/reapply-pr-lines.py" x 2>&1)" && rc=0 || rc=$?
[[ $rc -eq 1 ]] && ok "reapply refuses lockfiles with exit 1" || fail "lockfile exit $rc"
expect "reapply names the lockfile" "$out" "SKIP pnpm-lock.yaml"

# --- detect-stack.sh: ecosystems, image pinning styles, scanners, release usage --------------
D="$(newrepo stack)"
mkdir -p "$D/web" "$D/api" "$D/scripts" "$D/.github/workflows"
printf 'lockfileVersion: 9.0\n' >"$D/web/pnpm-lock.yaml"
printf 'version = 1\n' >"$D/api/uv.lock"
cat >"$D/Dockerfile" <<'EOF'
FROM node:24-alpine AS build
FROM build AS test
FROM gcr.io/distroless/nodejs24-debian13:nonroot@sha256:5fdb66b60fd1637afb585b529db7d4a3c58df77d6deecae93e6fb918844497fe
EOF
cat >"$D/compose.yaml" <<'EOF'
services:
  db:
    image: postgres:16
  proxy:
    image: "traefik:v3.8.2"
  app:
    image: ${IMAGE:-ghcr.io/x/app:1}
EOF
cat >"$D/.github/workflows/ci.yml" <<'EOF'
jobs:
  scan:
    steps:
      # pnpm audit is not run here (a comment must not count)
      - run: pnpm audit --prod --audit-level high
EOF
printf '#!/bin/sh\n# Usage: scripts/release.sh X.Y.Z [--check]\n' >"$D/scripts/release.sh"
printf '# Changelog\n\n## [Unreleased]\n' >"$D/CHANGELOG.md"
printf '# Agents\n' >"$D/AGENTS.md"
git -C "$D" add . && git -C "$D" commit -qm init && git -C "$D" tag v1.2.3
out="$("$SCRIPTS/detect-stack.sh" "$D")"
expect "detect lists the pnpm lockfile" "$out" "- web/pnpm-lock.yaml"
expect "detect lists the uv lockfile" "$out" "- api/uv.lock"
expect "detect classifies a floating line tag" "$out" '`postgres:16` | floating (version line)'
expect "detect classifies an exact tag" "$out" '`traefik:v3.8.2` | exact version (no digest)'
expect "detect classifies a digest pin" "$out" "| digest |"
expect "detect classifies a variable image" "$out" '| variable |'
reject "detect skips stage references" "$out" '`build`'
expect "detect finds the CI audit" "$out" "pnpm audit --prod --audit-level high"
reject "detect ignores commented scanner lines" "$out" "a comment must not count"
expect "detect prints the release usage" "$out" "Usage: scripts/release.sh X.Y.Z [--check]"
expect "detect reports the latest tag" "$out" "latest tag: v1.2.3"
expect "detect lists instruction files" "$out" "- AGENTS.md"
"$SCRIPTS/detect-stack.sh" "$TMP/does-not-exist" >/dev/null 2>&1 && fail "detect should fail on a missing dir" || ok "detect fails on a missing directory"

# --- trivy-summary.py: groups CVEs per package/fix and sets the exit status -----------------
cat >"$TMP/trivy.json" <<'EOF'
{"Metadata":{"OS":{"Family":"alpine","Name":"3.24.4"},"ImageConfig":{"created":"2026-11-23T00:00:00Z"}},
 "Results":[{"Target":"img (alpine 3.24.4)","Type":"alpine","Vulnerabilities":[
  {"PkgName":"libssl3","InstalledVersion":"3.5.9-r1","FixedVersion":"3.5.10-r0","Severity":"HIGH","VulnerabilityID":"CVE-1"},
  {"PkgName":"libssl3","InstalledVersion":"3.5.9-r1","FixedVersion":"3.5.10-r0","Severity":"CRITICAL","VulnerabilityID":"CVE-2"}]},
  {"Target":"clean","Type":"pnpm","Vulnerabilities":null}]}
EOF
out="$(python3 "$SCRIPTS/trivy-summary.py" <"$TMP/trivy.json")" && rc=0 || rc=$?
[[ $rc -eq 1 ]] && ok "summary exits 1 when findings exist" || fail "summary exit $rc"
expect "summary groups both CVEs on one line" "$out" "libssl3 3.5.9-r1 -> 3.5.10-r0  CRITICAL:CVE-2 HIGH:CVE-1"
expect "summary prints the base" "$out" "base: alpine 3.24.4  image created: 2026-11-23"
reject "summary omits targets without findings" "$out" "clean ["
out="$(echo '{"Results":[]}' | python3 "$SCRIPTS/trivy-summary.py")" && rc=0 || rc=$?
[[ $rc -eq 0 && -z "$out" ]] && ok "summary exits 0 and prints nothing when clean" || fail "clean summary rc=$rc out=$out"

echo "$PASS passed, $FAIL failed"
[[ $FAIL -eq 0 ]]
