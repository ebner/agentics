# patchday

Security patch day for any repository, in one command: merge the dependency PRs that make
sense, fix the security updates no PR covers, verify, and ship a hotfix release.

```bash
/plugin marketplace add ebner/agentics
/plugin install patchday@agentics
```

## Usage

```
/patchday:run [--scan-only] [--release none|patch|minor] [--deploy] [--repo <path>]
```

- `--scan-only`: report what would be merged, fixed, deferred and asked; change nothing.
- `--release none|patch|minor`: stop after landing on the integration branch (`none`), or fix
  the release type in advance.
- `--deploy`: deploy the release through the repository's documented deploy path once the
  tag's CI is green.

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
   push), bump-vs-bump conflicts are resolved by `scripts/reapply-pr-lines.py`, follow-ups such
   as renamed config properties, regenerated contracts and stale pins are fixed, uncovered
   findings are fixed with the least churn, and exceptions are recorded with reasons.
5. **Verify** with the project's own gates, fresh scans, and local smoke tests of services CI
   never starts.
6. **Land, release, deploy** through the repository's merge style, release script and deploy
   workflow.

## Confirmation points

The plugin asks before: a framework, runtime or deployed-server line change, a breaking major of a
library, tool or image, an
accepted advisory in production code or a shipped image, pushing to a shared branch, choosing
the release type when it is not obvious, deploying or touching a production host, and closing a
PR without merging it. A point is skipped when your request already answered it.

## Requirements

`git`, `gh` (authenticated), Docker (for Trivy and smoke tests; no local scanner install
needed), Python 3.9+, and whatever the repository itself needs to build and test.

## Scripts

| Script | Purpose |
|---|---|
| `skills/patchday/scripts/detect-stack.sh [dir]` | Read-only stack inventory as Markdown |
| `skills/patchday/scripts/trivy-scan.sh fs <dir> \| image <ref> [more refs]` | Compact Trivy findings with fixed versions |
| `skills/patchday/scripts/reapply-pr-lines.py <ref>` | Resolve a bump-vs-bump merge conflict by replaying the PR's line edits |

Tests: `bash plugins/patchday/tests/run.sh`.
