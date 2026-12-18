# Scanning and fix techniques per ecosystem

Read this in phase 2 (what to run) and phase 4 (how to fix). Commands assume the repository
root. Run audits in each directory that holds a lockfile (`detect-stack.sh` lists them); a
monorepo with three pnpm apps needs three audits.

## Contents

1. Ground rules
2. Package ecosystems
3. Container images
4. GitHub Actions
5. Fix techniques
6. Traps seen in practice

## 1. Ground rules

- **Include development dependencies in the inventory.** Trivy's `fs` scan suppresses dev
  dependencies by default, and so do most CI gates. Forge alerts and plain audits list them.
  Dev-only advisories rarely block a release, but they should be fixed or recorded.
- **Scan a clean export**, not a checkout: `git archive HEAD | tar -x -C <scratch>`. Build
  output, `node_modules` and nested worktrees add findings that never ship.
- **List only fixable findings first** (`--ignore-unfixed` for images). An unfixed advisory
  cannot be patched today; note it, do not chase it.
- **Use the scanner image, not a local install,** when the tool is missing:
  `<scripts>/trivy-scan.sh fs <dir> [--prod-only]` (development dependencies are included unless
  `--prod-only`) and `<scripts>/trivy-scan.sh image [--local] <ref> [more refs]` (`--local` scans
  an image built in this run instead of pulling the tag from the registry).
- **Scan-only runs execute no repository code and install nothing into the system or the
  repository** (ephemeral runners such as `uvx` and the Trivy container, which only fill their
  caches, are allowed). Rows below marked *not in a scan-only run* do one or the other; in a
  scan-only run use the Trivy or OSV lockfile scan for that ecosystem instead.

## 2. Package ecosystems

| Ecosystem | Audit (dev included) | Production-only gate | Notes |
|---|---|---|---|
| pnpm | `pnpm audit` / `pnpm audit --json` | `pnpm audit --prod --audit-level high` | Exceptions: `auditConfig.ignoreGhsas` in `pnpm-workspace.yaml` (pnpm ≥ 10). |
| npm | `npm audit --json` | `npm audit --omit=dev --audit-level=high` | Exceptions: none built in; use `overrides`. |
| yarn (berry) | `yarn npm audit --all --recursive` (not in a scan-only run: runs the committed `yarnPath` release) | `yarn npm audit --environment production` | |
| bun | `bun audit` | `bun audit --prod` (if supported by the installed version) | Otherwise Trivy/OSV on `bun.lock`. |
| Maven | `<scripts>/trivy-scan.sh fs <export>` after `./mvnw dependency:resolve` (not in a scan-only run: the wrapper is repository code); or `mvn org.owasp:dependency-check-maven:check -DfailBuildOnCVSS=7` | same | Trivy resolves the parent BOM; scan offline against `~/.m2` (Maven Central rate-limits it). |
| Gradle | Trivy on `gradle.lockfile`; or the dependency-check Gradle plugin (not in a scan-only run: runs the build) | same | Without lockfiles Trivy sees nothing; say so. |
| uv | `uv export --frozen --all-groups --no-hashes \| uvx pip-audit -r /dev/stdin` | `uv export --frozen --no-dev --no-hashes \| uvx pip-audit -r /dev/stdin` | `osv-scanner scan -L uv.lock` also works. |
| poetry | `poetry export --with dev -f requirements.txt \| uvx pip-audit -r /dev/stdin` | without `--with dev` | |
| pip | `uvx pip-audit -r requirements.txt` | same | |
| Go | `govulncheck ./...` (`go run golang.org/x/vuln/cmd/govulncheck@latest ./...`) | same | Reports only reachable vulnerabilities; also check the `go` directive's toolchain line. |
| Cargo | `cargo audit` (`cargo install cargo-audit --locked` if missing; not in a scan-only run when it is missing) | same | `cargo deny check advisories` where `deny.toml` exists. |
| Ruby | `bundle exec bundler-audit check --update` (not in a scan-only run: `bundle exec` evaluates the Gemfile) | same | |
| PHP | `composer audit` | `composer audit --no-dev` | |

Any lockfile: `osv-scanner scan -r .` is a stack-neutral cross-check when Docker or the tool is
available (`docker run --rm -v "<export>:/src:ro" ghcr.io/google/osv-scanner:<version>@sha256:<digest> scan -r /src`,
pinned by digest, on a clean export, read-only).

## 3. Container images

- **What to scan:**
  1. the images the last release published (the registry tags the deploy uses);
  2. every third-party image in the production compose, Helm chart or manifest;
  3. the base images of each Dockerfile's final stage, freshly pulled.
- **Why the published image can be worse than its base:** the release image froze the base as
  it was on build day. Rebuilding picks up a newer base only when the tag floats.
- **Why a fresh base can still be vulnerable:** official images (temurin, nginx, node,
  postgres) are rebuilt on their own cadence and regularly lag the distribution's security
  repository by days to weeks. Compare the scan's "fixed version" with what the fresh base
  ships. If the fresh base is still behind, the fix is an OS-upgrade layer (§5), not waiting.
- **Floating tags** (`postgres:16`, `traefik:v3`, `nginx:alpine`) refresh only when the host
  pulls. Check whether the deploy path pulls (`docker compose pull`, `--pull always`) before
  claiming a redeploy will patch them.
- **Digest-pinned images** need the digest moved: a newer tag's digest, or the same tag's
  current digest (`docker buildx imagetools inspect <ref>` prints it). Renovate's
  `pinDigests` and Dependabot's docker ecosystem both propose digest moves when configured.
- **Statically linked binaries inside images** (for example `gosu` in `postgres`) report old
  Go standard-library CVEs that the image maintainers accept. Note them; do not rebuild
  third-party images to clear them.
