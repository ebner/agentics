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
{"SchemaVersion":2,"Metadata":{"OS":{"Family":"alpine","Name":"3.24.4"},"ImageConfig":{"created":"2026-11-23T00:00:00Z"}},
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
out="$(echo '{"SchemaVersion":2,"Results":[]}' | python3 "$SCRIPTS/trivy-summary.py")" && rc=0 || rc=$?
[[ $rc -eq 0 && -z "$out" ]] && ok "summary exits 0 and prints nothing when clean" || fail "clean summary rc=$rc out=$out"

for bad in '{}' '[]' 'not json' '{"SchemaVersion":2,"Results":[{"Target":"x","Vulnerabilities":[{"InstalledVersion":"1","VulnerabilityID":"C","Severity":"HIGH"}]}]}' '{"SchemaVersion":2,"Results":"x"}'; do
  python3 "$SCRIPTS/trivy-summary.py" <<<"$bad" >/dev/null 2>&1 && rc=0 || rc=$?
  [[ $rc -eq 2 ]] && ok "summary exits 2 on a malformed report: ${bad:0:30}" || fail "malformed report exit $rc: ${bad:0:30}"
done
out="$(echo '{"SchemaVersion":2,"Results":null}' | python3 "$SCRIPTS/trivy-summary.py")" && rc=0 || rc=$?
[[ $rc -eq 0 ]] && ok "summary treats Results:null as an empty report" || fail "Results null exit $rc"
out="$(echo '{"SchemaVersion":2,"Metadata":{"OS":{"Family":"debian","Name":"13"},"ImageConfig":{"created":null}},"Results":[]}' | python3 "$SCRIPTS/trivy-summary.py")" && rc=0 || rc=$?
[[ $rc -eq 0 ]] && ok "summary treats a null image date as missing" || fail "created null exit $rc"
expect "summary prints an unknown image date" "$out" "base: debian 13  image created: ?"
for bad in '{"SchemaVersion":2,"Metadata":{"OS":"alpine"},"Results":[]}' '{"SchemaVersion":2,"Results":[{"Target":"x","Vulnerabilities":[{"PkgName":null,"InstalledVersion":"1","VulnerabilityID":"C","Severity":"HIGH"}]}]}'; do
  python3 "$SCRIPTS/trivy-summary.py" <<<"$bad" >/dev/null 2>&1 && rc=0 || rc=$?
  [[ $rc -eq 2 ]] && ok "summary exits 2 on a wrongly typed field: ${bad:0:45}" || fail "wrong type exit $rc: ${bad:0:45}"
done

# --- reapply-pr-lines.py regressions (review of PR #6) -------------------------------------
# A bump of foo must never land on other-foo (whole-line match, not suffix).
R2="$(newrepo suffix)"
printf 'other-foo==1\nfoo==1\n' >"$R2/req.txt"; git -C "$R2" add . && git -C "$R2" commit -qm base
git -C "$R2" checkout -qb pr && sed -i.bak 's/^foo==1$/foo==2/' "$R2/req.txt" && rm "$R2/req.txt.bak" && git -C "$R2" commit -qam pr
git -C "$R2" checkout -q develop && sed -i.bak 's/^foo==1$/foo==3/' "$R2/req.txt" && rm "$R2/req.txt.bak" && git -C "$R2" commit -qam ours
git -C "$R2" merge -q --no-ff pr -m m >/dev/null 2>&1 || true
before="$(git -C "$R2" ls-files -u | wc -l)"
(cd "$R2" && python3 "$SCRIPTS/reapply-pr-lines.py" pr >/dev/null 2>&1) && rc=0 || rc=$?
[[ $rc -eq 1 ]] && ok "reapply refuses when the old line is gone on our side" || fail "suffix case exit $rc"
expect "reapply leaves other-foo untouched" "$(cat "$R2/req.txt")" "other-foo==1"
[[ "$(git -C "$R2" ls-files -u | wc -l)" -eq "$before" && "$before" -gt 0 ]] && ok "a refused file stays unmerged in the index" || fail "refused file was staged"

# Two identical lines in the base: never guess which one the PR meant.
R3="$(newrepo dup)"
printf '<a>\n  <version>1.0</version>\n</a>\n<g>\n  <version>1.0</version>\n</g>\n' >"$R3/pom.xml"; git -C "$R3" add . && git -C "$R3" commit -qm base
git -C "$R3" checkout -qb pr && printf '<a>\n  <version>1.1</version>\n</a>\n<g>\n  <version>1.0</version>\n</g>\n' >"$R3/pom.xml" && git -C "$R3" commit -qam pr
git -C "$R3" checkout -q develop && printf '<a>\n  <version>1.2</version>\n</a>\n<g>\n  <version>1.0</version>\n</g>\n' >"$R3/pom.xml" && git -C "$R3" commit -qam ours
git -C "$R3" merge -q --no-ff pr -m m >/dev/null 2>&1 || true
(cd "$R3" && python3 "$SCRIPTS/reapply-pr-lines.py" pr >/dev/null 2>&1) && rc=0 || rc=$?
[[ $rc -eq 1 ]] && ok "reapply refuses an ambiguous (duplicated) base line" || fail "duplicate-line case exit $rc"
reject "reapply never rewrites the other duplicate" "$(git -C "$R3" show :0:pom.xml 2>/dev/null)" "1.1"

# CRLF files keep their line endings; a path with a space is one path.
R4="$(newrepo crlf)"
mkdir -p "$R4/my app"; printf 'a=1\r\nb=1\r\n' >"$R4/my app/conf.txt"; git -C "$R4" add . && git -C "$R4" commit -qm base
git -C "$R4" checkout -qb pr && printf 'a=1\r\nb=2\r\n' >"$R4/my app/conf.txt" && git -C "$R4" commit -qam pr
git -C "$R4" checkout -q develop && printf 'a=2\r\nb=1\r\n' >"$R4/my app/conf.txt" && git -C "$R4" commit -qam ours
git -C "$R4" merge -q --no-ff pr -m m >/dev/null 2>&1 || true
out="$(cd "$R4" && python3 "$SCRIPTS/reapply-pr-lines.py" pr 2>&1)" && rc=0 || rc=$?
[[ $rc -eq 0 ]] && ok "reapply handles a path with a space" || fail "space path exit $rc: $out"
[[ "$(od -An -c "$R4/my app/conf.txt" | tr -d ' \n')" == 'a=2\r\nb=2\r\n' ]] && ok "reapply keeps CRLF line endings" || fail "CRLF lost: $(od -An -c "$R4/my app/conf.txt")"
expect "reapply reports the number of lines it applied" "$out" "1 line(s) re-applied"

# Cherry-pick onto a release branch: only the PR's own edit, not the integration branch's.
R5="$(newrepo pick)"
printf '<version>1.0.0</version>\n<lib.version>1.0</lib.version>\n<other.version>1</other.version>\n' >"$R5/pom.xml"; git -C "$R5" add . && git -C "$R5" commit -qm base && git -C "$R5" tag v1.0.0
printf '<version>1.1.0-SNAPSHOT</version>\n<lib.version>1.0</lib.version>\n<other.version>1</other.version>\n' >"$R5/pom.xml" && git -C "$R5" commit -qam snapshot
git -C "$R5" checkout -qb pr && sed -i.bak 's#<lib.version>1.0#<lib.version>1.1#' "$R5/pom.xml" && rm "$R5/pom.xml.bak" && git -C "$R5" commit -qam bump
git -C "$R5" checkout -qb hotfix v1.0.0 && sed -i.bak 's#<other.version>1#<other.version>2#' "$R5/pom.xml" && rm "$R5/pom.xml.bak" && git -C "$R5" commit -qam hot
git -C "$R5" cherry-pick pr >/dev/null 2>&1 || true
(cd "$R5" && python3 "$SCRIPTS/reapply-pr-lines.py" pr >/dev/null 2>&1) && rc=0 || rc=$?
[[ $rc -eq 0 ]] && ok "reapply resolves a cherry-pick conflict" || fail "cherry-pick exit $rc"
body="$(cat "$R5/pom.xml")"
expect "a cherry-pick keeps the hotfix's own edit" "$body" "<other.version>2</other.version>"
expect "a cherry-pick replays the PR's edit" "$body" "<lib.version>1.1</lib.version>"
expect "a cherry-pick keeps the release version" "$body" "<version>1.0.0</version>"
reject "a cherry-pick never imports the integration branch's snapshot" "$body" "SNAPSHOT"

# --- detect-stack.sh regressions -------------------------------------------------------------
D2="$(newrepo stack2)"
git -C "$D2" remote add origin https://someone:s3cr3t-token@example.test/org/repo.git
printf 'from alpine:3.20 AS alpine-build\nFROM Build AS final\nFROM --platform=linux/amd64 node:24 AS Build\n' >"$D2/Dockerfile"
printf 'services:\n  db:\n    image: postgres:16   \r\n' >"$D2/compose.yaml"
git -C "$D2" add . && git -C "$D2" commit -qm init && git -C "$D2" tag v1.0.0 && git -C "$D2" checkout -qb develop2 && git -C "$D2" commit -q --allow-empty -m dev
git -C "$D2" checkout -q develop && git -C "$D2" commit -q --allow-empty -m rel && git -C "$D2" tag v1.1.0 && git -C "$D2" checkout -q develop2
git -C "$D2" tag v1.1.0-rc1 v1.0.0 && git -C "$D2" tag v1.2.0-rc1 v1.1.0
out="$("$SCRIPTS/detect-stack.sh" "$D2")"
reject "detect redacts credentials in remote URLs" "$out" "s3cr3t"
expect "detect parses a lowercase from" "$out" '`alpine:3.20`'
expect "detect lists an image named like a stage prefix" "$out" '| Dockerfile | `alpine:3.20` | floating (version line) |'
reject "detect skips a capitalised stage reference" "$out" '`Build`'
expect "detect trims compose values" "$out" '| compose.yaml | `postgres:16` |'
expect "detect reports the newest tag, not only the reachable one" "$out" "latest tag: v1.1.0"
reject "detect skips a newer pre-release tag" "$out" "latest tag: v1.2.0-rc1"
reject "detect does not rank a release candidate above its release" "$out" "latest tag: v1.1.0-rc1"
expect "detect names the reachable tag when it differs" "$out" "latest tag reachable from HEAD: v1.0.0"

# --- squash repositories: one commit per PR via merge --squash and via git apply --3way -------
Q="$(newrepo squash)"
printf '<properties>\n  <alpha.version>1.0</alpha.version>\n  <beta.version>2.0</beta.version>\n  <x/>\n  <y/>\n  <z/>\n  <gamma.version>3.0</gamma.version>\n</properties>\n' >"$Q/pom.xml"
git -C "$Q" add pom.xml && git -C "$Q" commit -qm base && git -C "$Q" tag v1.0.0
git -C "$Q" checkout -qb pr-alpha && sed -i 's#<alpha.version>1.0#<alpha.version>1.1#' "$Q/pom.xml" && git -C "$Q" commit -qam alpha
git -C "$Q" checkout -q develop && git -C "$Q" checkout -qb pr-beta && sed -i 's#<beta.version>2.0#<beta.version>2.1#' "$Q/pom.xml" && git -C "$Q" commit -qam beta
sed -i 's#<gamma.version>3.0#<gamma.version>3.1#' "$Q/pom.xml" && git -C "$Q" commit -qam gamma && echo notes >"$Q/NOTES" && git -C "$Q" add NOTES && git -C "$Q" commit -qm notes
git -C "$Q" checkout -q develop && echo work >"$Q/work" && git -C "$Q" add work && git -C "$Q" commit -qm "unreleased work"
git -C "$Q" checkout -qb sweep develop
git -C "$Q" merge -q --squash pr-alpha >/dev/null 2>&1 && git -C "$Q" commit -qm "alpha (#1)"
if git -C "$Q" merge -q --squash pr-beta >/dev/null 2>&1; then fail "adjacent squash bumps should conflict (test setup)"; else
  (cd "$Q" && python3 "$SCRIPTS/reapply-pr-lines.py" pr-beta >/dev/null 2>&1) && rc=0 || rc=$?
  [[ $rc -eq 0 ]] && ok "reapply resolves a git merge --squash conflict" || fail "reapply after merge --squash exit $rc"
  git -C "$Q" add -A && git -C "$Q" commit -qm "beta (#2)"
  expect "squash path keeps both bumps" "$(cat "$Q/pom.xml")" "<beta.version>2.1</beta.version>"
  expect "squash path keeps the earlier bump" "$(cat "$Q/pom.xml")" "<alpha.version>1.1</alpha.version>"
  [[ "$(git -C "$Q" rev-list --count develop..sweep)" == 2 && "$(git -C "$Q" rev-list --merges develop..sweep | wc -l | tr -d ' ')" == 0 ]] \
    && ok "squash path makes one non-merge commit per PR" || fail "squash path history: $(git -C "$Q" log --oneline develop..sweep)"
fi
git -C "$Q" checkout -qb hotfix v1.0.0 && sed -i 's#<alpha.version>1.0#<alpha.version>1.1#' "$Q/pom.xml" && git -C "$Q" commit -qam "alpha (#1)"
MB="$(git -C "$Q" merge-base develop pr-beta)"
if (cd "$Q" && git diff --binary "$MB" pr-beta | git apply --3way >/dev/null 2>&1); then fail "hotfix apply should conflict (test setup)"; else
  (cd "$Q" && python3 "$SCRIPTS/reapply-pr-lines.py" pr-beta --base "$MB" >/dev/null 2>&1) && rc=0 || rc=$?
  [[ $rc -eq 0 ]] && ok "reapply resolves a git apply --3way conflict with --base" || fail "reapply after apply --3way exit $rc"
  git -C "$Q" add -A && git -C "$Q" commit -qm "beta (#2)"
  out="$(cat "$Q/pom.xml")"
  expect "hotfix apply keeps the PR's first commit" "$out" "<beta.version>2.1</beta.version>"
  expect "hotfix apply keeps the PR's later commit in the same file" "$out" "<gamma.version>3.1</gamma.version>"
  [[ -f "$Q/NOTES" ]] && ok "hotfix apply keeps the PR's later commit in another file" || fail "hotfix apply lost NOTES"
  [[ ! -f "$Q/work" ]] && ok "hotfix apply brings in no unreleased integration-branch work" || fail "hotfix apply dragged in unreleased work"
fi

# --- trivy-scan.sh with a stubbed docker -------------------------------------------------
STUB="$TMP/stub"; mkdir -p "$STUB"; LOG="$TMP/docker.log"
cat >"$STUB/docker" <<'EOF'
#!/usr/bin/env bash
echo "docker $*" >>"$DOCKER_LOG"
case "$1" in
  pull) exit "${PULL_RC:-0}" ;;
  image) echo "repo@sha256:feed" ;;
  save) while [[ $# -gt 0 ]]; do [[ "$1" == -o ]] && { : >"$2"; break; }; shift; done ;;
  run) [[ -n "${RUN_FAIL:-}" ]] && exit 3; echo '{"SchemaVersion":2,"Results":[]}' ;;
esac
EOF
chmod +x "$STUB/docker"
export DOCKER_LOG="$LOG"
TS="$SCRIPTS/trivy-scan.sh"
TRIVY_IMAGE=aquasec/trivy:latest PATH="$STUB:$PATH" TRIVY_CACHE="$TMP/cache" "$TS" image x:1 >/dev/null 2>&1 && rc=0 || rc=$?
[[ $rc -eq 2 ]] && ok "trivy-scan refuses a scanner image without a digest" || fail "unpinned scanner exit $rc"
: >"$LOG"; TMPDIR="$TMP/does-not-exist" PATH="$STUB:$PATH" TRIVY_CACHE="$TMP/cache" "$TS" image x:1 >/dev/null 2>&1 && rc=0 || rc=$?
[[ $rc -eq 2 ]] && ok "trivy-scan stops when mktemp fails" || fail "mktemp failure exit $rc"
reject "trivy-scan writes nothing when mktemp fails" "$(cat "$LOG")" "save"
: >"$LOG"; PATH="$STUB:$PATH" TRIVY_CACHE="$TMP/cache" "$TS" image postgres:16 >"$TMP/ts.out" 2>&1 && rc=0 || rc=$?
[[ $rc -eq 0 ]] && ok "trivy-scan image exits 0 on a clean report" || fail "clean image exit $rc: $(cat "$TMP/ts.out")"
expect "trivy-scan image lists only fixable findings" "$(grep ' run ' "$LOG")" "--ignore-unfixed"
expect "trivy-scan pulls a registry image before scanning" "$(head -1 "$LOG")" "docker pull -q -- postgres:16"
expect "trivy-scan prints the scanned digest" "$(cat "$TMP/ts.out")" "scanned: repo@sha256:feed"
reject "trivy-scan never mounts the docker socket" "$(cat "$LOG")" "docker.sock"
: >"$LOG"; PATH="$STUB:$PATH" TRIVY_CACHE="$TMP/cache" "$TS" image --local built:1 >/dev/null 2>&1
reject "trivy-scan --local does not pull" "$(cat "$LOG")" "docker pull"
: >"$LOG"; RUN_FAIL=1 PATH="$STUB:$PATH" TRIVY_CACHE="$TMP/cache" "$TS" image x:1 >/dev/null 2>&1 && rc=0 || rc=$?
[[ $rc -eq 2 ]] && ok "trivy-scan reports a failing scanner as an error, not clean" || fail "scanner failure exit $rc"
: >"$LOG"; HOME="$TMP/home"; mkdir -p "$HOME/.m2/repository"; printf '<settings/>' >"$HOME/.m2/settings.xml"
mkdir -p "$TMP/src"; PATH="$STUB:$PATH" TRIVY_CACHE="$TMP/cache" "$TS" fs "$TMP/src" >/dev/null 2>&1
expect "trivy-scan fs mounts the Maven artifact repository" "$(cat "$LOG")" ".m2/repository:/tmp/.m2/repository:ro"
reject "trivy-scan fs never mounts Maven settings" "$(cat "$LOG")" "$HOME/.m2:"
expect "trivy-scan fs includes development dependencies by default" "$(grep ' run ' "$LOG")" "--include-dev-deps"
expect "trivy-scan fs lists only fixable findings" "$(grep ' run ' "$LOG")" "--ignore-unfixed"
: >"$LOG"; PATH="$STUB:$PATH" TRIVY_CACHE="$TMP/cache" "$TS" fs "$TMP/src" --prod-only >/dev/null 2>&1
expect "trivy-scan fs --prod-only still scans" "$(grep ' run ' "$LOG")" " fs "
reject "trivy-scan fs --prod-only drops development dependencies" "$(cat "$LOG")" "--include-dev-deps"

# A cache the scanner cannot write (an earlier root run left it behind) fails early and clearly.
if [[ "$(id -u)" -ne 0 ]]; then
  BAD="$TMP/bad-cache"; mkdir -p "$BAD"; chmod 555 "$BAD"
  : >"$LOG"; out="$(PATH="$STUB:$PATH" TRIVY_CACHE="$BAD" "$TS" image x:1 2>&1)" && rc=0 || rc=$?
  chmod 755 "$BAD"
  [[ $rc -eq 2 ]] && ok "trivy-scan stops on an unwritable cache" || fail "unwritable cache exit $rc"
  expect "trivy-scan explains the cache problem" "$out" "TRIVY_CACHE at a fresh directory"
  reject "trivy-scan runs nothing with an unwritable cache" "$(cat "$LOG")" "docker"
fi

echo "$PASS passed, $FAIL failed"
[[ $FAIL -eq 0 ]]
