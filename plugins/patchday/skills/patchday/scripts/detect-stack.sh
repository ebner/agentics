#!/usr/bin/env bash
# detect-stack.sh — read-only inventory of a repository for a dependency/security sweep.
#
#   detect-stack.sh [repo-dir]        (default: the current directory)
#
# Prints a Markdown report with one section per concern: forge and branches, instruction
# files, package ecosystems (manifest + lockfile per directory), container images (Dockerfile
# FROM lines and compose `image:` references, with their pinning style), dependency-update
# automation, security scanners already wired into CI, and release/deploy entry points.
# It never installs, builds, fetches or writes anything; every line it prints comes from a
# file in the repository or from `git`. Exit status is 0 unless the directory is not a git
# repository (2).
set -uo pipefail

ROOT="${1:-.}"
cd "$ROOT" 2>/dev/null || { echo "detect-stack: no such directory: $ROOT" >&2; exit 2; }
git rev-parse --is-inside-work-tree >/dev/null 2>&1 || { echo "detect-stack: not a git repository: $ROOT" >&2; exit 2; }
ROOT="$(git rev-parse --show-toplevel)"
cd "$ROOT"

# Tracked files only: ignores node_modules, build output and other worktrees by construction.
FILES="$(git -c core.quotepath=off ls-files)"
has() { grep -qE "$1" <<<"$FILES"; }
list() { grep -E "$1" <<<"$FILES" | sort; }

echo "# Stack inventory: $(basename "$ROOT")"
echo
echo "## Forge and branches"
# Remote URLs can carry credentials (https://user:token@host/...): print them redacted.
git remote -v | awk '$3=="(fetch)"{print "- remote `" $1 "`: " $2}' | sed -E 's#(://)[^/@]+@#\1<redacted>@#'
DEFAULT="$(git symbolic-ref --quiet --short refs/remotes/origin/HEAD 2>/dev/null | sed 's#^origin/##')"
echo "- remote default branch: ${DEFAULT:-unknown (git remote set-head origin -a, or ask the forge)}"
echo "- current branch: $(git rev-parse --abbrev-ref HEAD)"
for b in main master develop; do
  git show-ref --verify --quiet "refs/remotes/origin/$b" && echo "- origin/$b exists"
done
HOTFIX="$(git branch -r 2>/dev/null | grep -cE 'origin/hotfix/' || true)"
[[ "$HOTFIX" -gt 0 ]] && echo "- hotfix branches on origin: $HOTFIX"
# The newest release tag anywhere (a develop checkout does not reach a tag made on master)
# and the newest one HEAD reaches; they differ on a develop/master model. Pre-release tags
# (a version followed by "-", such as v2.0.0-rc1) are not releases and are skipped.
LAST_TAG="$(git tag --list --sort=-v:refname | grep -Ev '^v?[0-9]+(\.[0-9]+)*-' | head -1)"
REACHABLE_TAG="$(git describe --tags --abbrev=0 2>/dev/null || true)"
echo "- latest tag: ${LAST_TAG:-none}"
if [[ -n "$REACHABLE_TAG" && "$REACHABLE_TAG" != "$LAST_TAG" ]]; then
  echo "- latest tag reachable from HEAD: $REACHABLE_TAG"
fi
if [[ -n "$LAST_TAG" ]]; then
  echo "- commits on HEAD not in $LAST_TAG: $(git rev-list --count "$LAST_TAG"..HEAD)"
fi

echo
echo "## Instruction files (read these before acting)"
list '(^|/)(AGENTS|CLAUDE|CONTRIBUTING|RELEASING|SECURITY)\.md$|(^|/)\.claude/commands/[^/]+\.md$' | sed 's/^/- /'
list '^docs/([^/]+/)?[^/]*(release|deploy|runbook|operations)[^/]*\.md$' | grep -vE '/v[0-9]|archive|/plans/|/research/' | sed 's/^/- /'

