---
name: patchday
description: >
  Security patch day for any repository: triage and merge the open dependency PRs
  (Dependabot, Renovate), find security fixes no PR covers yet (dev-only advisories, stale
  override pins, container base images that lag their distribution, end-of-life runtime lines),
  verify everything with the project's own gates, then cut a hotfix/patch release and deploy it
  through the project's own release and deploy path. Use when the user asks to "go through the
  dependency PRs", "merge the Dependabot/Renovate PRs", "check for security updates", "get up to
  date on CVEs", "roll a hotfix release", or invokes /patchday:run. Works across stacks: pnpm,
  npm, yarn, bun, Maven, Gradle, uv, poetry, pip, Go, Cargo, Docker images and compose files,
  and GitHub Actions.
allowed-tools:
  - Read
  - Write
  - Edit
  - Bash
  - Agent
  - AskUserQuestion
  - WebFetch
  - WebSearch
---

# Patchday

Bring a repository's dependencies and images up to date on the security side and ship the
result as a release. The repository's own rules win over this skill everywhere they disagree:
its instruction files decide branch names, merge style, commit-message rules, which gates run,
and whether you may push.

**Done means:** every open dependency PR is merged, deferred with a reason, or closed with a
reason. No HIGH or CRITICAL advisory with a fixed version is left in production dependencies or
in the images the project ships, unless it is recorded as an accepted exception with a reason.
The project's gates passed on the exact commit that was released. The release is tagged, and if
the user asked for it, deployed and health-checked. The final report says which of these
happened, citing evidence (command output, run ids, tag names) and never recollection.

## Autonomy and stopping points

Make routine calls yourself: the merge order, conflict resolution, which equivalent fix
technique to use, wording of changelog entries and commit messages, and re-running a flaky CI
job once. Stop and ask with AskUserQuestion **only** at these gates, and skip a gate when the
user's request already answered it (for example "merge them, cut a release and deploy it"
answers gates 4, 5 and 6):

1. **Framework or runtime line changes.** A minor or major jump of an application framework or
   language runtime (Spring Boot 4.1 → 4.2, Django 5 → 6, Node 24 → 26, Java, Python, Go
   toolchain), or of a server the deployment runs (database, proxy, broker). Offer the newest
   patch of the current line as the alternative, with its release date.
2. **Breaking image or tool majors** whose release notes or image contents show removed
   commands, renamed environment variables or changed defaults, especially for services CI
   never starts.
3. **Accepting an advisory** in a production dependency or a shipped image instead of fixing it.
   Development-only exceptions need no gate, but they need the written reason (§4).
4. **Pushing** to any shared branch (the integration branch, the release branch, tags), unless
   the request or the repository's instructions already authorize it for this task.
5. **Cutting the release:** its version and type (patch vs. minor) when the content makes the
   choice non-obvious, for example when a framework minor rides along.
6. **Deploying to production**, and any direct access to a production host (SSH, database). Use
   the repository's deploy workflow or script; never improvise a deploy path.
7. **Closing a PR without merging it.**

Ask at most four questions per AskUserQuestion call, each with a recommended option first. Put
the evidence that decides it into the question itself.

Correct an earlier statement only when the error changes the user's decisions: one sentence,
then continue.

## Order of work

The order is fixed where a later phase consumes an earlier one's output: 1 before 2 (the
inventory says what to scan), 3 before 4 (decisions before integration), 5 before 6 (gates on
the final tree), 6 before 7 (release from verified, pushed state).

### 1. Orient (read-only)

- Run `scripts/detect-stack.sh <repo>` (locate it with
  `find ~/.claude -path '*/patchday/scripts/detect-stack.sh' -print -quit`). It lists
  forge and branches, instruction files, ecosystems with lockfiles, images with their pinning
  style, Dependabot/Renovate config, scanners already in CI, and release/deploy entry points.
- Read every instruction file it lists (AGENTS.md, CLAUDE.md, CONTRIBUTING.md, release and
  operations docs, `.claude/commands/*release*`). Extract: the integration branch, the merge
  style (squash, `--no-ff`, rebase), commit-message rules and hooks, push permission, the local
  gates, the release command and its gates, the deploy command, and recorded traps (pairs of
  dependencies that must move together, contract files that regenerate after a library bump).
- Read the previous release's changelog entry and the release script's usage line.

### 2. Inventory and scan

Collect everything before deciding anything. Read `reference/scanning.md` for commands per
ecosystem and the traps each one has.

- **Open dependency PRs:** `gh pr list --state open --search "author:app/dependabot"` and the
  same for `app/renovate`, plus dated dependency branches (`deps/*`). For each: the files
  changed, the version jump (patch / minor / major), the CI state. Treat red CI on a PR older
  than about a week as unknown, not as failed: job logs expire and the base has moved. The
  local verification in phase 5 is what counts.
- **Forge security alerts:** `gh api 'repos/{owner}/{repo}/dependabot/alerts?state=open&per_page=100'`
  (severity, package, manifest, scope, first patched version). A 403 means the feature is off;
  say so and rely on the scanners.
- **Scanners, including what CI does not see:** the ecosystem audits with development
  dependencies included, a Trivy filesystem scan of a clean export, and image scans of (a) the
  images the last release published, (b) every third-party image the production deployment
  runs, and (c) the fresh base images. CI filesystem scans usually skip development
  dependencies, and almost no CI scans the built images.
