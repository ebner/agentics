# patchday

Security patch day for any repository, in one command: merge the dependency PRs that make
sense, fix the security updates no PR covers, verify, and ship a hotfix release.

```bash
/plugin marketplace add ebner/agentics
/plugin install patchday@agentics
```

## Usage

```
/patchday:run [--scan-only] [--push] [--release none|patch|minor] [--deploy] [--repo <path>]
```

- `--scan-only`: report what would be merged, fixed, deferred and asked; change nothing in the
  repository, its git state or the forge (only tool caches such as Docker's image store change).
- `--push`: allow pushing the integration branch and release refs (and merging PRs on the
  forge; on a squash-only repository, only the one sweep PR) without asking. Without it,
  everything stays local until you confirm.
- `--release none|patch|minor`: stop after landing on the integration branch (`none`), or fix
  the release type in advance. Without it, the run stops after landing and offers a release.
- `--deploy`: deploy the release through the repository's documented deploy path once the
  tag's CI is green.
- `--repo <path>`: the repository to work on (default: the current directory).

The `patchday` skill also triggers on requests such as "go through the Dependabot PRs and merge
what makes sense" or "check whether we are up to date on CVEs and roll a hotfix".

## What it does

1. **Orient.** `scripts/detect-stack.sh` inventories the repository: forge and branches,
   instruction files, ecosystems with lockfiles, images with their pinning style, update
   automation, scanners in CI, and release/deploy entry points. The repository's own
   instruction files (AGENTS.md, CLAUDE.md, release docs) override the plugin everywhere.
2. **Inventory and scan.** Open dependency PRs, forge security alerts, ecosystem audits with
   development dependencies included, Trivy scans of a clean export, of the images the last
   release shipped, of every third-party image the deployment runs, and of fresh base images,
   plus stale override pins and runtime support lines.
3. **Triage.** Every PR and finding gets a class (`reference/triage.md`); framework or runtime
   line jumps, breaking image majors and production exceptions become questions.
4. **Integrate** on a sweep branch: PR heads are merged (so the forge marks them merged on
   push); on a repository whose rule is squash merges, each PR becomes exactly one commit
   instead, the sweep lands as a whole (through one sweep PR when the branch requires PRs), and
   the carried PRs are closed with a pointer to where they landed. Bump-vs-bump conflicts are
   resolved by `scripts/reapply-pr-lines.py`, follow-ups such as renamed config properties,
   regenerated contracts and stale pins are fixed, uncovered findings are fixed with the least
   churn, and exceptions are recorded with reasons.
5. **Verify** with the project's own gates, fresh scans, and local smoke tests of services CI
   never starts.
6. **Land, release, deploy** through the repository's merge style, release script and deploy
   workflow.

## Confirmation points

The plugin asks before: a framework, runtime or deployed-server line change; a breaking major of
a library, tool or image; accepting an advisory in production code or a shipped image, or
bypassing a release-age guard; pushing or merging PRs on the forge; cutting a release when its type
is not obvious; deploying (including a release or push that deploys as a side effect); closing a
PR without merging it; and any direct access to a production host. Pushing, releasing and
deploying are skipped as questions only when you pass `--push`, `--release` or `--deploy` or
ask for that step in words; a negated request ("don't push") forbids the step instead.
Production host access is asked every time. A request that only asks
to check or scan runs read-only.

## Requirements

`git`, `gh` (authenticated), Docker (for Trivy and smoke tests; no local scanner install
needed), Python 3.9+, bash, and whatever the repository itself needs to build and test. The
scripts avoid GNU-only options and bash 4 features; they are tested on Linux.

## Scripts

| Script | Purpose |
|---|---|
| `skills/patchday/scripts/detect-stack.sh [dir]` | Read-only stack inventory as Markdown |
| `skills/patchday/scripts/trivy-scan.sh fs <dir> [--prod-only] \| image [--local] <ref> [more refs]` | Compact Trivy findings with fixed versions; dev dependencies included unless `--prod-only`; `--local` scans a freshly built image without pulling |
| `skills/patchday/scripts/reapply-pr-lines.py <ref> [--base <commit>]` | Resolve a bump-vs-bump conflict (merge, squash merge, cherry-pick or `git apply --3way`) by replaying the PR's line edits |

Tests: `bash plugins/patchday/tests/run.sh`.