echo
echo "## Package ecosystems"
eco() { # label regex
  local out; out="$(list "$2")"
  [[ -z "$out" ]] && return
  echo "### $1"
  sed 's/^/- /' <<<"$out"
}
eco "pnpm"            '(^|/)pnpm-lock\.yaml$'
eco "pnpm workspace settings (overrides, minimumReleaseAge, auditConfig)" '(^|/)pnpm-workspace\.yaml$'
eco "npm"             '(^|/)package-lock\.json$'
eco "yarn"            '(^|/)yarn\.lock$'
eco "bun"             '(^|/)bun\.lockb?$'
eco "Maven"           '(^|/)pom\.xml$'
eco "Maven wrapper"   '(^|/)\.mvn/wrapper/maven-wrapper\.properties$'
eco "Gradle"          '(^|/)(build\.gradle(\.kts)?|gradle\.lockfile|libs\.versions\.toml)$'
eco "Python (uv)"     '(^|/)uv\.lock$'
eco "Python (poetry)" '(^|/)poetry\.lock$'
eco "Python (pip)"    '(^|/)requirements[^/]*\.txt$'
eco "Python project"  '(^|/)pyproject\.toml$'
eco "Go"              '(^|/)go\.mod$'
eco "Rust"            '(^|/)Cargo\.lock$'
eco "Ruby"            '(^|/)Gemfile\.lock$'
eco "PHP"             '(^|/)composer\.lock$'
eco ".NET"            '(^|/)(packages\.lock\.json|[^/]+\.csproj)$'
eco "Helm"            '(^|/)Chart\.yaml$'
eco "Terraform"       '(^|/)\.terraform\.lock\.hcl$'
eco "Node version pins" '(^|/)(\.nvmrc|\.node-version|\.tool-versions)$'

echo
echo "## Container images"
DOCKERFILES="$(list '(^|/)(Dockerfile[^/]*|[^/]+\.Dockerfile|Containerfile)$')"
COMPOSE="$(list '(^|/)[^/]*(compose)[^/]*\.ya?ml$')"
if [[ -n "$DOCKERFILES$COMPOSE" ]]; then
  echo "| File | Image | Pinning |"
  echo "|---|---|---|"
  pin() { # image ref -> pinning style
    local tag="${1##*/}"
    case "$1" in
      *@sha256:*) echo "digest"; return ;;
      *'${'*) echo "variable"; return ;;
    esac
    case "$tag" in
      *:*) tag="${tag#*:}" ;;
      *) echo "floating (no tag = latest)"; return ;;
    esac
    if [[ "$tag" =~ ^v?[0-9]+\.[0-9]+\.[0-9]+ ]]; then echo "exact version (no digest)"
    elif [[ "$tag" =~ ^(latest|stable|mainline|alpine|slim)$ ]]; then echo "floating"
    else echo "floating (version line)"; fi
  }
  while IFS= read -r f; do
    [[ -z "$f" ]] && continue
    # Stage names declared with "AS <name>" (case-insensitive); a FROM naming one is a stage
    # reference, not an image.
    stages=" $(tr -d '\r' <"$f" | grep -iE '^[[:space:]]*FROM[[:space:]]' | grep -ioE '[[:space:]]AS[[:space:]]+[^[:space:]]+' | awk '{print tolower($2)}' | tr '\n' ' ')"
    tr -d '\r' <"$f" | grep -iE '^[[:space:]]*FROM[[:space:]]' \
      | awk '{for (i = 2; i <= NF; i++) if ($i !~ /^--/) { print $i; break }}' | sort -u \
      | while IFS= read -r img; do
          lower="$(tr '[:upper:]' '[:lower:]' <<<"$img")"
          [[ "$stages" == *" $lower "* ]] && continue
          echo "| $f | \`$img\` | $(pin "$img") |"
        done
  done <<<"$DOCKERFILES"
  while IFS= read -r f; do
    [[ -z "$f" ]] && continue
    tr -d '\r' <"$f" | grep -E '^[[:space:]]*image:[[:space:]]' \
      | sed -E 's/^[[:space:]]*image:[[:space:]]*//; s/["'"'"']//g; s/[[:space:]]+#.*$//; s/[[:space:]]+$//' \
      | sort -u | while IFS= read -r img; do
      echo "| $f | \`$img\` | $(pin "$img") |"
    done
  done <<<"$COMPOSE"
