---
description: Security patch day — triage and merge the open dependency PRs, fix the security updates no PR covers, verify with the project's gates, then cut and (if asked) deploy a hotfix release
argument-hint: "[--scan-only] [--release none|patch|minor] [--deploy] [--repo <path>]"
allowed-tools: ["Read", "Write", "Edit", "Bash", "Agent", "AskUserQuestion", "Skill", "WebFetch", "WebSearch"]
---

# Patchday: run

Load the **`patchday` skill** first and follow it. It defines the phases, the confirmation
gates, the verification and the report. This command only maps its arguments onto that skill.

Arguments (`$ARGUMENTS`):

- `--scan-only`: run phases 1 to 3 (orient, inventory and scan, triage) and stop with a report
  of what would be merged, fixed, deferred and asked. Nothing is written outside a scratch
  directory, and no branch or commit is created.
- `--release none|patch|minor`: `none` stops after phase 6 (landed on the integration branch,
  no release). `patch` or `minor` answers gate 5 in advance. Without the flag, phase 7 proposes
  the type and asks.
- `--deploy`: answers gate 6 in advance. The deploy still uses only the repository's
  documented deploy path, and still waits for the tag's CI run to be green.
- `--repo <path>`: the repository to work on. Default: the current working directory.

Running this command answers gate 4 (pushing) for the integration branch and for the release
the flags ask for, except in two cases where gate 4 is asked once, before the first push, listing
every ref that will be pushed: (a) the repository's instruction files restrict pushing in any
form (pushing needs an explicit request, an approval, or a confirmation); (b) `git log
origin/<integration-branch>..<integration-branch>` lists commits that are not part of the sweep.
It does not answer gates 1, 2, 3 and 7; the skill raises them when the triage finds such a
case.