- **Support lines:** check that each pinned major or minor line still gets security fixes
  (Traefik's deprecation page, the PostgreSQL versioning policy, endoflife.date). An expired
  line is a finding even with zero CVEs today.

## 4. GitHub Actions

- Unpinned third-party actions (`uses: owner/action@v3`) are a supply-chain finding. Pin to a
  full commit SHA with the version in a comment.
- An action whose tags were rewritten upstream is a finding even when pinned. Check the
  repository's instruction files for actions they ban.

## 5. Fix techniques

Prefer the technique with the smallest lockfile diff that fixes the finding.

- **Direct dependency:** bump it within its range, or raise the range when the fix needs it.
- **Transitive dependency whose parents' ranges already admit the fix:**
  - pnpm: add a temporary `overrides` entry (scoped by major where several coexist, for example
    `'cross-spawn@7': ^7.1.2`), `pnpm install`, remove the entry, `pnpm install` again. The
    lockfile keeps the fixed version. Keep the override only when a parent pins the
    vulnerable version exactly, with a comment naming the advisory and when to drop it.
  - npm: `npm update <pkg>`; if it stays, an `overrides` entry.
  - yarn: `yarn up -R <pkg>`.
  - uv: `uv lock --upgrade-package <pkg>`. poetry: `poetry update <pkg>`.
  - Cargo: `cargo update -p <crate> --precise <version>`. Go: `go get <module>@<version>` then
    `go mod tidy`.
  - Maven/Gradle: raise the managing BOM, or add a version property or constraint with a
    comment, and drop it once the BOM manages a newer version.
- **Transitive dependency whose parent caps it below the fix:** update the parent within its
  range when a newer parent moved its own range (for example typescript-eslint 8.74 moved
  minimatch from ^10 to ^11). Otherwise record an exception with a reason, or ask (gate 3)
  when it ships to production.
- **Image OS packages:** add an upgrade layer to the final stage:
  `RUN apt-get update && apt-get upgrade -y --no-install-recommends && rm -rf /var/lib/apt/lists/*`
  (Debian/Ubuntu) or `RUN apk upgrade --no-cache` (Alpine). Declare a build argument that
  changes with every build (the commit SHA or release id the CI already passes) right before
  that step and use it in the `RUN`; otherwise the build cache replays the first build's layer
  forever (§ 6). Distroless images have no package manager: move the base digest instead.
  A binary the base image ships outside any package (for example `/usr/bin/pebble` in Ubuntu
  26.04 images) is never reached by an upgrade; if the application does not run it, delete it in
  the final stage.
- **Release-age guards:** `pnpm install` honours `minimumReleaseAge`, Dependabot does not. When
  a fix is younger than the guard, take the newest fixed version that is old enough. An
  exact-version entry in the project's exclusion list (`minimumReleaseAgeExclude`) bypasses the
  guard and needs gate 3: ask, quoting the version's age and a summary of its diff.

## 6. Traps seen in practice

- **A framework bump turns a security pin into a downgrade.** A `<tomcat.version>11.0.25` pin
  added when the BOM managed 11.0.24 silently held Tomcat at 11.0.25 after the BOM moved to
  11.0.27. After every framework or BOM bump, list the override pins and compare each with the
  new managed version (`mvn dependency:tree`, `pnpm why`, `gradle dependencies`).
- **A library bump removes a transitive dependency that tests used.** springdoc 3.2 replaced
  swagger-core 2 (Jackson 2) with swagger-core 3 (Jackson 3), and a test that imported Jackson
  2's `ObjectMapper` stopped compiling. Run a clean test compile, not an incremental one.
- **A framework minor moves an extension point.** Spring Security 7.2 began validating OAuth
  authorization requests in a new pre-validation filter as well as in the provider. A custom
  validator set on the provider alone stopped applying, and only an integration test that
  drove the customized case caught it. When a test that exercises a customization fails after
  a framework bump, diff the framework classes the application customizes between the two
  versions (download both `-sources.jar` files) before changing application logic, and look
  for a new configuration method that replaces the old hook.
- **A cached OS-upgrade layer ships the packages of the first build.** A `RUN apk upgrade` or
  `apt-get upgrade` step with an unchanged instruction and parent is replayed from the build
  cache, and CI builds with a persistent cache (`cache-from: type=gha`, `mode=max`) replay it on
  every release. A mealer frontend image built a week after the step was added still had the
  first build's busybox; the backend image was fresh only because a `GIT_SHA` build argument
  preceded its step. Put a per-build argument before the step, and check the `image created`
  date in the scan of a fresh build.
- **Paired libraries:** some bumps only work together (a crypto provider and the library that
  bundles its sibling modules, a framework and its plugin). The repository's instruction files
  often record the pairs; check them before splitting a pair across releases.
- **API contract drift:** OpenAPI/GraphQL generators often change the emitted document on a
  minor bump. Regenerate the committed contract and clients, then let the drift check judge.
- **A re-resolve can duplicate a type package.** Re-resolving one transitive dependency left
  two `csstype` copies (one under `@types/react`, one under `@mui/system`), and MUI's `sx` prop
  stopped accepting `React.CSSProperties`. Tests and builds stayed green; only `typecheck` saw it.
  Run the typecheck after every lockfile change, and deduplicate with the temporary-override
  technique.
- **Targeted reruns do not replace the full gate.** After fixing what a full run found, run the
  full gate once more on the final commit: a framework bump can change test ordering, and an
  order-dependent test surfaces only in the full run.
- **Stale PR CI:** red checks on old PRs usually come from an outdated base or expired logs.
  Re-verify locally on the combined set; do not chase each old failure.