- **Pins that went stale:** version overrides that were security floors above a framework BOM
  or a parent range (Maven `<x.version>` properties, pnpm/npm `overrides`, Gradle constraints,
  uv `override-dependencies`). After a framework bump such a pin can sit **below** the new
  managed version and silently downgrade it. Compare each pin with what the new parent manages.
- **Runtime lines:** the support status of every server and runtime line the deployment pins
  (proxy, database, language runtime, base distribution). Use the vendor's release or
  deprecation page.

Up to three research subagents may run at once for release-note reading (one question set per
agent, URLs named). Inventory and scanning stay with you.

### 3. Triage and decide

Classify each PR and each uncovered finding with `reference/triage.md`, then resolve every gate
the classification raises in one AskUserQuestion round. Defer only what a gate decision defers,
and record each deferral with its reason for the report.

### 4. Integrate on a sweep branch

Work in a worktree or branch cut from the current integration branch (`deps/sweep-YYYY-MM`),
never in the user's checkout.

- **Merge each PR's head commit** (`git merge --no-ff origin/<pr-branch>`), one at a time. When
  the integration branch is later pushed with those commits reachable, the forge marks each PR
  as merged, so no manual closing is needed. For a repository whose rule is squash merges
  through the forge, merge the PRs on the forge instead, one at a time, after the local
  verification of the combined set has passed.
- **Conflicts between bumps** of neighbouring lines (version properties, image tags):
  `scripts/reapply-pr-lines.py origin/<pr-branch>` takes our side and replays the PR's own line
  edits, then `git commit --no-edit`. Lockfile conflicts are never hand-merged: take ours and
  regenerate with the package manager.
- **Fix-ups the bumps need,** each verified by a gate or a smoke test: paired bumps, renamed
  configuration properties, regenerated API contracts and clients, tests that relied on a
  transitive dependency the bump removed, stale pins removed or raised, and compose/manifest
  changes for image majors (verified against the image contents: `docker run --rm --entrypoint
  sh <image> -c '<inspect scripts and settings>'`).
- **Uncovered findings:** fix them with the least churn: an in-range update of the parent, a
  temporary override plus re-resolve, a base-image or OS-package upgrade layer. See
  `reference/scanning.md` § Fix techniques. Respect the project's release-age guard
  (`minimumReleaseAge`, Renovate `minimumReleaseAge`, uv `exclude-newer`); never pick a version
  younger than the guard allows.
- **Accepted exceptions:** use the project's own mechanism (`auditConfig.ignoreGhsas`,
  `.trivyignore`, suppression XML, `osv-scanner.toml`). Each entry carries its own comment with
  the package and dependency path, severity, dev or production, why it is not exploitable here,
  a link, and when to revisit.
- **Changelog:** `[Unreleased]` gets a `Security` section naming each fixed advisory class and
  the user-visible version moves. Infrastructure-only moves go under `Changed`. Documentation
  that names a removed service, setting or variable is updated in the same change.

Checkpoint-commit after each coherent step. Follow the repository's commit-message rules.

### 5. Verify

Run the project's own gates on the sweep branch, as its instructions and CI define them, with
the commands they name. Typically: the full test suite with integration tests, lint and
typecheck, builds, contract drift checks, and any consistency script. Then:

- re-run the phase 2 scanners on the final tree and on **freshly built** images, and show that
  only accepted exceptions remain;
- smoke-test every changed service that CI does not start (proxies, monitoring, error
  tracking): start it locally with the repository's configuration on a private Docker network
  and check health and the behaviour the change touched;
- run the release gate's own end-to-end suite if the release requires a recorded full pass for
  the released commit (some scripts check a marker file; that run takes the longest, so start
  it once the tree is final).

A failure is fixed on the sweep branch and the affected gates are re-run. Never weaken a gate,
widen an allowlist, or add `--no-verify` to get green.

### 6. Land

Merge the sweep branch into the integration branch with the repository's merge style and a
delivery message that summarizes the whole sweep: what was merged, what was fixed beyond the
PRs, what was deferred and why, and the validation. Push only under gate 4. Watch the
integration branch's CI to completion (`gh run watch <id> --exit-status`). Confirm on the forge
that the merged PRs show as merged.

### 7. Release and deploy

Read `reference/release.md`. Use the repository's release command exactly as documented. A
hotfix from the integration branch is right when it holds nothing unreleased beyond the sweep;
otherwise cut a hotfix branch from the release branch, as the repository's flow defines. Then:

- wait for the tag's CI run (the deploy usually requires it green);
- deploy only under gate 6, through the documented workflow or script;
- verify: the deploy job's own health gate, the version endpoint or image tag now served, and
  a short scan of the deployed image refs.

## Report

Lead with the outcome in one sentence: the release version and whether it is deployed. Then,
in this order and without filler:

1. PRs: merged (numbers), deferred or closed (number and the reason).
2. Security fixes beyond the PRs, one line each: the advisory or class, and the fix.
3. Accepted exceptions: one line each, with the reason.
4. Evidence: the gate results, CI run ids, tag, deploy run id, and the health check result.
5. What the user still has to do, if anything (for example an operator step, or a deferred
   major with its follow-up).

Keep it under 40 lines. Every claim cites the command output or run it comes from.