else
  echo "- none"
fi

echo
echo "## Dependency-update automation"
list '(^|/)\.github/dependabot\.ya?ml$|(^|/)(renovate|\.renovaterc)(\.json5?)?$|(^|/)\.github/renovate\.json5?$' | sed 's/^/- /'
if has '(^|/)\.github/dependabot\.ya?ml$'; then
  echo "- Dependabot ecosystems: $(grep -hE 'package-ecosystem' .github/dependabot.y*ml | grep -vE '^[[:space:]]*#' | sed -E 's/.*:[[:space:]]*//; s/"//g' | sort -u | tr '\n' ' ')"
  grep -qE '^[[:space:]]*#[[:space:]]*-[[:space:]]*package-ecosystem' .github/dependabot.y*ml && echo "- commented-out ecosystem entries present (a security-only policy is likely; read the comments)"
fi
list '(^|/)pnpm-workspace\.yaml$|(^|/)\.npmrc$' | while IFS= read -r f; do
  grep -HnE 'minimumReleaseAge|minimum-release-age|ignoreGhsas|^overrides:' -- "$f" | sed 's/^/- /'
done

echo
echo "## Security scanners referenced in CI and scripts"
SCAN_FILES="$(list '^\.github/workflows/.*\.ya?ml$|^\.gitlab-ci\.yml$|^bitbucket-pipelines\.yml$|^(scripts|bin)/[^/]+\.(sh|mjs|js|ts|py)$|^Makefile$|^justfile$')"
if [[ -n "$SCAN_FILES" ]]; then
  tr '\n' '\0' <<<"$SCAN_FILES" | xargs -0 grep -HniE '(aquasec/trivy|trivy-action|trivy (fs|image|repo)|grype|osv-scanner|(pnpm|npm|yarn npm|bun) audit|pip-audit|safety check|govulncheck|cargo (audit|deny)|dependency-check-maven|ossindex-maven|semgrep (scan|ci)|semgrep/semgrep|codeql-action|gitleaks (git|detect|dir)|trufflehog|snyk test|bundler-audit|composer audit)' 2>/dev/null \
    | grep -vE ':[0-9]+:[[:space:]]*#' | sed -E 's/^([^:]+:[0-9]+):[[:space:]]*/- \1 `/; s/$/`/' | cut -c1-200 | head -40
fi
list '(^|/)\.trivyignore$|(^|/)\.grype\.ya?ml$|(^|/)osv-scanner\.toml$|(^|/)\.gitleaksignore$|(^|/)\.semgrepignore$|dependency-check-suppressions\.xml$' | sed 's/^/- ignore file: /'

echo
echo "## Release and deploy entry points"
list '(^|/)(scripts|bin)/[^/]*(release|deploy|publish|tag|version)[^/]*$' | sed 's/^/- script: /'
list '^\.github/workflows/[^/]*(release|deploy|publish|images?|cd)[^/]*\.ya?ml$' | sed 's/^/- workflow: /'
list '(^|/)\.claude/commands/[^/]*(release|deploy)[^/]*\.md$' | sed 's/^/- agent command: /'
list '(^|/)CHANGELOG\.md$' | sed 's/^/- changelog: /'
if has '(^|/)CHANGELOG\.md$'; then
  F="$(list '(^|/)CHANGELOG\.md$' | head -1)"
  grep -qE '^## \[Unreleased\]' "$F" && echo "- $F has a Keep-a-Changelog [Unreleased] section"
fi
list '(^|/)(scripts|bin)/[^/]*release[^/]*\.(sh|mjs|js|ts|py)$' | while IFS= read -r s; do
  U="$(grep -m1 -hiE '^[[:space:]]*#?[[:space:]]*(usage:|scripts/release)' -- "$s" | sed -E 's/^[[:space:]]*#[[:space:]]*//')"
  [[ -n "$U" ]] && echo "- usage ($s): $U"
done
exit 0
