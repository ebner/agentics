# Triage: classify each PR and finding

Read this in phase 3. Every open dependency PR and every uncovered finding gets exactly one
class. The class decides whether a gate (SKILL.md § Autonomy) is raised and what verification
phase 5 must include.

| Class | Predicate | Action | Gate | Verification beyond the standard gates |
|---|---|---|---|---|
| A: patch or minor library | Version jump is patch or minor, and the package is not an application framework, language runtime, or build toolchain | Merge | none | the standard gates |
| B: build or CI tooling | Build plugins, formatters, linters, wrappers (Maven wrapper, Gradle wrapper), pinned Actions SHAs | Merge; move every copy of the same version (wrapper distribution, CI image, Dockerfile build stage) in the same change | none | build and lint gates; a formatter bump: run the formatter and confirm a zero-line diff before trusting it |
| C: framework or runtime line | Minor or major jump of a framework (Spring Boot, Django, Rails, Next.js, Quarkus), a runtime (Java, Node, Python, Go toolchain) or a deployed server line | Ask; offer the newest patch of the current line | 1 | read the official upgrade notes; fix renamed properties; full gates and end-to-end suite |
| D: major of a library | Major version jump of a non-framework library | Merge when the changelog shows no break that touches this code; otherwise ask | 1 when breaking | grep the codebase for the removed or renamed APIs named in the notes |
| E: image patch or minor | Tag moves within a line and the service is started by CI or end-to-end tests | Merge | none | the standard gates |
| F: image CI never starts | Monitoring, error tracking, proxies, mail, optional compose profiles | Merge after a local smoke test | 2 if the notes or image show breaking changes | start it with the repository's config on a private network; check health and the configured behaviour |
| G: image major | Major jump of any image | Read the notes and inspect the image (`docker run --rm --entrypoint sh <img> -c 'ls; cat <entrypoint scripts>'`); rewrite the service config | 2 | as F, plus migrations or data steps the notes require |
| H: security update PR | Opened by the forge for an advisory | Merge first; it often lands on a stale base: regenerate its lockfile on the sweep branch if it conflicts | none | the audit for that ecosystem shows the advisory gone |
| I: uncovered finding, fix exists | From phase 2 scans, a fixed version is available within the release-age guard | Fix (scanning.md § 5) | 3 only if the fix is a class C jump | re-run the scanner that found it |
| J: uncovered finding, no fix | No fixed version, or the fix is outside every parent's range | Record an exception with a reason (dev) or ask (production) | 3 for production | the exception mechanism shows it as ignored with the comment in place |
| K: stale pin | An override sits at or below what the new parent manages | Remove it, or raise it with a fresh reason | none | the resolved version after removal is ≥ the old pin |

Notes:

- Treat a PR whose base is more than about a week old as needing a rebase or a local merge
  regardless of its CI colour.
- Two PRs that touch the same pair (class A + A that must move together) are merged together
  and verified together.
- A forge security update (class H) and a version update for the same package: keep the higher
  version and close the other PR as superseded (gate 7 is satisfied by "superseded by #N").
- Group the questions for gates 1 to 3 into one AskUserQuestion call when possible. State for
  each the version jump, the release date, the breaking items that touch this repository, and
  the patch-line alternative.
