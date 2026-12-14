# Releasing and deploying the sweep

Read this in phase 7. The repository's documented release flow is authoritative; this file
covers how to find it and what to check around it.

## 1. Find the flow

`detect-stack.sh` lists the release and deploy entry points. Patterns seen across stacks:

1. **A release script** (`scripts/release.sh <patch|minor|X.Y.Z> [--dry-run]`): gates (clean
   tree, in sync with origin, audits, an end-to-end marker for HEAD), bumps version files, rolls
   the changelog, tags, and sometimes pushes. Run its dry run first and read what it would do:
   a script that pushes needs gate 4, and one whose push triggers a deploy needs gate 6
   (SKILL.md, side-effects check).
2. **A dry-run script plus a manual tag:** the script only validates; a pushed `vX.Y.Z` tag
   triggers the release workflow.
3. **An agent command** (`.claude/commands/release.md`, `post-release.md`): follow it as
   written, including the PR it opens and the follow-up command.
4. **A checklist in the docs** (`docs/**/release.md`): follow it step by step and report which
   steps ran.
5. **Nothing:** bump the version files the repository uses (every `package.json`,
   `pyproject.toml` plus `__init__.py`, `pom.xml`, `Cargo.toml`, a Dockerfile version ARG),
   roll the changelog, create an annotated tag, and stop before pushing (gate 4).

## 2. Choose the version and branch

- **Patch** when the release holds only dependency, image and security changes plus fixes.
  **Minor** when a framework minor changes observable behaviour (configuration keys, defaults,
  API documents) or when features ride along. Ask (gate 5) when it is not clear.
- **From the integration branch** when everything on it since the last release is the sweep
  itself or is ready to ship. Check with `git log <last-tag>..<integration-branch>`.
- **From a hotfix branch** cut off the release branch when the integration branch holds
  unreleased work that must not ship yet. Then cherry-pick or merge only the security part, and
  carry the fix back afterwards. Some release scripts do the back-merge; check for version-file
  conflicts that drop a pin. On a squash repository, SKILL.md phase 4 decides whether this base
  is allowed and how the commits are applied.
- **Never move an existing tag.** A broken release gets the next patch version.

## 3. Gates on the released commit

- The end-to-end gate often requires a record for the exact HEAD. A bookkeeping commit made
  after the run invalidates it: finish the tracker and changelog edits before the final run,
  or after the release.
- Re-run the cheap CI gates locally before pushing a release when CI runs tools the local
  gates do not (static analysis such as Semgrep, `actionlint`, a lint config that differs from
  the package script).
- After the push: the tag's CI run must be green before deploying. If the release pushes the
  integration branch, the release branch and the tag at once, three runs compete for runners;
  wait for all of them. Never cancel a run on a shared branch or a tag: it is a forge write no
  gate covers, and it can leave a required check without a green run.

## 4. Deploy

- Only through the repository's deploy workflow or script (`gh workflow run deploy.yml -f
  image_tag=vX.Y.Z`, `scripts/deploy.sh vX.Y.Z`, a merge to the deploy branch). Gate 6 applies
  unless the user's request already asked for the deploy.
- Watch the run to completion. Report its health gate, migrations applied, rollback status,
  and the backup it took, as the run's log states them.
- Confirm the served version (a `/version` or `/actuator/info` endpoint, or the image tag in
  the deploy log). Scan the deployed image refs once more (`<scripts>/trivy-scan.sh image <ref>`).
- Operator steps the release notes name (environment changes, profile upgrades) go into the
  final report as open items unless the deploy performed them.
