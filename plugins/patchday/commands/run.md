---
description: Security patch day — triage and merge the open dependency PRs, fix the security updates no PR covers, verify with the project's gates, then cut and (if asked) deploy a hotfix release
argument-hint: "[--scan-only] [--push] [--release none|patch|minor] [--deploy] [--repo <path>]"
allowed-tools: ["Read", "Write", "Edit", "Bash", "Agent", "AskUserQuestion", "Skill", "WebFetch", "WebSearch"]
---

# Patchday: run

Load the **`patchday` skill** first and follow it. It defines the phases, the confirmation
gates, the verification and the report. This command only maps its arguments onto that skill.

Arguments (`$ARGUMENTS`):

- `--scan-only`: run phases 1 to 3 (orient, inventory and scan, triage) and stop with a report
  of what would be merged, fixed, deferred and asked. Nothing is written to the repository, its
  git state or the forge (outside the scratch directory only tool caches change), and no branch
  or commit is created.
- `--push`: answers gate 4 (pushing the integration branch and the release refs, merging PRs
  on the forge; on a squash repository, pushing the sweep branch and opening and merging the
  one sweep PR) in advance. Without it, the sweep is merged into the local integration branch
  (on a squash repository it stays on its own branch) and gate 4 is asked before anything
  leaves the machine.
- `--release none|patch|minor`: `none` stops after phase 6 (landed on the integration branch,
  no release) and always bases the sweep on the integration branch. `patch` or `minor` answers
  gate 5 in advance. Without the flag, the run stops after phase 6 and offers a release.
- `--deploy`: answers gate 6 in advance. The deploy still uses only the repository's
  documented deploy path, and still waits for the tag's CI run to be green. It never answers
  gate 8 (direct production host access).
- `--repo <path>`: the repository to work on. Default: the current working directory.

Running this command is a request to merge and update (phases 1 to 6). It answers no gate by
itself: gates 4, 5 and 6 are answered only by `--push`, `--release` and `--deploy`, and gates 1, 2,
3, 7 and 8 are raised by the skill when the triage finds such a case.
