# Continuous integration

Every workflow in `.github/workflows`, what triggers it, what it gates, and what it caches. To run these checks yourself, see [Reproduce a CI failure locally](reproduce-ci-locally.md). For the release *decision* - versions, tags, trusted publishing, and retry procedures - see the [release guide](../../.github/RELEASING.md).

<!-- START doctoc -->
## Table of contents

- [The workflows at a glance](#the-workflows-at-a-glance)
- [`ci.yml` - the required gate](#ciyml---the-required-gate)
  - [Jobs](#jobs)
  - [Identify data builds](#identify-data-builds)
  - [Performance budgets](#performance-budgets)
  - [Tag runs](#tag-runs)
  - [Deploy channels](#deploy-channels)
    - [Markdown for page URLs](#markdown-for-page-urls)
    - [Edge caching](#edge-caching)
- [Shared building blocks](#shared-building-blocks)
  - [`.github/actions/setup-build-env`](#githubactionssetup-build-env)
  - [`.github/actions/wasm-cache`](#githubactionswasm-cache)
  - [`.github/actions/webapp-build-cache`](#githubactionswebapp-build-cache)
  - [`.github/actions/fuzz-cache`](#githubactionsfuzz-cache)
  - [`.github/actions/build-cli-platform`](#githubactionsbuild-cli-platform)
  - [`.github/actions/docker-build-arch` and `docker-manifest`](#githubactionsdocker-build-arch-and-docker-manifest)
  - [`.github/actions/attest-retry`](#githubactionsattest-retry)
  - [`.github/cli-platforms.json`](#githubcli-platformsjson)
  - [macOS support floor](#macos-support-floor)
  - [`scripts/ci/assert-jobs.mjs`](#scriptsciassert-jobsmjs)
  - [`scripts/ci/assert-webkit-jobs.mjs`](#scriptsciassert-webkit-jobsmjs)
  - [`scripts/ci/classify-changes.mjs`](#scriptsciclassify-changesmjs)
  - [`scripts/ci/resolve-wasm-run.mjs`](#scriptsciresolve-wasm-runmjs)
  - [`scripts/ci/resolve-tag-release-pull.mjs`](#scriptsciresolve-tag-release-pullmjs)
  - [`scripts/ci/fetch-verified-wasm.mjs`](#scriptscifetch-verified-wasmmjs)
  - [`scripts/ci/reuse-main-wasm.mjs`](#scriptscireuse-main-wasmmjs)
  - [`scripts/ci/wasm-manifest.mjs`](#scriptsciwasm-manifestmjs)
  - [`scripts/ci/rerun-infra-failures.mjs`](#scriptscirerun-infra-failuresmjs)
  - [`scripts/ci/nightly-alert.mjs`](#scriptscinightly-alertmjs)
  - [`scripts/ci/wait-until-night.mjs`](#scriptsciwait-until-nightmjs)
  - [`scripts/ci/npm-publish-package.mjs`](#scriptscinpm-publish-packagemjs)
- [Release fan-out](#release-fan-out)
  - [The release reuses the release pull request's CLI binaries](#the-release-reuses-the-release-pull-requests-cli-binaries)
  - [The release reuses the release pull request's emulator runtimes](#the-release-reuses-the-release-pull-requests-emulator-runtimes)
  - [Containers reuse what the fan-out already built](#containers-reuse-what-the-fan-out-already-built)
  - [The container build runs before the gates, the push waits for them](#the-container-build-runs-before-the-gates-the-push-waits-for-them)
  - [Multi-arch images](#multi-arch-images)
  - [Draft-first releases](#draft-first-releases)
  - [Package managers publish last](#package-managers-publish-last)
  - [Prerelease routing](#prerelease-routing)
  - [Build provenance](#build-provenance)
    - [Testing it without cutting a release](#testing-it-without-cutting-a-release)
- [Actions cache budget](#actions-cache-budget)
  - [Why the Docker build cache is not in this budget](#why-the-docker-build-cache-is-not-in-this-budget)
- [Secrets](#secrets)
- [Gotchas](#gotchas)
- [Additional correctness evidence](#additional-correctness-evidence)
  - [Interpretation and exclusions](#interpretation-and-exclusions)

<!-- END doctoc -->

## The workflows at a glance

| Workflow | Trigger | Red build blocks a release? | Purpose |
| --- | --- | --- | --- |
| `ci.yml` | PR, push to `main`, `v*` tags, nightly, manual | **Yes** | Build, lint, test, deploy the webapp; nightly and the release PR also run fast quality signals and the full native matrix |
| `pull-request.yml` | PR (open/reopen/sync/edit), PR comment | **Yes** | The required `CLA Signed` and `PR Title Lint` checks |
| `release-notes-status.yml` | PR (open/reopen/sync/base change), push to `main`, a Dependabot CI run finishing, schedule | **Yes** | The required `Release Notes Current` status: fails an open release pull request whose notes miss a change on `main` |
| `merge-conflicts.yml` | PR (open/reopen/sync/base change), branch push | No | Posts the `Merge Conflict Check` commit status for open pull requests |
| `dependabot-auto-merge.yml` | Dependabot PR open/reopen/sync | No | Arm native squash auto-merge for patch and minor updates after required checks pass |
| `codeql.yml` | nightly, manual | No | Static analysis into the Security tab |
| `coverage.yml` | weekly at 3 AM Eastern on Sunday, manual | No | Rust + React coverage reports |
| `parity.yml` | nightly, manual | No | Byte parity against live chdman, dolphin-tool, 7-Zip, and Info-ZIP, with a CLI cached on every build input but the workspace version; then that CLI's command timings, and the browser WASM's, against the latest release ([Performance regressions](performance.md#performance-regressions)). A failing night opens a tracking issue |
| `quality-deep.yml` | nightly, manual | No | Mutation sweep, one seventh each night; on Thursday also long fuzzing, sanitizers, Miri, Kani, property checks, and browser lifecycle/resource checks |
| `quality-deep-rotation.yml` | nightly, manual | No | Mutation testing of the containers, CLI, save, and webapp code, one eleventh each week |
| `e2e-nightly.yml` | manual | No | Exhaustive browser E2E, service-worker checks, and published-install smoke tests |
| `cache-cleanup.yml` | completed main-push CI, daily 03:17 UTC fallback, manual | No | Remove closed-PR and superseded Actions caches |
| `wasm-main-cache.yml` | push to `main` that changes a WASM module input | No | Build and cache the WASM module right after the merge, so pull requests do not rebuild it while they wait for `main`'s CI |
| `rerun-infra-failures.yml` | failed attempt 1, 2, or 3 of `ci.yml` or `parity.yml` | No | Rerun the failed jobs, at most three times, when a job never got a runner or lost it |
| `cloudflare-preview-cleanup.yml` | every 6 h, manual | No | Reap stale Cloudflare Pages preview deployments |
| `release.yml` | manual, release PR merge | n/a | Release Please, then the publish fan-out |
| `emulator-runtime.yml` | called by `ci.yml` and `release.yml` | **Yes** | Build and smoke-test the optional Linux, macOS, and Windows ROM runtimes |
| `release-retry.yml` | manual | n/a | Validate a failed/cancelled Release run and rerun its failed jobs and dependents |
| `cargo-publish.yml` | `v*` tag push, manual | n/a | crates.io publish |
| `npm-build.yml` | called by `release.yml` | n/a | Builds and dry-runs the 9 platform packages; identify data and CLI documentation on the draft |
| `npm-publish.yml` | called by `release.yml` | n/a | Publishes the 9 platform packages, launcher, alias |
| `docker-publish.yml` | called by `release.yml`, manual | n/a | CLI + webapp images to ghcr.io (a release moves `nightly` too; pushes to `main` publish `nightly` from `ci.yml`) |
| `attestation-dry-run.yml` | manual | No | Prove the release attest steps and both installers' checks without cutting a release |
| `attestation-dry-run-called.yml` | called by `attestation-dry-run.yml` | No | Prove that attestation permissions survive a reusable-workflow boundary |

`pull-request.yml` posts two required commit statuses against the pull request head: `CLA Signed` and `PR Title Lint`. It uses `pull_request_target` so fork contributions can receive statuses. It reads scripts, configuration, and the allowlist from the base commit; it never executes contributor code.

The title job runs commitlint on the pull request title. Squash merges use that title as the commit subject. [Commit conventions](commits.md) owns the title format.

The CLA gate checks all contributors against [CLA version 2.0](../../CLA.md). Exempt logins come from `.github/cla-allowlist.txt`; signatures live in `signatures.json` on the `cla-signatures` branch. Each signature records the CLA version and a commit-pinned document URL.

A signing comment must contain the signing phrase on its own line. Matching ignores case, repeated whitespace, trailing punctuation, and supported Markdown delimiters. Quoted text and text with other words do not sign. Editing or posting a comment retries the check. An edit can sign only when the editor is the comment's author. Unlinked commit authors are reported as `unlinked:<name>`.

| Signal | Meaning |
| --- | --- |
| `CLA Signed` | All contributors signed or are exempt. An unsigned verdict fails this status. |
| `CLA Check` job | The gate ran successfully. API or signature-file errors fail the job; an unsigned verdict does not. |

Branch protection requires the status, not the job. Comment-triggered jobs attach to the default branch, but the script posts the status to the pull request head. Job and status names must remain distinct so the required-check picker cannot bind the wrong one. `scripts/ci/cla-gate.test.mjs` checks the gate against a local HTTP API fixture.

Coverage is deliberately sampled weekly rather than repeated after every green `main` build. It restores the source-exact production WASM cache and builds on a miss, so the report still covers the current commit; manual runs use the same path.

Title text enters commitlint through stdin from an environment variable, never through shell interpolation or `GITHUB_OUTPUT`. Editing the title reruns the check. The workflow log identifies a rejected rule.

`release.yml` creates or refreshes a release pull request only on manual dispatch. Pushes to `main` still run CI and can publish nightly images and deployments; they do not start a stable release. Manual dispatch avoids repeated release-branch updates and cancelled CI runs after each merge.

The release workflow requires a successful `CI gate` job in the latest push or manual `CI` run on the exact main commit. The run's own conclusion does not count, so an advisory job that times out does not block a release. It then creates or refreshes the release pull request. If main moves while Release Please runs, the job adds a commit that fails `Release Notes Current` and asks you to run it again. The screenshots reuse that run's `wasm-prod` artifact when changed-path classification produced one and its signed provenance verifies (see [`scripts/ci/resolve-wasm-run.mjs`](#scriptsciresolve-wasm-runmjs)); otherwise the job rebuilds WASM from source (~6.5 min). Merging the release pull request is what sets `release_created` and unlocks the publish jobs.

The release job restores the identify packs from main's cache instead of rebuilding them (about 2.5 minutes), and keeps every commit it makes (metadata sync, changelog, screenshots) local until one final push: each push to the release branch starts a full CI run, and a run started by an earlier push had to be cancelled, with the replacing run waiting for the cancellation to finish. The screenshots are built from the release pull request's own tree, not main's `webapp-dist`, because the masthead in `apply-page-*` shows the release version.

Release screenshot capture waits for loaded tutorial state and visible capture targets instead of instructional text. It runs four captures at a time, each in its own browser: two guided Apply captures in one shared browser lose their staged practice files. After a failure, no new capture starts. Each capture logs its duration. On failure, the log includes the route, target, page text, and browser errors; the workflow uploads a failure screenshot and server log as `screenshot-failure-diagnostics` for seven days.

The dispatch takes a `highlights` input: the release notes a person wrote, one per line, drafted by the `release` skill in `.agents/skills/release/SKILL.md` (`/release` in Claude Code, `$release` in Codex) from the commits since the last tag. `scripts/aggregate-release-changelog.mjs` then shapes the version's `CHANGELOG.md` section:

- It places the highlights under `### Highlights` at the top.
- It wraps every Release Please entry except a `⚠ BREAKING CHANGES` group in a collapsed `All changes` block, with `Internal` collapsed again inside it.
- It links the version heading to the tagged release and puts a `Compare` link to the commit range first inside `All changes`.
- It mirrors the section into the pull request body, which Release Please copies into the GitHub release on merge.
- It ends the release notes, before the closing `---` line, with a line asking for a GitHub star or support. `CHANGELOG.md` does not get it.

Release Please rewrites the branch and the body on every dispatch, so the script also keeps the highlights in a marked comment on the pull request. It restores them when a later dispatch leaves the input blank. The webapp's What's new page reads the same file: it shows each release's `Highlights` and any breaking changes, and keeps every other group under a collapsed `All changes` block with its own `Compare` link. The update banner leads with the first highlight of the newest release it announces, both while a newer deploy waits for a reload and on a returning visitor's first load of a newer release; What's new then marks the releases that visitor missed as new.

> **`main` is protected by the active `main protection` ruleset.** Pull requests must use squash merge. They must pass `CI gate`, `PR Title Lint`, `CLA Signed`, and `Release Notes Current`.
>
> The ruleset has no bypass actors, so a status that is never reported blocks the merge outright. That is why the required CI name belongs to the one gate job that always runs, never to a job that path classification can skip or drop from a matrix. It is also why `CLA Signed` comes from a workflow that can be rerun rather than an app that cannot.

## `ci.yml` - the required gate

```text
changes ── changed paths -> rust / rust_lint / webapp / webapp_browser / webkit_e2e /
        │                    wasm_runtime / security / repo_lint / fuzz / docker legs
        └── (same job) identify-data artifact ── shared packs for selected build and deploy jobs

             ┌── rust-host ─────┐
             ├── rust-lint ─────┤   (+ fuzz workspace build when `fuzz` is selected)
 changes ─────┼── rust-macos ────┼── gate (`CI gate`, the one required check)
             ├── rust-windows ──┤   (macOS and Windows on full native runs)
             └── cli-platforms ─┘   (9 release targets nightly; 1 on PRs and main pushes)

changes ──── webapp-static ───── gate (lint, unit tests; does not wait for wasm)

         ┌── webapp-lighthouse ───┐ (audit)
         ├── webapp-wasm-browser ─┤ (direct WASM browser suite; its own flag)
         ├── webapp-browser ──────┼── gate
         ├── webapp-e2e ──────────┤
         ├── webapp-webkit-e2e ───┘ (2 legs; browser + WebKit skip guide-only PRs, WebKit runs on PRs for WebKit paths or full runs, and on the nightly, never on main pushes)
wasm ────┤ (module + production bundle + chunk guard)
         └── deploy ── Cloudflare Pages, one leg per channel (non-gating)
                 ↑
           changes ── ref -> channel list

             ┌── repo-lint ───────────┐ (+ advisory scans, warn only, when `security` is set)
changes ─────┼── docker (0-4 legs) ───┼── gate
             ├── wasm ────────────────┤
             └── docker-prebuilt ─────┘ (via wasm: the release COPY path;
                                          PRs need an image-side change)
                    │      │
                    │      └── docker-prebuilt-nightly ┐ manifest list + attest
                    └───────── docker-nightly ─────────┘ (main pushes only)

```

### Jobs

| Job | What it does | Reported through |
| --- | --- | --- |
| `changes` | Classifies the diff, plans the Docker and deployment matrices, and prepares identify data | every job |
| `repo-lint` | actionlint, shellcheck, hadolint, markdownlint, the CI script tests, and the leaf root script tests; `cargo deny advisories` and `npm audit` when `security` is set | `CI gate` (the advisory scans warn only) |
| `docker` | Builds the CLI and webapp images from source; pushes CLI `nightly` digests on `main` | `CI gate` |
| `docker-prebuilt` | Builds the webapp image from the `wasm` bundle; pushes webapp `nightly` digests on `main` | `CI gate` |
| `docker-nightly`, `docker-prebuilt-nightly` | Join each image's digests into its `:nightly` manifest list | not required |
| `wasm` | Builds the production WASM module and webapp bundle, then runs the worker runtime chunk guard | `CI gate` |
| `wasm-attest` | Signs a checksum manifest of the `wasm-prod` artifact on `main` pushes and the release pull request, so the release can [reuse the module](#scriptsciresolve-wasm-runmjs) | not required; `CI gate` waits for it |
| `rust-lint` | fmt, libarchive bindings, clippy, thread guards, licenses, dependency policy, fuzz build | `CI gate` |
| `rust-host` | Linux Rust tests, typegen drift, man page manifests, and `cargo publish --dry-run` | `CI gate` |
| `rust-macos`, `rust-windows` | Rust tests on macOS and Windows (full native runs only) | `CI gate` |
| `cli-platforms` | Builds and smoke-tests the native release targets | `CI gate` |
| `cli-linux-arm64` | Runs the cross-built arm64 musl binary on a native arm64 runner | `CI gate` |
| `cli-release-attest` | Attests the release pull request's CLI binaries so `release.yml` can verify and reuse them | not required; `CI gate` waits for it |
| `emulator-runtime` | Builds or reuses the native emulator runtimes and smoke-tests them | `CI gate` |
| `emulator-runtime-publish` | Publishes newly built runtimes on `main` pushes | not required |
| `emulator-runtime-attest` | Attests the release pull request's emulator runtimes so `release.yml` can verify and reuse them | not required; `CI gate` waits for it |
| `quality-fast`, `quality-reference` | Nightly architecture, verification, and pinned-reference checks | `CI gate` (nightly and release PR) |
| `save-collection` | Opens, edits, and rereads every save of a public collection ([save editor checks](save-editor.md#real-save-collection)) | `CI gate` (nightly and release PR) |
| `quality-analysis` | Mutation and fuzz signals on nightly and manual runs | not required (advisory) |
| `webapp-static`, `webapp-lighthouse`, `webapp-wasm-browser`, `webapp-browser`, `webapp-e2e`, `webapp-webkit-e2e` | Webapp lint, unit, browser, and E2E suites and the Lighthouse audit; all but `webapp-static` use the prebuilt module | `CI gate` |
| `wait-webapp-bundle` | On a tag push, waits for `main`'s `save-webapp-bundle` so deploy legs can reuse its tested bundle | not required |
| `deploy` | Cloudflare Pages deployments | not required |
| `gate` | Asserts every gating job against its selection flag; reports `CI gate` | branch protection |
| `nightly-alert` | Opens, updates, or closes the nightly tracking issue and a separate advisory-quality issue; runs on the `schedule` event only | not required |
| `save-webapp-bundle` | Saves a bundle built on `main` after `gate` passes, for deploys that build none | not required |

- **`changes`** classifies the pull request or push diff once. It also plans the Docker and deployment matrices; deployment planning is a non-gating step on this runner.
  - Rust and vendored C changes select Rust, webapp integration, and the direct WASM browser suite. Rust test, bench, and example sources select the Rust jobs alone, because they enter neither the WASM module nor the release binary. JSON case tables directly in a crate's `tests/fixtures/` also select `webapp-static`, whose unit tests read them, but not `webapp-browser` or `webapp-webkit-e2e`.
  - Browser runtime, worker, and storage changes also select that direct WASM suite; UI-only changes do not. Webapp-only changes restore the exact cached WASM module.
  - Dependency manifests select the advisory scanners. Workflows, composite actions, shell scripts, Dockerfiles, and Markdown select the plumbing lint.
  - Published documentation also selects the webapp checks because Vite renders those pages. A pull request that changes only published guide Markdown keeps `webapp-static` and Chromium `webapp-e2e` (rendering, accessibility, links) but skips `webapp-browser` and `webapp-webkit-e2e` through the `webapp_browser` flag; screenshots, samples, and schemas under `docs/` are webapp assets and keep both. Unpublished notes select repository lint unless their location also matches a Rust, package, or build-input rule. `docs/reference/cli.md` also selects Rust, because a CLI smoke test compares it with `extract --help`.
  - A pull request runs `webapp-webkit-e2e`, through the `webkit_e2e` flag, when it changes a WebKit-specific webapp input. It also runs it when the change runs everything (see below). Those inputs (all under `packages/rom-weaver-webapp/`) are the OPFS runtime (`src/wasm/browser-opfs-*`), browser storage (`src/storage/browser/`), the WebKit shim (`src/platform/shared/webkit-runtime.ts`), the E2E runner (`scripts/run-webapp-e2e.mjs`), and `package.json` and `package-lock.json`, which pin Playwright's WebKit build. Every other change skips it on the pull request, because the macOS queue would set how long the pull request waits. Pushes to `main` skip it too. `main` pushes queue one at a time, so a WebKit leg waiting for a macOS runner would hold later pushes. The nightly schedule runs it for any webapp change since the last green nightly. Manual runs and the release pull request keep it for every webapp change. So a WebKit-only regression surfaces on the next nightly, not on its pull request or push. Tag pushes never run it.
  - Crate Markdown (`crates/**/*.md` outside `vendor/`) selects Rust only: no crate embeds it, so it is not a WASM compiler input. Crate LICENSE files stay inputs because the module's attribution bundle copies them.
  - `tests/fixtures/` selects Rust as well as the WASM runtime suite. `fuzz/` selects `rust-lint` alone, which then builds the separate fuzz workspace. `design/` selects the webapp checks, whose `webapp-static` lint runs `brand:check`.
  - Manual runs and changes to CI, coverage, the toolchain, or the classifier run everything. `emulator-runtime.yml` is the exception: only the `emulator-runtime` job calls it, so a change to it selects that job and `repo-lint`. A pull request's `ci.yml` edit can stay inside the `emulator-runtime`, `emulator-runtime-attest`, `emulator-runtime-publish`, or `deploy` job. Those jobs alone then classify it. `scopeCiWorkflowEdits` in `classify-changes.mjs` compares each job's lines at the base and head. The emulator jobs select the emulator legs and `repo-lint`. `deploy` selects `repo-lint`; it follows the `wasm` job that every same-repository pull request runs. An edit to the lines before `jobs:`, to any other job, or one that adds, removes, or renames a job still runs everything. CI script tests run in `repo-lint`, so a change to one does not select compiled stacks.
  - Known deployment and release-time helpers use that same path. CLI and Docker matrix helpers select their consumers, and unknown CI helpers keep the full selection.
  - Leaf root scripts (`ROOT_LEAF_SCRIPTS` in `classify-changes.mjs`: most `quality-*` checkers and local worktree, commit-message, and Markdown tools) select `repo-lint` only; its `Leaf script tests` step runs their tests without webapp dependencies. Every other root script keeps the webapp selection, because builds import them or their tests need webapp packages.

  `changes` also restores or builds the ROM identification packs once when a selected job or deployment needs them, and uploads the tree as the `identify-data` artifact. Rust, WASM, Docker, browser, and deployment consumers download this same tree. Forks use artifacts from their own run and cannot write the main-branch cache.

  This used to be a separate `identify-data` job. Every consumer already waits on `changes`, so the separate job only added a second wait for a runner (1.5-4 minutes under the concurrency cap) for about eight seconds of warm-cache work. The cost moves to a cache miss: the rebuild then runs inside `changes` and delays every job, including the ones that never read the packs. That is why `changes` has a 30-minute timeout.
- **`repo-lint`** lints the repository's own plumbing: `actionlint` over the workflows and composite actions, `shellcheck` over every tracked `.sh`, `hadolint` over the Dockerfiles, and `markdownlint-cli2` over owned Markdown. It also runs the CI script tests and the leaf root script tests.

  It lints every tracked file of those kinds rather than the diff. So it is selected by whether anything of those kinds changed at all - workflows, composite actions, `.github` YAML at any depth, any `*.md`, any `*.sh`, any `*.mjs`, any Dockerfile, `.config/hadolint.yaml` - not per file. It installs the pinned Node dependencies, no other language toolchain, and compiles nothing, so it reports in well under a minute instead of hiding behind a build job. `actionlint` shells out to `shellcheck` for `run:` blocks, which is why both are in its `tools:` list.
- **`docker`** builds the CLI binary and the webapp image **from source**, so a broken Dockerfile fails here rather than at the moment it blocks a release publish. An unselected leg is absent from the matrix entirely rather than starting a runner to skip its own steps. That is why the required check name is the `gate` job and not the legs.

  **Identify data.** Both images stage the architecture-independent identify tree rather than rebuilding it inside Docker. Each leg downloads the identify-data artifact prepared once for this run; the CLI leg then writes the release tree from it with `build-identify-release-data.mjs --tree-only`, and the webapp leg copies the packs as they are. Every leg passes `IDENTIFY_DATA=prebuilt`. The webapp Dockerfile selects and validates that tree before either WASM stage runs, so attribution sees the staged packs and a cache hit does not regenerate them; the default source path builds the packs at the same point.

  **Smoke browser and one compile.** The amd64 webapp legs (here and in `docker-prebuilt`) smoke with the Chrome that ships on `ubuntu-24.04` (`ROM_WEAVER_SYSTEM_CHROME=1`, honoured by `docker-smoke.mjs`) and download no Playwright browser; arm64 runners have no Chrome, so only those legs run `playwright install --with-deps`. The CLI Dockerfile builds the binary and the `generate_manpages` example in one `cargo build`, so the workspace crates compile once. The dev-dependencies request the same features as the normal ones, so the binary's dependency features do not change.

  **Selection.** A pull request selects the CLI leg for its Dockerfile, Cargo manifests, toolchain configuration, and shared image plumbing - not for an ordinary `.rs` edit that the Linux release-package leg already compiles. A production Rust push to `main` selects it again so the nightly CLI image still tracks every binary change. The webapp source leg runs only when its image plumbing changes: the Dockerfile, `.dockerignore`, `docker-compose.yml`, the `nginx/` configuration, the Docker compression script, the entrypoint script, the self-hosting guide, `ci.yml`, `docker-publish.yml`, or either shared Docker action. Ordinary webapp changes use the release-equivalent prebuilt smoke below.

  **Architectures.** Each selected image expands to one leg per architecture - amd64 on `ubuntu-24.04`, arm64 on `ubuntu-24.04-arm` - so nothing here runs under emulation; see [Multi-arch images](#multi-arch-images). On a **pull request** the two architectures are selected separately: editing an image definition (its Dockerfile, `.dockerignore`, `docker-compose.yml`, `docker-publish.yml`, or a shared Docker action) builds both, while a change to an image's compile inputs alone - a lock bump, an arch-neutral runtime config - builds amd64 and stops there. Whatever an architecture can break on its own lives in the image definition: the webapp image's arm64 WASI SDK and binaryen checksums, the per-arch cache ref, the exporter.

  This reduces pull-request build cost; architecture-specific compile failures can still appear in the full matrix after merge. Every other event - a push to `main`, whose legs feed the `nightly` manifest lists, and a manual dispatch - builds both architectures of whatever it selected at all.

  **Publishing.** On `main`, source builds also refresh their registry cache, and the **CLI legs push `ghcr.io/rom-weaver/rom-weaver-cli:nightly`** by digest, for `docker-nightly` to tag; that image is the image half of the nightly deploy channel. A pull request never pushes, because a fork's token cannot write to the registry. The webapp leg does not publish: it compiles its own wasm, so its bundle is not the one nightly.rom-weaver.com serves; that image comes from `docker-prebuilt` below. The CLI leg additionally smokes the `BINARY=prebuilt` release path with a stub binary whenever it is selected.

  **Why not `DIST=prebuilt`.** `DIST=prebuilt` is not the way to lift the cost here: it skips the entire builder stage (rustup, the pinned WASI SDK and binaryen checksums, `npm ci`, the wasm compile), which is exactly the fragile half this job exists to test. The CLI image has no wasm in it at all - it is `cargo build --release -p rom-weaver-cli`, and CI publishes no Linux release binary to reuse.

  **Reusing the WASM module.** The webapp leg does reuse the **wasm module**, which is a narrower thing. It restores the same source-exact cache the `wasm` job uses. The restore is read-only: the leg never builds the module, so claiming the key on a miss would deny it to the job that does.

  On a hit the leg passes `WASM=prebuilt`, which takes the module out of the build context instead of compiling a second identical copy. That compile took about 390 s and was the whole tail of an uncontended run. Everything else still builds from source. The toolchain layers still verify this architecture's WASI SDK and binaryen checksums, and a miss compiles as before.

  **Both architectures on eligible pull requests and pushes.** ARM pull requests can restore a source-exact module from main or an earlier run of the same PR. ARM pushes to main can restore one from main. ARM compiles from source when the pull request or pushed range changes the image plumbing: the webapp `Dockerfile`, `.dockerignore`, the `ci.yml` lines before `jobs:`, its `docker` job, or a local action that the head commit's `docker` job calls directly with `uses: ./.github/actions/<name>`. An unavailable diff base also forces source compilation, as does a `ci.yml` or action change when the head commit has no readable `docker` job. Any other change, elsewhere in `.github/` or the build context, leaves the choice to the cache key, which hashes the module's inputs. A `docs/development/` edit is in the build context but not a module input, and `.dockerignore` keeps `.github/workflows/release.yml` out of the image, so both reuse the module. An edit to `.github/actions/setup-build-env`, which the `wasm-cache` key hashes, misses the cache and compiles.

  The cache key ignores the workspace's own version (see [`.github/actions/wasm-cache`](#githubactionswasm-cache)). A release-PR run can then restore main's module when compiler inputs are unchanged. Manual ARM builds retain source compilation, as do cache misses and main pushes whose range changes the image plumbing.

  There is deliberately no `needs: wasm` edge - the `docker` matrix carries the CLI legs too, and they want nothing from wasm; an edge would queue them behind a six-minute build. `WASM=prebuilt` and `IDENTIFY_DATA=prebuilt` both refuse to build if their input is not actually staged, so a mis-wired caller fails loudly instead of shipping whatever `COPY . .` happened to carry.
- **`docker-prebuilt`** builds the webapp's `DIST=prebuilt` release path. It consumes the real `webapp-dist` artifact `wasm` uploads, so `compress-static-assets.mjs` runs over the real bundle. It copies `wasm`'s artifact instead of building the webapp, and restores Static Web Server from the webapp's per-architecture buildcache that `docker` writes on `main`, so it compiles Static Web Server only when that stage changed. It logs in to GHCR on every event to read that cache, and writes it never. `compress-static-assets.mjs` compresses files in parallel on the libuv thread pool, with the same quality-11 parameters, so the sidecars match a sequential pass byte for byte.

  **Nightly publisher.** The webapp's nightly image is published here and not from the `docker` leg, because this job wraps the exact artifact `deploy` ships to nightly.rom-weaver.com; the image and the site are the same bundle. On `main` it pushes `ghcr.io/rom-weaver/rom-weaver-webapp:nightly`. The CLI equivalent stays in the image-gated `docker` leg instead of starting a separate prebuilt runner.

  **Selection.** Pull requests build amd64 only to prove the release COPY/compression path; `main` builds amd64 and arm64 for the nightly manifest. With no builder stage, a pull request can only fail it for an image reason, so a pull request needs the same image-plumbing selection the webapp source leg takes; a Rust or UI change that rebuilds the bundle and touches no image file skips it. On `main` the webapp stack alone selects it, because there it is not a smoke test but the sole publisher of the webapp `nightly` image, and every new bundle owes that channel one. The bundle is architecture-independent, but the image around it is not (a Node.js compression stage, an Alpine runtime).
- **`docker-nightly`** and **`docker-prebuilt-nightly`** run on `main` pushes only. The build legs above push tagless digests; these join each image's two digests into the manifest list that actually claims `:nightly`, then attest that list. See [Multi-arch images](#multi-arch-images).
- **`wasm`** builds the production WASM module once and shares it with `webapp-lighthouse`, `webapp-wasm-browser`, `webapp-browser`, `webapp-e2e`, `webapp-webkit-e2e`, and `deploy` as an artifact, and with `release` by artifact download. It is the single most expensive step in the pipeline (~6.5 min). The verified module is saved before the webapp build, so a bundle failure cannot discard a valid module cache. A webapp-only change restores it by its source-exact key. A change outside the webapp/runtime stack skips the job outright. It also skips everything downstream that would have consumed the artifact.

  Pull requests can restore only modules that a `main` run saved. `main`'s CI runs one push at a time.

  `wasm-main-cache.yml` builds and saves the module as soon as a merge changes its inputs, outside that queue. It uses the same cache keys, so `main`'s CI normally restores the module as well. If that merge's own CI run starts at once, both build the module. The second save does nothing.

  On non-tag webapp changes it also builds and uploads the production webapp bundle, then runs the worker runtime chunk guard on it as a non-fatal step whose outcome the gate asserts (see [Performance budgets](#performance-budgets)).
- **`rust-lint`** runs the Linux lint and metadata checks: fmt, [libarchive bindings](vendor-code.md#rust-bindings), clippy, whitespace, thread guards, license attribution, `cargo deny` licenses/sources, and unused dependencies. When the `fuzz` flag is set it also runs `cargo check` on the fuzz workspace, which no other job compiles. A `fuzz/` change on a pull request, a change to a path that selects the full matrix (such as `.github/workflows/ci.yml`, `.github/actions/setup-build-env/`, or `.config/mise.toml`), every push to `main`, every manual run, and a nightly with Rust changes set it; an ordinary pull request that touches none of those does not. That is deliberate: the job's cargo cache also covers the fuzz workspace (`cargo-cache-workspaces: . fuzz`), and rust-cache saves only on a cache-key miss, so every run that can save a generation has to compile the fuzz workspace to put its dependencies in it. Pull requests restore that generation, so registry dependencies are not rebuilt. The workspace path crates the fuzz crate depends on, with their build scripts (the `rom-weaver-containers` native build is the long part), still recompile, because a fresh checkout makes their sources newer than the cached build records. A local simulation of this went from 90 s cold to 58 s; the full dependency list is about 230 crates and the fuzz target directory is about 750 MB, which the cache generation now includes. It has its own `rust_lint` flag, which a fuzz change selects without the rest of the Rust group. **`rust-host`** runs the Linux Rust test suite and `cargo publish --dry-run` in parallel with it. The typegen and man page checks run after its tests, with the same profile and features, so they reuse that build. `rust-host` also uses sccache with a store per job, written from `main` and restored read-only elsewhere. rust-cache removes the workspace crates from its saved target directory, so each run otherwise recompiles them. sccache can replay an unchanged library unit, but not a test executable, because it does not cache units that invoke the linker. A `Compiler cache statistics` step prints the hit and miss counts. `rust-lint` does not use it; its clippy units are unmeasured with sccache. Both download the shared identify-data artifact before a task can request the packs.
- **`cli-platforms`** builds and packages the native release targets before release day. The targets are:

  - macOS arm64/x86-64
  - Linux x86-64 GNU plus arm64/i686/x86-64 musl
  - Windows arm64/x86/x86-64 MSVC

  On its target architecture, every binary:

  - verifies a SHA-256
  - round-trips ZIP, 7z, and Z3DS
  - extracts fixed CHD, RVZ, TAR, and RAR fixtures
  - creates and applies every patch format listed in `scripts/verify-cli-platform.mjs`

  Native arm64 runners and OS emulation cover the 32-bit x86 targets. The matrix runs only when Rust or native-package inputs change.

  **Tiers.** **Pull requests and pushes to `main` build only `linux-x64-gnu`** - the entry marked `pr` in [`.github/cli-platforms.json`](#githubcli-platformsjson). The other eight, the native arm64 runtime check (`cli-linux-arm64`), `rust-macos`, and `rust-windows` form the `full_native` tier. That tier runs on the **nightly schedule**, on manual dispatches, and on every release pull request update, so full coverage still lands before anything ships. It left the pull-request path because four Windows legs at 15-19 minutes each held runners that pull requests were queueing for on every merge.

  **Nightly.** The nightly diffs against the last green nightly and selects only Rust and WebKit E2E, so a day with no Rust or webapp input change starts nothing past `Changes`. A webapp change also selects the `webapp` flag, because the `wasm` job builds the bundle WebKit E2E reads only then, so that nightly also runs `webapp-static` and Chromium `webapp-e2e`. It deploys nothing: the channel plan skips the `schedule` event. It has its own concurrency group so a push to `main` cannot replace it while it is pending. Its result is the README's `nightly` badge, and GitHub emails a failed scheduled run to whoever last edited the `cron` line. The nightly also refreshes the per-platform caches the release fan-out restores; a week without a Rust change lets GitHub evict them, which makes the next release build cold rather than wrong.

  **Shared with the release.** Both the target list ([`.github/cli-platforms.json`](#githubcli-platformsjson)) and the build itself ([`.github/actions/build-cli-platform`](#githubactionsbuild-cli-platform)) are shared with the release fan-out. So this job cannot cover a different set of targets - or build them differently - than the one that ships.

  **Compiler cache.** Native Cargo legs also use sccache with a persisted GitHub Actions store per platform package. Main populates it; pull requests and release jobs restore it read-only. Unchanged workspace crate compilations can be reused even though rust-cache removes their target artifacts. Cross-rs legs do not use the host wrapper, and the release profile and final thin-LTO link stay the same; compiler-cache statistics show the actual reuse.
- **`emulator-runtime`** calls `emulator-runtime.yml` for:
  - runtime build changes;
  - the CLI code that drives the runtime (`emulator_runtime`, `rom_test`, and `source_resolution.rs`);
  - the inputs its check reads (the browser core lock, the sample assets, and the Nintendo DS fixture);
  - full runs, including every push to `main`.

  Other Rust changes skip it, except on the nightly. Its matrix uses Ubuntu 24.04, macOS Apple Silicon, and Windows x64 runners. A pull request or `main` push that reuses the published runtime (see Runtime reuse) skips both darwin legs. macOS runners are the scarcest. The nightly and the release pull request run both. A pull request that changes the runtime builds and tests every platform except `darwin-x64`; the `main` push after the merge builds and tests all four before it publishes them. A macOS-only CLI regression therefore shows up in the next nightly, and an Intel-only runtime regression on `main`. The `darwin-x64` leg runs build probes and tests on Apple Silicon under Rosetta, cross-compiles C and C++ with native arm64 `clang -arch x86_64`, and cross-builds an x86_64 CLI. Each runner builds a no-default-features CLI, installs a runtime archive, and runs the ROM screenshot checks. The check also requires every runtime binary to match the CLI's architecture. Windows builds the CLI with MSVC. The required `CI gate` fails when this selected job fails or skips.

  **Runtime reuse.** The runtime key is a hash of `scripts/emulator-runtime/` and the regions of `emulator-runtime.yml` between `# runtime-key: begin` and `# runtime-key: end`. Those regions hold the build legs, planned in the `Runtime key` job. They also hold the steps that install tools for and build the runtime. Steps that build or test the CLI sit outside them. Changing those steps therefore tests against the published runtime, without rebuilding all four. Raise `runtime-key revision` to force a new runtime release. The nightly and manual runs always build from source. Toolchain drift shows up there.

  The release pull request reuses a runtime only when its prerelease is immutable. `main` must also have signed its manifest. The release ships those files, so any other runtime is rebuilt from source. A prerelease tagged `emulator-runtime-ci-<key>` holds every platform's runtime and checksum, plus the one source archive. Each runner downloads its platform's runtime and that archive. It then skips building them.

  Otherwise each runner builds pinned RetroArch. It also builds every core in `scripts/emulator-runtime/sources.json`. Windows uses MSYS2 UCRT64.

  Each uploads the runtime, checksum, and source archive for seven days. Other open pull requests skip the upload because nothing publishes from them. The release fan-out still uploads, although it arrives on a closed-merged pull-request event. The release pull request uploads for 14 days, whether it built or reused the runtime. That upload includes a `build.json` naming the commit it tested. This way, [the release can reuse them](#the-release-reuses-the-release-pull-requests-emulator-runtimes). `release.yml` passes `reuse: false`. A release that cannot reuse them therefore builds from source.

  The CLI build and test steps restore the cargo cache on every platform. The Windows leg caches like `rust-windows`. The other legs save only from `main` through `setup-build-env`. A reused runtime therefore still pays for the changed crates. It does not pay for the whole dependency graph again. The non-Windows legs pass their platform as `cargo-cache-key`. Both darwin legs run on the same `macos-15` image under one job name. With one shared key, each restored the other's target directory. Each then rebuilt its dependencies. The Windows leg's key starts with a generation (`vsdevcmd-2`). rust-cache never replaces a generation whose key matched on restore. Raise it when that leg's build environment changes.

  After a `main` push that had to build, `emulator-runtime-publish` creates that prerelease from the uploads. It also signs and publishes `emulator-runtime-manifest.json`. That names the runtime key, the commit, and each file's digest. `scripts/ci/published-runtime-manifest.mjs` checks it on the release pull request. So a prerelease that someone else created under the same tag is never shipped. Jobs that sign or ship runtimes select them by upload id. Any job in a run can replace an artifact by name. `.github/actions/select-emulator-runtimes` selects a run's own uploads. For a reused release pull request run, `scripts/ci/resolve-emulator-runtime-run.mjs` finds the ids. Only `main` publishes. A pull request therefore never tests against a runtime that another pull request built. Releases are immutable, so each new key leaves a permanent prerelease of about 2.7 GiB.
- **`cli-linux-arm64`** runs the release CLI verification against the `linux-arm64-musl` binary that `cli-platforms` cross-builds, on a native `ubuntu-24.04-arm` runner. It runs only in the `full_native` tier.
- There is **no separate `wasm-check` job**. It ran `cargo check -p rom-weaver-containers --lib` against `wasm32-wasip1-threads`, which `wasm` already compiles as a strict subset (the app build pulls `containers` in with default features), and whose cache key covers every input that could break it - so a cache hit means nothing checkable changed. The check remains part of the broad local `mise run ci` gate.
- **`rust-macos`** runs the Rust test suite on `macos-15` (arm64) in the `full_native` tier only: the nightly schedule, manual dispatches, and release pull requests - the platform the release fan-out ships CLI binaries for, but that nothing previously tested. The fan-out builds the shipped `darwin-arm64` binary on a newer image than this leg tests on (`.github/cli-platforms.json`); what keeps the shipped minimum below both is `MACOSX_DEPLOYMENT_TARGET`, not the runner version - see [macOS support floor](#macos-support-floor). It uses the same mise/setup-build-env path as the Linux jobs. fmt, clippy, typegen, and the policy checks are platform-independent and already gate in `rust-lint`.
- **`rust-windows`** runs the Rust test suite on `windows-2025` in the `full_native` tier only: the nightly schedule, manual dispatches, and release pull requests. Ordinary pull requests and `main` pushes skip it, because it never failed in the 48 pull-request and `main` runs sampled in October 2026 and was on the critical path of CI. The gate rejects failed or skipped Windows tests on full native runs.

  It installs the toolchain with `dtolnay/rust-toolchain` (pin read from `.config/mise.toml`) rather than mise, whose `[env]` exec templates assume a POSIX shell; the release jobs already prove this route on the same image. It does not use the `setup-build-env` action, so it sets `CARGO_INCREMENTAL=0` itself. The workspace dev profile already limits debug info to line tables, which keeps PDB generation cheap. No wasm leg: building the wasm module on Windows is unsupported until the bash compiler shims have a native counterpart.

  The test run phase uses cargo-nextest on every platform leg (the mise legs through the `test-rust` task, Windows via `taiki-e/install-action` at the same pinned version). nextest does not execute doctests, so each leg runs a separate `cargo test --doc` pass rather than silently shrinking the suite. The nextest pass also names the two feature-gated `rom-weaver-cli` example targets (`--example`, beside `--lib --bins --tests`) and enables their `typescript-types` and `wasm-app` features, and the doctest pass uses the same feature set, so the workspace crates compile once per leg.
- **`quality-fast`** and **`quality-reference`** run only on the nightly schedule, a manual dispatch, or a release pull request update (the classifier's `nightly_checks` flag), so they cover what ships. **`quality-analysis`** is advisory (`continue-on-error`) and runs only on the nightly schedule or a manual dispatch (`quality_signals`): the gate never waits on it, and on a release pull request its two runners (up to 90 minutes each) would queue the jobs the gate does wait on. [Additional correctness evidence](#additional-correctness-evidence) describes what each signal checks.
- **`save-collection`** runs on the same events as `quality-fast`. It runs `mise run test-save-collection`, which fetches about 15 MB of saves from GitHub at a pinned commit, so it does not run on ordinary pull requests.
- **`gate`** (check name `CI gate`) is the one aggregator. It fails unless selected jobs succeeded and unselected jobs were intentionally skipped, and it fails if classification itself failed. Each step calls `scripts/ci/assert-jobs.mjs` for one selection flag - plumbing (`repo_lint`, the Docker matrix, the WASM selection, `docker_prebuilt`), `rust_lint`, `rust`, `full_native`, `webapp`, `webapp_browser`, and `wasm_runtime`, plus the nightly quality checks. The `webkit_e2e` step calls [`scripts/ci/assert-webkit-jobs.mjs`](#scriptsciassert-webkit-jobsmjs) instead. Every step runs even after another failed, so a run reports all of its problems at once. `docker-prebuilt` has a flag of its own rather than riding the webapp flag beside `wasm`: a pull request skips it for a webapp change that touched no image file, which the webapp flag would report as a missing job.

  It replaced three aggregates (`Rust`, `Webapp`, `Plumbing`) that each waited for a runner of their own; `Plumbing` waited up to 49 minutes for 9 seconds of work. `scripts/ci/ci-gate.test.mjs` checks that the gate needs every gating job and that each group shares its flag with its jobs' `if:` conditions.
- **Advisory scans** run inside `repo-lint` when the `security` flag is set (dependency-manifest changes), so `repo-lint` runs for that flag as well as its own; each lint step checks `repo_lint` and each scan checks `security`. They execute `cargo deny advisories` and `npm audit`. **Deliberately non-gating** - an advisory can be published against a transitive dependency without any commit of ours, and letting that turn every open pull request red blocks unrelated work. Findings surface as warnings via `scripts/warn-only.mjs`; the steps stay green.
- **`webapp-static`**, **`webapp-lighthouse`**, **`webapp-wasm-browser`**, **`webapp-browser`**, **`webapp-e2e`**, and **`webapp-webkit-e2e`** compile no Rust. All but `webapp-static` consume the prebuilt module, and the browser and E2E suites run in parallel after the `wasm` build. `webapp-static` reads no module, so it starts as soon as `changes` ends.
  - `webapp-static` runs the shared generators once (accents and compiled locales), then the root script tests, webapp script tests, unit tests, and the channel icon determinism check concurrently with buffered per-command output (`test:static`), then lint. It generates the attribution files (`notices.md`, `NOTICE`) itself, because the docs pages and knip read them. `icons:channels` renders the channel icons first, because the unit tests and the Vite config read the files from disk. `icons:channels:check` then renders every icon again in memory and diffs it against the files on disk. The same script is the local form. The job installs no Playwright, and it downloads the `identify-data` artifact because Vite reads the identify index while loading the config for lint.
  - `webapp-lighthouse` runs Lighthouse against the exact bundle from `wasm`, on a runner of its own: the audit is timing-sensitive (total blocking time already sits near its warning threshold), so it cannot share a runner with the CPU-bound unit tests, and the two used to run back to back (~150 s of tests, then ~130 s of audit). On a pull request the audit runs only when the `lighthouse` flag is set: any change that can alter the audited bundle (webapp sources outside its tests, WASM compiler inputs, `scripts/wasm/`, non-leaf root scripts, `design/`, manifests and lockfiles) or any fail-open CI change. Guide Markdown and test-only pull requests skip the audit; other events run it when the change selects the webapp, and release tags never do. It installs no Playwright, and it downloads the `identify-data` artifact the `changes` job prepared, because the Lighthouse runner otherwise rebuilds the identify packs from source for about seven minutes.
  - `webapp-browser` starts the browser suite directly, using Chrome from the Ubuntu runner image, and restores the pinned EmulatorJS files from the Actions cache for the Verify boot test. It runs as a five-leg matrix (`BROWSER_TEST_SHARD=<i>/5`). Every leg computes the same duration-balanced split and runs one fifth of the recorded test time. `fail-fast: false` lets every leg report.

    The split is greedy by recorded seconds from `packages/rom-weaver-webapp/scripts/browser-test-durations.json`. A file without a recorded duration uses its size at the recorded seconds-per-byte. The gate reads `needs.webapp-browser.result`, the worst leg's result, so it fails when any leg fails.

    Each leg starts one Vitest process per file, except the files in `browser-test-storage-free-files.json`, which share one. The first process compiles the locale catalogs. The runner sets `ROM_WEAVER_LINGUI_CATALOGS_COMPILED=1` so the rest reuse them.

    The suite is CPU-bound: on one 4-core runner the file pool kept all four slots busy for 470-800 seconds, depending on runner speed. A failed file is retried alone and serially: first only its failed tests (`-t`), then the whole file if that narrowed run also fails, passes fewer tests than had failed, or no failed test is named, as after a browser crash.
  - The shared patcher test hooks (`installPatcherTestHooks`) do not warm up the wasm runner before each test. The runner pool creates a worker on first use, so tests that never run a command skip the worker and wasm instance. `afterEach` still resets the runner and empties OPFS, and it returns as soon as OPFS is verified empty instead of sleeping.
  - `webapp-wasm-browser` runs the direct WASM/browser contract (`test:browser:wasm`), selected by the `wasm_runtime` flag for conservative runtime inputs only. It has a runner of its own, so it neither waits for the audit nor competes with it for CPU. It and `webapp-lighthouse` each report their suite step's outcome as an output, and the gate checks each one against its own flag.
  - `webapp-e2e` runs on Chromium as a two-leg matrix (`fail-fast: false`) that together run every phase of an unsharded run once. The `a11y` leg (`--a11y`) runs the accessible navigation, accessibility, hydration, and docs page audits. The CSS coverage budget needs the app and docs audits in one run, so they stay in one leg. The `links-journeys` leg (`--links-journeys`) runs the link audit, then the raw and archive journeys and the Chromium stress smoke.
  - `webapp-webkit-e2e` runs on macOS, without the link audit or Chromium stress smoke, as a two-leg matrix (`fail-fast: false`, so both legs report) that together run every phase of an unsharded WebKit run once. The `a11y-app` leg (`--a11y-app`) runs the accessible navigation, accessibility, and hydration audits. The `docs-journeys` leg (`--docs-journeys`) runs the docs page audit, then the raw and archive journeys. One serial run took about 400 seconds, because WebKit starts the docs audit only after the accessibility and hydration audits end. Before the docs audit stopped scanning each guide with axe, the legs took about 180 and 225 seconds of audit time; on Chromium the docs audit alone fell from about 53 to 14 seconds. The gate reads each leg by name (see [`scripts/ci/assert-webkit-jobs.mjs`](#scriptsciassert-webkit-jobsmjs)). `packages/rom-weaver-webapp/scripts/run-webapp-e2e.test.mjs` checks that the two legs partition the WebKit phases and pins what each shard selects, and `scripts/ci/ci-gate.test.mjs` checks that each leg passes its shard to the script. Both files make the same checks for the Chromium legs. Each WebKit leg holds one macOS runner, and the free plan allows 5 macOS jobs at once: an ordinary run now holds 2 and a full native run 3, so overlapping runs can queue for macOS sooner than before.

    A full Chromium run overlaps two lanes. The first runs the audits. The second runs the link audit, then the journeys on their own production preview origin. WebKit runs the lanes in order.

    In both jobs, within the audits, the stateful accessibility page runs on one origin. Hydration and then the docs routes run on another. The docs routes open as separate pages in one browser context, so they share that context's storage. Up to three load at once. On Chromium the docs routes run beside the stateful page. On WebKit they wait until it and hydration finish: with the docs pages loading beside it on the 3-core macOS runner, the stateful page timed out waiting 60 s at its guided Apply step on 2 of 4 runs.

    The docs page audit loads every guide and checks its heading, sample URLs, and hydration, but it does not run axe on each one. Guides share one shell and stylesheet, so `tests/browser/docs-accessibility.browser.test.js` scans one fixture page (`tests/fixtures/docs-a11y-fixture.md`) that uses every element a guide can contain, in both themes at three widths. `tests/unit/docs-a11y-fixture.test.ts` fails when a guide renders an element or `docs-*` class the fixture lacks; add it to the fixture then.

    Playwright’s macOS profiles share OPFS storage but have separate Web Locks. Separate origins keep one audit’s boot cleanup from deleting another audit’s weave inputs. The stateful accessibility page stays whole.

    The job requires `macos-15` or newer. Playwright’s `revisionOverrides` freezes `mac14`/`mac14-arm64` at WebKit revision `2251`. That build rejects protocol settings sent by newer clients.

  **Prebuilt bundle.** Both E2E jobs download `webapp-dist` and use `ROM_WEAVER_E2E_USE_PREBUILT_DIST=1` with `ROM_WEAVER_CHANNEL=prod`; they do not rebuild it, which removes two builds. Hydration, accessibility, and Apply journeys use the same production files as Lighthouse and Docker. Local E2E runs still build by default, and the Chromium archive stress page stays on the dev server because it is a test-only entry point.

  **Retries.** Each E2E scenario retries once in a fresh browser. The retry runs only after a browser crash or connection failure. Assertions and locator timeouts fail immediately. Each attempt logs its outcome and duration, and accessibility scans include per-state timings. Tutorial navigation waits on live step attributes rather than translated step-label text, while retaining the expected step counts and every accessibility scan.

  **Runner count.** The webapp jobs were once spread over more runners and then folded back, because the organisation's concurrent-job cap set the wall clock: a run that spawned more jobs than the cap allowed left jobs waiting in the queue. The slowest webapp jobs then set the wall clock themselves, so `webapp-browser`, `webapp-e2e`, and `webapp-webkit-e2e` run as matrices, and the WASM browser suite has a runner apart from Lighthouse. The node-only checks stay on one runner. The `wasm` runner also owns the production bundle build, which removes one setup and runner but delays its consumers until both artifacts are ready. If jobs start to wait in the queue again, fold shards back before adding more.

  The browser runner script's `BROWSER_TEST_SHARD=<i>/<n>` split drives the CI matrix and works locally too. The E2E matrices pass flags to the E2E script. Chromium gets `--a11y` and `--links-journeys`. WebKit gets `--a11y-app` and `--docs-journeys`. The script keeps its `--links` / `--journeys` / `--journeys-raw` / `--journeys-archive` flags for local use.
- **Main scheduling** shares one concurrency group for pushes and manual runs, with one active run and one pending run. New arrivals replace the pending run without cancelling the active run, so superseded pending commits may not finish validation. Scheduled nightly validation keeps its separate group.

  Pages publication serializes by project and branch; Docker nightly publication serializes by image. Automatic main publishers check newer CI runs after acquiring their slot and skip only when the same destination already has a successful newer publication. Manual deployments and release tags retain their explicit publication policy.
- **Timeouts** are about twice the 95th-percentile duration of recent successful runs (measured October 2026; the CLI targets and Windows from nightly and `main` runs), so a hung job frees its runner within minutes rather than after an hour. Docker keeps 60 minutes because no recent run built the webapp image from source.
- **Deployment planning** runs in `changes` and turns the ref into the list of channels to publish (below). The `deploy` job consumes its outputs without starting a separate planning runner.

  Every first-party pull request deploys a preview, so each one builds the WASM module and webapp bundle even when it changes neither. Labels start no run: branch protection reads the newest `ci.yml` run on a commit, so a run started by a label, even one whose jobs all skip, would hide the real run's `CI gate` and block the merge. Dependabot labels every pull request it opens. Fork and Dependabot pull requests do not deploy because they cannot access the Cloudflare secrets. Main pushes with webapp/runtime changes, tags, and explicit manual deploys also deploy.
- **`deploy`** ships the site, one matrix leg per channel (below). It is `continue-on-error: true`, so a Cloudflare outage cannot turn a green `main` red. It also cannot stop release automation.

### Identify data builds

The producer restores the source-exact pack cache first. On a miss, the builder uses up to four concurrent platform jobs, bounded by the available CPU count. `--jobs` selects a different positive count for local builds. Pack compression uses asynchronous Brotli at quality 11. Results enter the catalog, checksum router, and title index in platform order, independent of completion order.

A separate content cache reuses compressed bytes when their raw content, Brotli parameters, and Brotli library version match. Cache reads decompress and compare the result with the raw input. Corrupt entries rebuild. Entries unused for fourteen days are pruned. CI restores this cache on a pack-cache miss and saves new generations only on `main`; the cache cleanup removes superseded generations. Source archives do not enter the Actions cache.

Build logs show pack-encoding time, compression time or a content-cache hit, and total time per platform. The retained packs and sidecars keep their previous bytes. J2ME, Palm OS, Symbian, PSID music, DOS, ScummVM, and fantasy consoles are excluded from the generated catalog.

### Performance budgets

`wasm` uploads its freshly built production bundle; `webapp-lighthouse` downloads that exact artifact and runs the Lighthouse gates from the checked-in budgets in `packages/rom-weaver-webapp/performance-budgets.json`. Lighthouse scores are 0-1 and timings are milliseconds; crossing an `expected` value emits a warning annotation and crossing the wider `maximum`/`minimum` fails the required `CI gate` check.

The `wasm` job also runs `check:worker-chunk` on the bundle it just built. It asserts the chunk graph (one shared worker runtime chunk, off the first-paint path) and that every JS, CSS, and WASM asset of 1 KiB or more has its `.br` sidecar, not byte sizes: asset sizes have no gate. The step is `continue-on-error`, so a failure does not stop Lighthouse, Docker, or the deploy from consuming the bundle; the gate asserts the step's outcome, which is what makes it required.

The Chromium webapp E2E pass reuses its live axe-core crawl to collect CSS coverage from the served production bundle. It visits the not-found page, Settings, every workflow, candidate selection, reset confirmation, the log dialog, an info popover, a codec menu, patch editing and reordering, and every guided Apply/Create step in both themes at desktop and mobile sizes. It unions the observed rules and fails when unused external stylesheet bytes exceed the `cssCoverage` budget.

The budget is a regression ceiling, not a claim that unobserved rules are dead: progress, result, error, pointer-drag, update, and other conditional states can legitimately remain outside that crawl. Duplicate declarations are covered by Biome's recommended CSS rules, and duplicate selectors are enabled explicitly.

Lighthouse always audits the local build through `scripts/dev-server.mjs preview`, using Lighthouse's default mobile emulation. The audit is the same on every run of `webapp-lighthouse`, fork pull requests included; the `lighthouse` flag decides whether a pull request runs the audit. A Lighthouse run that fails with `NO_NAVSTART` gets up to three attempts, each in a fresh browser; other runtime errors and threshold failures are never retried.

The server speaks HTTP/2, serves the q11 sidecars, applies the built `dist/_headers`, and holds each asset in memory after the first read, which is what makes it a fair stand-in for the edge. One difference remains: the edge compresses JS and CSS per request at a lower quality, so those transfers are smaller here. Measured against the hosted Cloudflare bundle it scores slightly *better*, because HTTP/1.1's ~6-connection cap was the only thing that had made a local audit look slow.

Auditing the deployed preview instead would gate a required check on `deploy`. That job is `continue-on-error: true` precisely so a Cloudflare outage cannot redden a build. It is also not ordered ahead of this job anyway.

Applying `dist/_headers` gives the preview server the same security, cache, and content-signal behavior as Pages. Builds intentionally disable deploy-sensitive `Link` hints, so the preview server does not emit a `103` whose cached hashed URLs could outlive a deployment. The HTML's own stylesheet, modulepreload, and font links remain the render-critical discovery path that production serves.

The `agentic-browsing` category checks `llms.txt`, the accessibility tree, layout shift, and the AI catalog at `/.well-known/ard.json` (with `/.well-known/ai-catalog.json` kept for older consumers). Production serves the catalog and MCP server cards from Pages Functions, so the preview server answers those paths with the same handler. The category's WebMCP audits are not applicable: Chrome exposes WebMCP only behind a flag or origin trial, and the one scored WebMCP audit checks only tools declared on HTML forms, while the app registers its tools in JavaScript.

`wrangler pages dev` is the closer emulator for everything else - it runs `_routes.json` and the Functions for real - but it cannot serve this gate: Early Hints is a zone-level CDN feature rather than part of the Pages runtime, so wrangler never emits a `103`, and it speaks HTTP/1.1 only, which reintroduces exactly the ~6-connection cap this server exists to avoid. It is the right tool for checking `_headers`/`_routes.json`/Function behaviour by hand, just not for timing.

Both tables land in the job summary, and all three runs per route are downloadable as HTML and JSON from the 14-day `lighthouse-reports` artifact, including on a gate failure. Same-repository pull requests additionally get a `Lighthouse report` commit status pointing at a no-index Cloudflare Pages index of those runs, published to the `lighthouse-pr-<number>` branch of the `rom-weaver-preview` project and reaped by `cloudflare-preview-cleanup.yml` on the same terms as the preview itself. Fork pull requests stop at the artifact link, because their read-only token can neither deploy nor publish a status.

To reproduce a run, see [Reproduce a CI failure locally](reproduce-ci-locally.md#match-a-specific-job).

### Tag runs

Release tags (`v*`) trigger this workflow, but every test job carries `if: github.ref_type != 'tag'`. The commit being tagged already passed the same gate on `main`; a tag run exists only to build and deploy the webapp to the channels that tag publishes.

The tag is created minutes after the release pull request merges, usually before `main`'s run for that commit has cached the module. On a cache miss, the `wasm` job finds the merged release pull request whose merge commit is the tagged commit ([`resolve-tag-release-pull.mjs`](#scriptsciresolve-tag-release-pullmjs)) and reuses its CI run's signed module through [`resolve-wasm-run.mjs`](#scriptsciresolve-wasm-runmjs) and [`fetch-verified-wasm.mjs`](#scriptscifetch-verified-wasmmjs), verified against the tagged commit. With no such pull request it tries `main`'s runs of that commit, and it builds from source when nothing verifies.

### Deploy channels

`changes` resolves the channel list from the ref; `deploy` runs one matrix leg per channel, deploying with Cloudflare Direct Upload and reusing the CI-tested WASM artifact rather than spending Cloudflare build minutes on a second toolchain.

With reuse enabled, the wrapper matches the Pages branch and commit before invoking Wrangler. It reuses successful previews, waits for active deployments, and retries failed matching deployments. If the retry API returns HTTP 409, the next attempt uploads afresh.

The wrapper makes at most three attempts, waiting 10 seconds, then 30 seconds between attempts. It retries Cloudflare internal, server, and network failures. Authentication, configuration, and build errors stop immediately. It verifies deployment success before publishing the URL.

Lighthouse report deployments start fresh because their generated reports can differ between runs. Completed production deployments also upload again, restoring the selected main commit.

| Channel | Cloudflare project | URL | Intended use |
| --- | --- | --- | --- |
| `prod` | `rom-weaver` | [rom-weaver.com](https://rom-weaver.com/) | Stable public webapp |
| `beta` | `rom-weaver-beta` | [beta.rom-weaver.com](https://beta.rom-weaver.com/) | Release candidates and prereleases |
| `nightly` | `rom-weaver-nightly` | [nightly.rom-weaver.com](https://nightly.rom-weaver.com/) | Latest webapp changes from `main` |
| `preview` | `rom-weaver-preview` | `pr-<n>.rom-weaver-preview.pages.dev` | Review an internal pull request |

The deploy action also sets `ROM_WEAVER_SITE_ORIGIN` to the channel's URL from this table (the preview uses `<branch>.rom-weaver-preview.pages.dev`). The build writes that origin into `llms.txt`, the Markdown page alternates, `openapi.json`, and `/.well-known/api-catalog`, so every deployment advertises itself. Canonical `<link>` tags, canonical `Link` headers, the `Canonical:` line of each Markdown page, and the sitemap keep naming production. An unset variable builds with `https://rom-weaver.com`.

Only production is intended for search indexing. Beta, nightly, and pull-request preview builds include `noindex, nofollow` in both the HTML robots metadata and the Cloudflare `X-Robots-Tag` response header, and their generated `robots.txt` blocks crawling with `Disallow: /`. Production instead publishes `Allow: /`. Its sitemap includes the public workflow and documentation routes generated in `packages/rom-weaver-webapp/scripts/vite-config/seo-html.mjs`. History API navigation keeps those URLs distinct; the generated HTML gives each its own title, description, and canonical URL plus Open Graph and Twitter card metadata.

The apex is the one canonical origin. `www` is a separate origin, so serving the app there would give it its own OPFS store and service worker and a user landing on it would see different saved state. The redirect that prevents this is a zone-level Single Redirect in the Cloudflare dashboard (rom-weaver.com -> Rules -> Redirect Rules, "www to apex"), not the build's `_redirects` - that file matches a path and never a hostname, and Cloudflare lists domain-level redirects as unsupported, so a rule written there is dropped silently. One was, from v0.7.2 through v0.9.0, and www served the app on its own origin for all three releases. Because the rule lives in the dashboard, nothing in this repository gates it; the `www` DNS record has to stay proxied for the rule to see the request at all.

Each build also generates Cloudflare Pages `_headers`. All channels receive the cross-origin isolation headers required by threaded WASM. Immutable `/assets/*` responses, including the self-hosted identify packs, use a one-year browser cache, while `rom-weaver-service-worker.js` uses `no-cache` so a deployment is discovered promptly. The `Content-Signal` directive in `robots.txt` matches the response header: both permit search, agent input, and AI training only on production and decline all three uses on every other channel. Non-production channels add their `X-Robots-Tag` in the same file.

The generated `/*` block explicitly disables `Link` headers. Cloudflare caches HTTP 103 Early Hints separately from the document; deploy-specific hashed URLs in a wildcard `Link` header can therefore outlive the deployment that emitted them and preload dead CSS or JS files during rollout. The HTML already carries the exact hashed module, stylesheet, and font URLs, so it remains the single source of truth for resource discovery while the build verifier rejects any accidental reintroduction of deploy-sensitive `Link` hints.

Cloudflare Pages has no precompressed-sibling convention. It compresses [compressible content types](https://developers.cloudflare.com/speed/optimization/content/compression/) per request, at a lower quality than the build's quality-11 brotli pass. The deployment accepts that for every `/assets/*` file except the two wasm modules, so those files are static assets and no Pages Function runs for them: the main JS bundle is about 14 KB larger per cold load and the stylesheet about 8 KB. The wasm would be about 1 MB larger, so the Pages Function in `packages/rom-weaver-webapp/functions/assets/[name].js` serves its quality-11 sidecar with `Content-Encoding: br` (`encodeBody: "manual"`) to br-capable clients and falls through to static serving otherwise. Because function responses bypass `_headers`, the function restates the immutable cache rule and the cross-origin-isolation headers.

Cloudflare does not compress `application/octet-stream`, the type Pages gives the identify `.pack` and `.bin` files. The generated `_headers` therefore types them as `application/x-protobuf`, the binary type on Cloudflare's list. Nothing reads that type; it exists only to make those responses compressible.

Every webapp build still stages quality-11 Brotli sidecars for the Docker image and self-hosters:

- It stages the prebuilt `.wasm.br` sidecar next to the hashed wasm asset, or generates it when only a development WASM artifact is available.
- It compresses every other immutable `/assets/*` file to a q11 sibling, kept only when it saves at least 2%. The mutable identify index and already-compressed formats such as woff2/png stay static.

The build also writes `_routes.json`. Only these URLs invoke a Pages Function: the two wasm modules, `/mcp`, and the discovery documents. The build verifier rejects any other `/assets/*` URL and any page. Pages serves each page from its `.html` file, and the build adds a `_redirects` line that sends the page's trailing-slash URL to it.

Docker images and local production previews serve the build's Brotli sidecars. Cloudflare deployments serve only those of the two wasm modules. The preview server's JS and CSS transfer sizes are therefore smaller than the edge's. The build also includes raw identify packs and cheat shards for clients without Brotli. Only Cloudflare reads the bundle's `_routes.json`.

Production bundles carry external source maps (`build.sourcemap`), so a stack trace from a deployed build resolves to real source. They are the one class of asset that stays out of all three compression/caching paths: no q11 sidecar, no `compress-static-assets.mjs` pass in the Docker image, and no service-worker precache entry. Nothing but devtools ever requests them, so a normal visit pays only for the `sourceMappingURL` comments (~0.8 KB raw across the bundle). The maps add ~9 MB to the image and ~2.3 MB to the release ZIP.

Quality 11 on the wasm costs ~15s, which every build would otherwise repay for an unchanged asset, so `scripts/wasm/brotli-compress.mjs` keys its output by input digest and brotli parameters under `node_modules/.cache/rom-weaver-brotli` and verifies a hit by decompressing it before reuse. Entries unused for 14 days are pruned; the build's sidecar pass compresses assets on the libuv thread pool with bounded concurrency and writes results in sorted order, so output bytes do not depend on completion order; `ROM_WEAVER_BROTLI_CACHE=0` disables the cache.

Cost model: the routes in `_routes.json` invoke a Pages Function, everything else stays on the unmetered static path, and repeat visits are covered by the immutable browser/service-worker cache. The Cloudflare Free plan allows 100,000 Function requests a day across the account.

The offline copy does not fetch its pages by their own URLs, which would add over 100 requests to every install and every update. The build writes the pages to one static `assets/offline-pages-<hash>.json`, and the service worker unpacks it. The root page and `404.html` still come from their own URLs. Service workers from releases before the pack still fetch each page with the `X-Rom-Weaver-Precache` header.

What's new has its own pack, because it holds the changelog. A release changes only that pack, so an update downloads one page.

#### Markdown for page URLs

A client that prefers Markdown gets a page's `.md` copy at the page URL. Two zone URL Rewrite Rules do this. The deploy token has no permission for them. Maintain them by hand under **Rules** in the Cloudflare dashboard. Without them, those clients get HTML.

Both rules match a request when `text/markdown` comes first in `Accept`, or when `Accept` names it without `text/html`. The Free plan has no regular expressions, so quality values are ignored.

| Rule | Also requires | Rewrites the path to |
| --- | --- | --- |
| Pages | the path condition below | `concat(http.request.uri.path, ".md")` |
| Homepage | the path is `/` | `/index.md` |

The path condition covers only pages that have a `.md` copy, because any other rewritten path returns 404. Add a new tool page here and in the dashboard; until then it serves HTML. `scripts/markdown-rewrite-rule.test.mjs` in the webapp checks this list.

```text
((starts_with(http.request.uri.path, "/docs/") and not http.request.uri.path contains "." and not ends_with(http.request.uri.path, "/")) or http.request.uri.path in {"/docs" "/weave-rom-patches" "/create-rom-patch" "/file-checksum" "/compress-files" "/convert-files" "/extract-files" "/identify-rom" "/apply-rom-patches" "/trim-rom" "/ppf-undo" "/create-m3u-playlist" "/rom-save-editor" "/rom-emulator" "/apply-cheats" "/create-rom-cheat-patch" "/convert-save"})
```

The `Accept` condition is:

```text
(any(starts_with(http.request.headers["accept"][*], "text/markdown")) or (any(http.request.headers["accept"][*] contains "text/markdown") and not any(http.request.headers["accept"][*] contains "text/html")))
```

Production `.md` files carry `X-Robots-Tag: noindex`, so Markdown served at a page URL carries it too. The HTML response does not. `pages.dev` previews have no zone rules and always serve HTML at page URLs.

#### Edge caching

To answer more requests from the edge, the nightly deploy runs "Ensure zone cache rules for assets and negotiated pages" in `ci.yml`. It idempotently installs TTL Cache Rules on the prod, beta, and nightly domains. Rules for `/assets/*` and pages respect the origin TTL, and pages send `no-cache`; the exact page list is split across enough rules to keep each expression within the 4,096-character limit. A fourth rule caches `X-Rom-Weaver-Precache` directory fetches for one hour. Most of those URLs redirect, and redirects are not cached. A fifth rule caches the MCP discovery documents. That rule and the `/assets/*` rule save Function requests; pages run no Function. Clients without Brotli are the exception for the wasm: Pages sends their raw copy without `Vary`, so the function marks it `Cloudflare-CDN-Cache-Control: no-store`. It then runs for each of their requests that a cached Brotli copy cannot answer. After a custom-domain deploy, "Purge negotiated page cache after custom-domain deployment" clears cached negotiated pages so visitors see the update immediately. `/assets/*` needs no purge: every URL there is immutable, and each identify pack URL carries its own `sha256` query, so a rebuilt pack is a different URL.

A fifth rule caches the MCP discovery documents for their one-hour `max-age`. Those are `/.well-known/ard.json`, `/.well-known/ai-catalog.json`, `/.well-known/mcp/server-card.json`, and `/mcp/server-card`. Deploys do not purge them. After a release, the server card `version` can lag by up to an hour.

The ruleset read retries HTTP 5xx responses up to three attempts, waiting one then two seconds, with a 30-second timeout per read. Permanent errors and writes are not retried. Both steps skip with a notice until setup is complete. Add `CLOUDFLARE_ZONE_ID` (the `rom-weaver.com` zone) as a repository secret, and grant `CLOUDFLARE_API_TOKEN` `Zone -> Cache Rules -> Edit` and `Zone -> Cache Purge -> Purge`.

Production deploys also notify [IndexNow](https://www.indexnow.org/) engines such as Bing, but not Google. `scripts/ci/indexnow.mjs` saves the live sitemap before the deploy. After the purge, it submits each added, removed, or re-dated page.

The key in `src/assets/app/root/indexnow-key.txt` is public. The site serves it at `/<key>.txt` to prove ownership.

The script retries a late key file or a busy endpoint twice. A submission that still fails is not sent again. Its step fails, and the deploy continues.

`pages.dev` previews sit outside the zone, so preview traffic stays per-request - fine, it is internal. A `caches.default` lookup inside a function would not reduce the bill (the invocation is counted whether or not it hits cache). Function usage and over-limit behavior depend on the account plan and fail-open setting; see [Cloudflare Pages Functions pricing](https://developers.cloudflare.com/pages/functions/pricing/) for current limits and charges.

After first enabling the rule, verify encoding negotiation once: a client without `Accept-Encoding: br` must still receive usable bytes from an edge-cached URL. Cloudflare transcodes stored representations per client, but confirm rather than trust.

The channels form a stability ladder - `prod` above `beta` above `nightly` - and a ref deploys to the channel it enters at **plus every less-stable channel below it**. Otherwise, a quiet stretch on `main` would leave beta and nightly serving code older than production, which makes them useless for reproducing a release-day bug.

| Ref | Deploys to |
| --- | --- |
| `vX.Y.Z` tag | `prod`, `beta`, `nightly` |
| `vX.Y.Z-alpha.N` tag | `beta`, `nightly` |
| webapp/runtime push to `main` | `nightly` |
| first-party pull-request commit, including docs-only changes | `preview` |

Legs are independent Pages projects with no shared state, so they upload in parallel and a release's three channels land in the time of one. Failure is per-leg (`fail-fast: false`): a beta upload failing still lets prod ship.

When the `wasm` job built a bundle, each leg deploys it. E2E and Lighthouse tested it before the stamp. `deploy-webapp-pages` downloads `webapp-dist` and `webapp-stamp-templates`. It runs `npm run stamp-channel` for its channel, then checks the result with `verify-seo-build.mjs`.

The bundle reads its channel from `<html data-channel data-channel-label>`. A stamp rewrites only channel-dependent files. In `dist/assets` it replaces only the offline page pack, so the other tested assets keep their bytes.

The `wasm` job builds no bundle on a tag or when no webapp input changed. The leg then restores the `webapp-bundle-` entry for its commit. If none exists, it restores the newest one, a bundle that passed `gate` on `main`.

A tag's run usually starts before `main`'s run saves that commit's bundle. So on a tag, `wait-webapp-bundle` (`scripts/ci/wait-webapp-bundle.mjs`) holds the deploy legs until the save. It stops early when `main` has no run for the commit. It also stops when that run ends without saving, or after 30 minutes.

`scripts/ci/reuse-webapp-bundle.mjs` allows a restamp only when no webapp input changed since the bundle's commit. It also checks that each file in the bundle's manifest matches this run's `wasm-prod` file. Otherwise the leg builds its own.

The bundle reads its version and commit from `build-info.js`, which pages load before it. A release that changes only the version leaves every precached page but What's new unchanged. The stamp also writes them to the service worker. A restamped tag shows its own version. Pull request previews wait for the `wasm` job too.

A hyphen after the version is what makes a tag a prerelease. The same rule routes the npm dist-tag and the docker `beta` tag - see [prerelease routing](#prerelease-routing).

`workflow_dispatch` takes a `deploy_channel` input that deploys exactly the channel named, with no cascade - it is a break-glass override, not a release.

Preview deployments are skipped for forks and Dependabot, which are not given the Cloudflare secrets and could only ever fail. The preview URL reaches the pull request through the GitHub `environment` below and through the `Webapp Deploy / preview` commit status.

Each leg also declares a GitHub `environment` named for the hostname it serves (`rom-weaver.com`, `beta.rom-weaver.com`, `nightly.rom-weaver.com`, and `rom-weaver-preview.pages.dev` for previews). Wrangler's Direct Upload is therefore mirrored into GitHub's Deployments API, and PRs get a native "View deployment" button. Each leg also posts a `Webapp Deploy / <channel>` commit status against the deployed commit: pending and failure link to the workflow run, while success links to the immutable Cloudflare deployment URL.

The channel is one of `prod`/`beta`/`nightly`/`preview`, so this resolves to exactly four stable environments. All previews share `rom-weaver-preview.pages.dev` rather than minting one environment per PR; the GitHub deployment record's `View deployment` link uses each PR's stable branch alias (`pr-<n>.rom-weaver-preview.pages.dev`). The environments are informational only - no protection rules or approvals, and `continue-on-error` still keeps a Cloudflare outage from reddening the build. They leave room to later add allowed branches/tags, approvals, wait timers, or environment-scoped secrets.

That native deployment link replaced the old marker-backed preview PR comment, which duplicated it. After a preview deployment, the same runner keeps the newest successful deployment and the newest failed deployment for the pull request branch, then deletes inactive objects and older failures. This preserves the current preview plus the latest failure for diagnosis while removing superseded "temporarily deployed" and failed timeline entries. Cleanup failure is informational and cannot fail the build, so no separate cleanup runner is needed; the cleanup lives in `scripts/ci/cleanup-preview-deployments.sh` and is covered by the repository's shellcheck gate.

The preview project is swept every six hours. The cleanup keeps the newest deployment for each open PR and gives superseded deployments a seven-day grace period; deployments belonging to closed or merged PRs are deleted after that grace period. The scheduled sweep also handles orphaned deployments when no close-triggered workflow can run.

Projects are created on demand through the Cloudflare REST API rather than `wrangler pages project create`: wrangler enumerates accounts internally, which a token scoped to specific account resources cannot do, and reports the failure as a bare `unknown error [code: 8000000]`.

## Shared building blocks

Duplicated CI logic lives in one place. Changing one of these changes every consumer, which is the point.

### `.github/actions/setup-build-env`

Every toolchain concern, each opt-in so a job installs only what it runs: apt packages, mise-pinned tools, Rust components and targets, the cargo cache, the WASI SDK, webapp `node_modules`, and Playwright browsers.

The mise binary itself is pinned in the action (`version:` on `jdx/mise-action`), so a new mise release cannot change how `.config/mise.toml` parses mid-week; bump it on purpose and check the `[tools]` options still load.

On Linux, system dependencies share one APT pass. Compatible build tools (including CMake ≥3.17) and a loadable libclang satisfy their requirements before package installation; missing requirements retain their explicit package fallback. APT uses Ubuntu sources with bounded retries, network and lock waits, and a 2.5-minute timeout per attempt. The script repeats a timed-out or failed `apt-get update` or `install` up to three attempts, waiting 5 s and then 15 s, and logs each failed attempt. One stalled step takes at most 470 s, inside the shortest calling job's 15-minute limit, so the script reports its own error first.

Libclang discovery lists `libclang.so*` at most three levels below `/usr/lib` and `/usr/lib64`, which covers apt-installed layouts. It then loads each candidate to check bindgen's entry points.

The `tools:` input is a **positive** list of short tool names (`tools: node rust nextest`). mise offers no allowlist - `MISE_DISABLE_TOOLS` is the only lever - so `scripts/ci/mise-disable-tools.mjs` reads the `[tools]` table of `.config/mise.toml` and computes the complement. Two consequences worth knowing:

- Adding a pin to `.config/mise.toml` costs nothing until a job opts in. Under the old hand-maintained exclusion lists it silently slowed down every job.
- A name that is not pinned fails the job instead of being ignored.

Caching decisions that live here:

- **cargo** (`Swatinem/rust-cache`): restore everywhere, **save only on `main`**. The key adds a hash of the root `Cargo.toml` `[profile]` tables, which rust-cache ignores. A branch run writes ~450 MB into a branch-local scope nothing else can read, which is pure ballast against the 10 GiB budget. `cargo-cache-workspaces` defaults to empty (the root workspace only); `rust-lint` sets it to `.` and `fuzz`. `cargo-cache-targets` defaults to `"true"`; the cache-miss `wasm` setup sets it to `"false"` to cache only the registry and installed binaries here. `cargo-cache-key` adds a part to the key for matrix legs that share a job name, runner OS and architecture but build different targets.
- **cargo release and publish**: the release build and crates.io publish caches add the same hash to their shared keys.
- **WASM target experiment**: the cache-miss `wasm` job separately restores `target`, including workspace crate fingerprints and build-script output such as libarchive's staged sources. Its key covers runner OS/architecture, the Rust version, Cargo manifests and lockfile, Rust/mise configuration, WASM build scripts, and shared setup (including the WASI SDK pins), with a commit suffix. Restores match only the OS, architecture, Rust version, and the compiler wrapper scripts (which Cargo does not track), so a change to any other input restores the previous generation and Cargo revalidates it. Only successful `main` WASM builds save new generations; the existing cleanup sweep retains the newest generation for each set of hashed inputs. Native jobs keep their existing dependency-only target caches.

  Cargo still validates restored artifacts. A fresh checkout can invalidate workspace fingerprints through source timestamps, so retaining build state does not guarantee avoiding source preparation or compilation. The build logs fingerprint invalidations and `/usr/bin/time -v` reports elapsed build time; compiler statistics also report the uncompressed target size.

  Before keeping this experiment, compare cache restore/save step duration and compressed size in Actions logs against build time for comparable source changes. Include upload cost and cache-budget pressure, and distinguish full-module cache hits (which skip this experiment) from target-cache restores.
- **ccache** (`ccache: "true"`, off by default): the C half of the build, which the cargo cache cannot help - a `Cargo.lock` or toolchain bump invalidates that whole cache and takes ~2000 vendored libarchive and LZMA SDK objects with it, in every job at once. Enabled on `rust-host`, `rust-lint`, `rust-macos`, and the cache-miss `wasm` setup. The cache-hit WASM setup does not install the C toolchain.

  The jobs use the same restore-everywhere/save-on-`main` split as the cargo cache, keyed per job and runner OS/arch, with a `restore-keys` prefix - safe on a content-addressed store, where a stale generation can only miss, never serve a wrong object. `CCACHE_MAXSIZE` is `300M` against a 60-120 MB full native + wasm object set.

  `.config/mise.toml` pins the ccache version. Setup selects it when `ccache` is `"true"`, so no job refreshes the apt index.

  mise puts the pinned copy on PATH first. Then `.config/mise.toml` resolves `CC`, `CXX`, and `CMAKE_C_COMPILER_LAUNCHER` with `command -v ccache`. The wasm compiler wrappers run the same check at compile time. The libarchive build script passes the launcher to CMake on every configure, so a restored build tree never keeps an old ccache path.

  `CCACHE_BASEDIR` also comes from that `[env]`, resolved through `git rev-parse --git-common-dir`. It matters locally, where target directories differ per worktree, and is inert in CI, where every run compiles from the same workspace path.

  The WASM job's `Compiler cache statistics` step reports the cache size and limit, hits, misses, and cleanups after the build. Other jobs can report the same counters with `ccache --show-stats --verbose`. The action zeroes the counters after the restore, so they describe that run alone.
- **sccache** (`sccache: "true"`, off by default): reuses Rust compiler results, including unchanged workspace libraries that the default cargo target cache excludes. Enabled on CI's cache-miss `wasm` setup and on `rust-host`. The store restores on every ref and saves only from successful `main` jobs, with a key per job, runner OS/architecture, and commit. Compatible prefix restores reuse older generations. The store has a 1 GiB environment limit, which `.config/mise.toml` honors. Its local default is 100 GiB. The sccache version is pinned in `.config/mise.toml`, and setup selects that tool when `sccache` is `"true"`. Ubuntu's package cannot cache rustc calls that carry `--remap-path-prefix`, which the WASM build passes. `RUSTC_WRAPPER` resolves after mise puts the pinned copy on PATH. `setup-build-env` exports `CARGO_INCREMENTAL=0`, because sccache cannot cache incremental compilations. The `Compiler cache statistics` step reports hits, misses, and non-cacheable calls after the WASM build and the Rust tests. Final linking still runs because [sccache cannot cache crates that invoke the linker](https://github.com/mozilla/sccache/blob/main/docs/Rust.md).
- **WASI SDK**: keyed on version *and* checksum, so a version bump misses by construction and can never serve a stale SDK.
- **`node_modules`**: the installed tree is cached, not `~/.npm` - a hit skips `npm ci` outright instead of merely speeding up its download half.
- **Playwright**: browser binaries only. The apt-level libraries they link against are outside the cache, so a hit still runs `install-deps`. The parallel browser job skips this cache and uses Chrome already installed on the Ubuntu runner image.

### `.github/actions/wasm-cache`

Restores a prebuilt WASM module (`variant: prod` for CI and weekly coverage, `dev` for the nightly E2E suite, which uses a separate development module). The key is a SHA-256 over `git ls-tree` of every source, dependency, toolchain, and build-script input - `git ls-tree` rather than `hashFiles` because it resolves the pull request merge tree, and because the `crates` tree SHA covers the vendored libarchive sources under it.

Cargo manifests enter the key with the workspace's own version pinned (`scripts/wasm/wasm-version-pin.mjs`). A version-only release keeps the key, matching the [pinned WASM build](development.md#build-and-run-the-webapp).

Standalone script tests and the WASM scripts README do not enter the artifact fingerprint. Compiler inputs, build helpers, tool and SDK pins, flags, and the setup action remain covered. Workspace-crate artifact caching is unchanged pending measurements of build time, restore/upload time, and cache size on Actions.

Deliberately no `restore-keys`: a partial-prefix hit could serve a module built from different source. A miss costs one build; a false hit ships stale WASM. `cache-epoch` invalidates everything by hand.

The action exposes two lists. `cache-path` contains the expensive module files: WASM alone for `dev`, or WASM, Brotli, and the production fingerprint for `prod`. `path` also includes the generated attribution files and `third_party/` directory. Consumers regenerate attribution separately, then upload the complete `path` list.

### `.github/actions/webapp-build-cache`

Restores two reusable outputs: the Brotli cache in `node_modules/.cache/rom-weaver-brotli` and the channel icons in `dist/generated-assets`. The `wasm` job restores it before building, except in the signed release pull request run. `deploy-webapp-pages` restores it only when it builds, not when it restamps the tested bundle.

Only the `wasm` job on `main` saves an entry, keyed by commit. Pull requests restore the newest `main` entry by prefix and never write one.

A restored entry can skip work but cannot change output. A Brotli entry is used only after it decompresses to the asset's exact bytes. `generate-channel-icons.mjs` writes `render-stamp.json`: one digest of its inputs, browser, and zlib, plus each output's digest. The script skips rendering only when all of these match, and `--check` always renders.

### `.github/actions/fuzz-cache`

Caches `fuzz/target` for the sanitizer and coverage builds. The fuzz crate is its own workspace, so the `setup-build-env` cargo cache covers it only for a job that lists `fuzz` in `cargo-cache-workspaces` (`rust-lint`, for its plain `cargo check`); that cache holds check artifacts, not the instrumented ones this action restores. A cold job rebuilds every dependency with sanitizer and coverage instrumentation. `quality-analysis` in `ci.yml` restores it; the weekly `quality-deep.yml` fuzz job also saves it (`save: "true"`).

The key covers the runner, the pinned nightly (from `scripts/quality-fuzz.mjs`), and the lock files. It also covers Cargo and mise configuration, crate manifests, build scripts, and the commit. A restoring run falls back to older commits with the same inputs. It then falls back to the same runner platform and toolchain.

A saving run falls back only to the same inputs. Cargo never deletes unused artifacts, so a lock change starts an empty directory. Cargo's fingerprints handle source changes. They rebuild path crates whose sources are newer than the restored artifacts.

Only a run on `refs/heads/main` with `save: "true"` writes the cache. Pull request runs never add entries. The cache-cleanup sweep keeps the newest `fuzz-target-` generation per set of hashed inputs. The saved size on Actions is unmeasured; check it against the [cache budget](#actions-cache-budget) first.

### `.github/actions/build-cli-platform`

Compiles the native CLI for one entry of the platform list and stages it into its npm platform package: toolchain, the per-platform cargo cache, the Linux build dependencies, `cross` for the musl targets, and - for Windows - the `vswhere` + `VsDevCmd.bat` dance that puts the right MSVC toolchain on `PATH` for the cross-arch legs.

Non-cross Linux x86-64 legs also run `scripts/install-jwasm.sh` so the LZMA SDK's assembly decode loop is compiled in (see [vendor-code.md](vendor-code.md)). A missing assembler downgrades that binary to the portable C loop with a build warning, never a failure. The `linux-x64-musl` leg builds through `cross`. Its container gets the same assembler from the `pre-build` step in `Cross.toml`. The arm64 musl leg needs none. Windows x86-64 needs no step - MSVC's own `ml64` is already on `PATH` from the `VsDevCmd.bat` call below. The `rust-host` job installs it too, so the Rust suite covers the assembled loop rather than only the arm64 one.

The Windows legs link the Visual C++ runtime into the binary with `crt-static`, so the CLI starts on a Windows install without it. The build fails if the binary still imports a runtime dynamic-link library (DLL).

The Windows legs also relocate `CARGO_HOME`/`RUSTUP_HOME` to `D:` and `TMP`/`TEMP` to `RUNNER_TEMP` before the toolchain and cache steps, for the same IOPS reason `rust-windows` does it. The `D:` half is skipped when the runner has no such drive; `windows-11-arm`'s disk layout is not documented.

CI and `npm-build.yml` both use it, sharing one cache key per platform, so a release restores what CI already built rather than compiling a second, differently-configured copy. `cache-save`, `registry-url`, and `identify-data-source` are the only things the two callers set differently: CI reads the identify packs from this run's artifact, the release from the cache. On a release pull request, CI also uploads each built binary for the release to reuse when the trees match; the release skips this action for a platform whose artifact verifies ([details](#the-release-reuses-the-release-pull-requests-cli-binaries)).

### `.github/actions/docker-build-arch` and `docker-manifest`

The two halves of every image build in the repository. `docker-build-arch` builds one architecture on a runner of that architecture and, when pushing, publishes it **by digest** under no tag; `docker-manifest` collects both digests and joins them into the manifest list that does claim the tags. `ci.yml` uses them for the `nightly` channel and `docker-publish.yml` for everything else, so the exporter, the per-architecture cache refs, and the digest hand-off are defined once. See [Multi-arch images](#multi-arch-images) for why the split exists and what it is worth.

CI enables `smoke-kind` for source images and the prebuilt webapp image. A cached export loads the image locally without replacing its published digest or attestations. That load imports the same per-architecture cache ref as the build: the build matches registry layers without pulling them, so without the ref the webapp image rebuilt the layers it had just exported. `scripts/ci/docker-smoke.mjs` checks CLI aliases, both archive recipe names, and exact patched bytes. Webapp checks cover HTTP and HTTPS health, generated, mounted, and named certificates, invalid certificate settings, built-in storage uploads, listings and response headers, legacy redirects with query strings, published schemas, dotfile routes such as `/.well-known/api-catalog`, 404 status and short caching for missing `/assets/` files and unknown routes, a `BASE_PATH` container whose subpath 404 page loads, hydrates, and links inside its prefix, rejected `BASE_PATH` values, and browser import/apply/download behavior. They also check that `Accept-Encoding` negotiation honors rejected encodings such as `br;q=0`.

The proxy checks execute the Nginx example extracted from the self-hosting guide. They verify subpath redirects as well as direct container requests. The CLI amd64 job also builds `identify-data-verify`, which imports the source data builders inside their clean image stage. This catches omitted modules and eagerly loaded data files even when the main build consumes prebuilt identify data.

`docker-build-arch` pushes by digest with `push`, or, with `export-oci`, writes the image and its attestations to an OCI archive and pushes nothing; the release uses the second form so its container build can run before the publish gates pass.

### `.github/actions/attest-retry`

Every build-provenance attestation in the repository goes through this, and nothing calls `actions/attest*` directly. It runs the attestation, and on failure runs it once more.

The retry exists because the attestation is the one publish step that depends on a service nobody here operates. Repository visibility picks the Sigstore instance - public repositories get the public-good instance (`rekor.sigstore.dev`) - and `actions/attest` exposes no retry, timeout, or instance input, so there is nothing to tune. v0.10.2's `Package static webapp` died to a 60s `error fetching tlog entry` timeout raised *after* the tarball was built, packaged, and uploaded, which cost a re-run of the whole fan-out.

Two subject shapes, because the underlying actions are not interchangeable: `subject-path` for a file on disk (wrapping `actions/attest-build-provenance`), or `subject-name` plus `subject-digest` for an image already in a registry (wrapping `actions/attest`). Passing both, or neither, fails the step rather than attesting nothing and letting `gh attestation verify` discover it later in someone's install script.

Being a local action, it resolves against the workspace, so a calling job must check the repository out first - that is the only reason the two `attestation-dry-run` jobs check out at all.

That also means it is resolved from the *checked-out ref*, not from the ref the workflow file came from. `docker-publish.yml` checks out the released tag, so dispatching it by hand for a version tagged before this action existed fails at `Sign build provenance` - after the images are already pushed. This is not new to this action: `docker-build-arch` and `docker-manifest` are resolved the same way, which is the deliberate design (a re-push should build the way that release built). It self-heals for every version tagged since. Pinning the action to the workflow's own ref instead was rejected: on the release path this workflow is called from a `pull_request: closed` event, where a bare checkout resolves to the pull request's merge ref, which would put new fragility on the release path to fix a manual re-push of an old tag.

A retry can leave two attestations for one subject when the first attempt signed but timed out reading the log back. That is harmless: attestations are additive and every consumer here asks for at least one, never exactly one.

### `.github/cli-platforms.json`

The nine released CLI targets, and the single source for all four matrices that fan out over them - CI's build plus the fan-out's build, dry-run, and publish. They used to be four pasted copies, which let CI quietly stop covering a target the release still shipped.

`scripts/ci/cli-platform-matrix.mjs` emits it as a one-line matrix (a matrix can only be fed by an upstream job's output) and documents every field, since JSON carries no comments. Note `runner` versus `native_runner`: the first is the host that *compiles* a target, the second the host that can *execute* the result. They differ for `linux-arm64-musl`, which cross-builds on x64, and for both Darwin targets. Those build on the newest macOS image and run on the oldest one still offered - see below. A release builds them only when it has [no verified CI binary to reuse](#the-release-reuses-the-release-pull-requests-cli-binaries).

`pr` marks the one entry pull requests and pushes to `main` build: `linux-x64-gnu`. The script narrows to it only when `EVENT_NAME` is `pull_request` (and `HEAD_REF` is not the release branch) or `push`; every other caller - the nightly schedule, a manual dispatch, and the release fan-out's `plan` job, which passes no event at all - gets all nine.

### macOS support floor

**`rom-weaver` supports macOS 11 (Big Sur) and newer.** That floor lives in one place: the `macos-deployment-target` input of [`.github/actions/build-cli-platform`](#githubactionsbuild-cli-platform), which sets `MACOSX_DEPLOYMENT_TARGET` for the Darwin builds and then reads the value back out of the emitted Mach-O (`otool -l` → `LC_BUILD_VERSION` / `LC_VERSION_MIN_MACOSX`). Checking `rustc --print=deployment-target` alone would only prove what rustc intended; the floor is a property of the binary.

The build runners deliberately track the newest macOS images GitHub offers rather than the oldest supported one. Pinning builders to old images looks like it guarantees compatibility, but it only ever did so implicitly - and it means inheriting each image's retirement. `macos-14`'s ([actions/runner-images#13518](https://github.com/actions/runner-images/issues/13518)) is what forced this arrangement.

Two checks keep it honest. The deployment-target assertion above runs on every `main`, manual, and release build. Then the release fan-out's `platform-dry-run` leg runs the full `scripts/verify-cli-platform.mjs` suite against the exact staged artifact on every target's `native_runner` - which for Darwin is the oldest macOS still offered - so a binary that will not run there fails before anything is published. That gate matters more here than elsewhere: releases are immutable, so a bad Darwin binary permanently burns the version.

Raising the floor is a user-visible change. Change the default in the action, update this section, and say so in the release notes.

### `scripts/ci/assert-jobs.mjs`

Backs the `gate` job, which presents one stable name to branch protection over a fan-out of parallel jobs. It takes one selection flag per call, so the gate calls it once per flag, and `scripts/ci/assert-job-groups.mjs` groups the plumbing jobs, which do not share one. A job that a pull request may skip for a reason its group's flag does not capture needs a flag of its own, shared by the job's `if:` and the gate. On GitHub a skipped check counts as passing, so the aggregate has to fail explicitly - which means telling "skipped because the path filter said this change cannot affect it" apart from "skipped because something upstream failed".

### `scripts/ci/assert-webkit-jobs.mjs`

Checks the `webapp-webkit-e2e` legs for the `gate` job. GitHub often has no free macOS runner. It then leaves a leg queued for 15 minutes or more and cancels it. Listing the job in the gate's `needs` would hold the gate for all of that. So the gate leaves it out, and this script reads the legs from the run's jobs.

- A leg that got a runner decides the gate on every event. The script waits for its result, and any result but success fails the gate.
- On an ordinary pull request, a leg that got no runner passes with a warning. It passes after 5 queued minutes, or at once if GitHub cancelled it. The nightly runs WebKit for the merged change.
- Elsewhere, including the release pull request, a leg with no runner fails the gate.

A leg can still start after the gate has passed. A failure then shows on the leg's own check but does not block the merge. When GitHub cancels a leg, `rerun-infra-failures.yml` can rerun it. The gate keeps its result because it does not depend on the leg. The run itself does not end green without WebKit, so a later push never uses it as its earlier green run.

### `scripts/ci/classify-changes.mjs`

Maps changed paths to the Rust, webapp, direct WASM-runtime, dependency-scanning, plumbing-lint, and per-image Docker stacks. Rust and vendored C imply webapp integration, while webapp-only changes do not imply Rust. Rust test, bench, and example trees are the one exception: they select the Rust jobs but not the webapp or CLI-image stacks, because they enter neither the production WASM module nor the release binary - `.github/actions/wasm-cache` excludes the identical list from its cache key, so selecting the webapp there could only ever buy a guaranteed cache hit followed by browser jobs that cannot observe the edit. JSON files directly in a crate's `tests/fixtures/` are the exception to that and also select the webapp: that is where case tables shared by a Rust check and its TypeScript twin live, and a webapp unit test reads them. Like guide Markdown, they leave `webapp_browser` off, because no browser test reads them. The narrower `wasm_runtime` flag selects direct WASM browser tests for production Rust; the webapp's runtime, platform, worker, storage, and shared type layers; dependencies; the suite's fixtures/config; and all fail-open CI/toolchain inputs. Ordinary Rust sources select CLI source Docker after merge, while Docker/Cargo/toolchain inputs select it on a pull request too.

Three of its outputs exist to keep a Docker job from running for a change it cannot report on. `docker_cli_arm64` and `docker_webapp_arm64` select each image's second architecture separately, so a pull request that changed only an image's compile inputs pays one release compile instead of two; editing an image definition, and every event other than a pull request, still selects both. `docker_prebuilt` gates the webapp prebuilt smoke, which needs a bundle on any ref and an image-side change as well on a pull request - see [`docker-prebuilt`](#jobs).

The **release pull request** selects the full matrix because merging it starts publication. `scripts/ci/release-pr.mjs` recognizes its `release-please--branches--main--components--` head-ref prefix, which is available in the event payload without a label lookup. `release.yml` uses the same prefix. The classifier enables every flag, `cli-platform-matrix.mjs` includes all nine targets, and the `changes` job exposes `full_matrix` and `full_native` for jobs that otherwise select by event name. `full_matrix` is true for every event but an ordinary pull request; `full_native` also excludes pushes to `main` (see [`cli-platforms`](#jobs)). Both come from `coverageTiers` in `classify-changes.mjs`. Each release pull request update therefore repeats the full matrix. The one tier it does not get is `quality_signals`: the advisory mutation and fuzz analysis stays on the nightly schedule and manual dispatch.

When HEAD is a merge commit, the pull request diff starts at its first parent. That parent is the base branch tip the merge was built on. The event's `pull_request.base.sha` can name an older tip. A diff from it would count everything merged since as pull request changes.

Later pushes to an ordinary pull request narrow further. Every pull request run uploads a one-line artifact named `ci-tested-<merge sha>`; the next run asks the Actions API for the newest successful run of the same pull request from this repository (`scripts/ci/prior-green-run.mjs`), reads that SHA from the artifact name without downloading anything, and diffs it against the new merge commit. A job then runs only when both the pull request diff and that change since the green run select it (`narrowSelection` in `classify-changes.mjs`); the prebuilt Docker smoke is the one flag that is not a union of per-path flags, so it has its own rule. A fork, a first push, an expired marker (14 days), an unreachable commit, or an API error leaves the marker empty and selection falls back to the pull request diff. The marker steps use `continue-on-error`, so losing one never fails the run. Docker ARM cache eligibility and the whitespace check still read the whole pull request diff, and the whitespace check runs in `changes` because `rust-lint` only runs for Rust changes. A cancelled or failed run is never a baseline, so a push that supersedes a running pull request run diffs against the last run that finished green.

Changes to CI, coverage, toolchain setup, the classifier, or an unknown CI helper fail open by selecting every stack. CI test files and known deployment, release-time, and scheduled helpers that have tests select `repo-lint`: no ordinary pull request job runs `nightly-alert.mjs`, `parity-cli-key.mjs` (release pull requests select every stack anyway), `rerun-infra-failures.mjs` (`workflow_run` runs the default branch's copy), `semver-plan.mjs`, or `wait-until-night.mjs`, and `repo-lint` runs all CI script tests. The CLI matrix helper selects Rust; the Docker matrix helper selects both images and the webapp bundle needed by the prebuilt smoke. So does the event name: only `pull_request` narrows the stacks (a `push` to `main` or a release tag selects every stack and narrows only the native tier, and the nightly `schedule` keeps only the Rust and WebKit selection), so an absent `EVENT_NAME` costs time rather than coverage - the same default, for the same reason, as `scripts/ci/cli-platform-matrix.mjs`.

Two tests pin it. `scripts/ci/classify-changes.test.mjs` covers the path boundaries and the event default. `scripts/ci/wasm-runtime-coverage.test.mjs` covers the boundaries a path list cannot state honestly. It walks the imports and `new URL(..., import.meta.url)` references reachable from `packages/rom-weaver-webapp/tests/wasm/*.test.mjs` and fails if anything the suite can observe - including the Rust fixture trees it reads directly - does not select `wasm_runtime`. Without it, one new import out of `src/wasm/` into an unlisted directory silently drops the suite from that directory's changes. It walks `packages/rom-weaver-webapp/tests/unit/**/*.test.{ts,tsx}` the same way and fails if a crate file the unit suite imports does not select the webapp, which catches a shared case table placed outside that rule. It also walks what `webapp-webkit-e2e` runs (the E2E runner, the dev server it spawns, the Vite config, and the app entry) and fails if a file it imports does not select `webkit_e2e` on the nightly (`schedule`) event. The nightly is where files outside the WebKit-specific pull request inputs get WebKit coverage. Like every CI script test it runs in `repo-lint`, so it fires on the next run that selects `repo-lint` - not necessarily the pull request that added the table. It sees imports only, which is how the unit tests read these tables; a file read through a path helper is invisible to it.

### `scripts/ci/resolve-wasm-run.mjs`

Finds the CI run whose `wasm-prod` artifact a release may reuse instead of spending ~6.5 minutes rebuilding the module. The search is by commit, so it would also return runs started by anyone who can push a branch: a pull request whose head is the release commit but whose base is the writer's own branch runs *their* `ci.yml` with the release commit as `head_sha`. The resolver therefore accepts a run only when all of these hold: its `path` is exactly `.github/workflows/ci.yml`, its repository and head repository are this repository, it completed with `success`, and it is either a `push` or manual `workflow_dispatch` run on `main` (both sign as `ci.yml@refs/heads/main`) or a `pull_request` run from a release-please branch whose head is the release pull request's (the number the release passes as `PR_NUMBER`), and that pull request, read from the pulls API, is merged into `main` from this repository's release branch with that head. A run's `pull_requests[]` cannot be used: GitHub fills it from the pull requests open at query time, so after the merge it no longer names the release pull request. Another pull request's run of the same head passes these checks, but its attestation names that pull request's merge ref, so the verifier rejects it. With no number, only runs of `main` qualify. The accepted runs that still have live `wasm-prod` and `wasm-prod-manifest` artifacts, newest first and at most five, go to the verifier as `run_ids`, which installs the first that verifies; a newer run of another pull request from the same head then costs nothing. An optional `PREFERRED_RUN_ID` hint must pass the same checks and match the commit. Release falls back to a source build when nothing qualifies.

Choosing a run proves nothing about its bytes; `fetch-verified-wasm.mjs` does that.

### `scripts/ci/resolve-tag-release-pull.mjs`

Gives a [tag run](#tag-runs) the pull request number and head commit to pass to the resolver. It lists the tagged commit's pull requests, reads each one whose merge commit is the tag, and accepts the first that passes the resolver's own merged-release-pull-request check. With none it returns the tagged commit and no number, which leaves runs of `main` only. Like the resolver, it only picks candidates.

### `scripts/ci/fetch-verified-wasm.mjs`

Tries each candidate run in `RUN_IDS`, newest first, and installs the first that verifies. For each, it downloads the artifact into a scratch directory and installs it into the WASM source directory only when it provably came from trusted code building the tree the release packages. Every failure, including a missing attestation or an unreadable commit, reports `verified=false`, installs nothing, and exits 0, so the release builds from source (slower, never wrong). In order, it:

1. re-applies the resolver's run checks to the run it was given;
2. runs `gh attestation verify` on the checksum manifest with `--repo`, `--cert-identity` set to the exact signer `https://github.com/<repo>/.github/workflows/ci.yml@refs/heads/main` (push run) or `@refs/pull/<N>/merge` (release pull request), `--source-ref` set to that ref, `--source-digest`, and `--deny-self-hosted-runners`. A pull request run builds the merge commit, which the run API does not report, so its digest is read from the verified certificate whose run invocation URI is this run's (several runs can sign byte-identical manifests, and anyone with that identity can attest the public manifest again) and then pinned by a second verification. Both pass `--limit 1000` so extra attestations of the digest cannot push this run's out of gh's default window of 30;
3. requires the signed source commit's tree (`gh api repos/<repo>/git/commits/<sha> --jq .tree.sha`) to equal the tree of the commit the release packages (the release commit; for the screenshots, the dispatch commit). Equal trees mean the `ci.yml` that signed is the one on that commit, so a run of a different workflow file cannot pass even with a valid signature;
4. checks every downloaded file against the manifest, rejecting a missing, extra, altered, or non-regular file. A copy that fails partway removes the files it installed.

The release job needs `actions: read` and `attestations: read` (and `contents` for the commit lookups, `pull-requests` to read the release pull request); `static-webapp` already holds `attestations: write`.

The release pull request's `wasm` run restores no cache at all (`RELEASE_PR_WASM` in `ci.yml`; `restore` in `wasm-cache`, `cache-restore` in `setup-build-env`, which also turns off mise's tool cache). Anyone who can push to or retarget that pull request can write its cache scope, and a poisoned module, target, compiler, tool, or `node_modules` entry would otherwise be built into the module that run signs as the clean commit's. Equal trees only prove the sources; without caches they are also what the module was compiled from. Other jobs in that run still restore caches, and any job in a run can replace an artifact by name, so `wasm-attest` downloads `wasm-prod` by the artifact id the `wasm` job reports as an output, which no other job can change; a replaced artifact has a new id, so nothing is signed and the release builds from source. One input still comes from another job: the attribution files copy the libretro license text from the `identify-data` artifact, which the `changes` job restores from the cache.

### `scripts/ci/reuse-main-wasm.mjs`

The release pull request's `wasm` job runs this first, to save the compile (379 seconds for 0.29.0). Its tree never equals `main`'s, because it changes versions, the changelog, and screenshots. The module depends on none of those.

The script lists the newest successful CI runs of `main`. It installs the first module that passes these checks:

- The module's inputs are equal at both commits. `scripts/wasm/wasm-cache-basis.sh` prints them for a commit, and the [`wasm-cache`](#githubactionswasm-cache) key hashes the same output.
- Every check in [`fetch-verified-wasm.mjs`](#scriptscifetch-verified-wasmmjs) passes, except the tree comparison that the inputs replace. Only `push` and `workflow_dispatch` runs of `main` qualify.

It installs only the module files. The job generates the attribution files from its own checkout. When no run qualifies, the job compiles the module without caches.

A reused module was built by `main`, which restores its own caches. Pull requests cannot write those caches.

### `scripts/ci/wasm-manifest.mjs`

Writes and checks the `sha256sum`-style manifest that `wasm-attest` signs. The artifact holds roughly 500 files (mostly third-party license texts), so one signed manifest replaces a verification per file. File names are limited to plain relative paths and symlinks are refused. `wasm-attest` runs in its own job with `id-token`, `attestations`, and `artifact-metadata` write, so the `wasm` build job keeps its read-only token, and its `if` limits signing to push and manual runs of `main` and same-repository release-please pull requests that target `main`. Its head-ref prefix must match `scripts/ci/release-pr.mjs` like the other copies.

### `scripts/ci/rerun-infra-failures.mjs`

Reruns a failed `ci.yml` or `parity.yml` run up to three times after a runner loss. No person has to notice a capacity shortage and rerun it. The job reads the check-run annotations of each failed job and matches them against a short allowlist: `was not acquired by Runner`, `lost communication with the server`, and `received a shutdown signal`. GitHub writes these when the runner itself is gone. A job whose steps fail normally never matches, but a step that exhausts the runner's memory can, so a rerun is no proof that the change was innocent. A match calls `rerun-failed-jobs` and lists the matching jobs in the job summary.

The workflow runs only for the first three attempts of a same-repository run that concluded `failure`. Each rerun needs a runner loss in the attempt before it. An attempt that fails only for its own reasons stays failed. A fork cannot spend runner minutes. It also skips a run whose commit is no longer the head of its branch, because a rerun keeps its original ref and would cancel the newer commit's run in the same concurrency group. `rerun-failed-jobs` reruns every failed job in the run, including a job that failed for its own reasons next to the infrastructure failure. The fourth attempt is final. A run that ends `cancelled` is never rerun, whether a person cancelled it or its only job lost its runner, because the workflow filters on `failure`; `ci.yml` ends `failure` since its gate job fails.

A step that dies to a network timeout inside a job, such as `apt-get`, leaves no runner annotation. `scripts/ci/install-system-dependencies.mjs` retries those itself. A failed Release run is rerun by hand through [`release-retry.yml`](#the-workflows-at-a-glance).

### `scripts/ci/nightly-alert.mjs`

Keeps one tracking issue titled `Nightly CI is failing on main` in step with the scheduled `ci.yml` run, so a red nightly is seen without anyone opening the Actions tab. The `nightly-alert` job runs after `gate` and `quality-analysis` and exists only on the `schedule` event: pull requests, pushes, and manual runs start no runner for it. The advisory scans only warn, and `deploy` and `quality-analysis` are `continue-on-error`, so none of them fails the run or raises the nightly alert; the advisory issue below covers `quality-analysis`. `parity.yml` is a separate scheduled workflow and does not raise it either. It has a `nightly-alert` job of its own, below. The job holds `issues: write` for itself alone; the workflow default stays `contents: read`.

- **A failing nightly** opens the issue when none is open. When one is open, it adds a comment instead: the run link, the commit, and the names of the failed jobs other than the gate, read from the run's job list. Advisory `continue-on-error` jobs can appear in that list, and jobs still running do not. If the job list cannot be read, the alert still goes out, without names.
- **A passing nightly** comments `Recovered` on the open issue and closes it. A cancelled nightly changes nothing, and neither does a re-run of an older scheduled run: only the newest scheduled `ci.yml` run on the default branch acts. If that lookup fails, a failing run still reports and a passing run fails the job rather than close the issue.
- **One open issue.** The script finds it by exact title and the `github-actions[bot]` author, and picks the oldest. A stray duplicate gets a pointer to the oldest and is closed. Pull requests and other issues, including a person's issue with the same title and ones someone gave the `nightly-ci-failure` label, are never touched.
- **Advisory quality jobs** get their own issue, `Nightly advisory quality jobs are not passing`, with the `nightly-quality-advisory` label and the same lifecycle. It opens or gets a comment when a `Quality signal (...)` job concluded `failure`, `timed_out`, or `cancelled`; a mutation lane that hits its timeout is expected to be reported as `cancelled` (not verified against a real timeout). It closes when at least one of those jobs passed and none did not. A night where none ran, such as one where `quality-plan.mjs` selected no lane, changes nothing, and neither does a failed job lookup. These jobs never change the nightly's own outcome or its issue.
- **Parity and performance checks** get their own issue, `Nightly parity or performance checks are failing on main`, with the `nightly-parity-failure` label and the same lifecycle. The `nightly-alert` job in `parity.yml` sets `ALERT_WORKFLOW`, and runs after the `parity`, `perf`, and `browser-perf` jobs on the `schedule` event only. Shared runners differ, so a slowdown can show on one type of processor only. The job summary names the processor.
- **The label is optional.** The first alert creates `nightly-ci-failure` when it is missing and attaches it. If that fails, the issue is opened without a label and the title finds it on later nights. Do not retitle the issue by hand while it is open.

The script runs against the REST API with the job's token, so it cannot be tried locally without one; `scripts/ci/nightly-alert.test.mjs` covers it against an in-memory issues API.

### `scripts/ci/wait-until-night.mjs`

Starts the scheduled tests at 3 AM New York time, so they end before the working day. GitHub often starts a schedule 5 to 17 hours late (measured December 2026). Each cron is therefore set to the evening before. The first job of the run waits in this script for the rest of the time.

- **A run that starts after 3 AM** goes ahead at once; late tests are better than none.
- **The wait stops after 5 hours,** because a job on a GitHub-hosted runner stops after 6. A run that starts before 10 PM therefore tests before 3 AM.
- **A waiting job holds its runner.** On most nights that is six runners, and seven on Sunday.
- **Manual runs and re-runs** do not wait.

### `scripts/ci/npm-publish-package.mjs`

Publishes one package idempotently. Eleven packages go out per release through three jobs that all need the same three rules: never fail because the version is already on the registry, route prereleases to the `beta` dist-tag, and treat "publish failed but the version is now present" as a concurrent run winning the race rather than an error.

The prerelease test reads the **version**, never the package spec - platform package names contain hyphens (`@rom-weaver/darwin-arm64`), so matching the spec would tag every platform package as a prerelease.

The script imports nothing outside Node, so the dry-run and publish jobs install no npm dependencies; the Windows legs used to spend 70 to 83 seconds on `npm install` for 196 packages, which existed only to supply `cross-spawn`. It runs npm as `node <npm-cli.js> ...` rather than through `npm.cmd` (which Node cannot spawn without a shell since 20.12, the reason `cross-spawn` was added): `npm_execpath` when run by npm, otherwise the `npm-cli.js` beside the `npm` on `PATH` (symlink target on Linux and macOS, `node_modules/npm/bin` next to `npm.cmd` on Windows, the layouts `actions/setup-node` installs). A layout it does not recognize fails the job loudly instead of guessing.

## Release fan-out

`release.yml` runs Release Please, then on `release_created`:

| Job | Produces |
| --- | --- |
| `semver-plan`, `semver-check` | nothing - `semver-plan` lists the published crates (and skips the check when every bump allows breaking changes) and `semver-check` runs one leg per crate, gating the publish on no accidental breaking API change |
| `cargo-publish-dry-run` | nothing - gates npm and draft publication on crates.io accepting Cargo metadata |
| `emulator-runtime-reuse`, `emulator-runtime` | nothing - verify the release pull request's four runtimes, or build them from source when any does not verify |
| `publish-emulator-runtime` | Linux, macOS Intel/Apple Silicon, and Windows x64 runtimes, SHA-256 sidecars, and one corresponding source archive on the draft release |
| `static-webapp` | `rom-weaver-webapp.zip` on the draft release + signed build provenance |
| `npm-build` | nothing registry-facing - builds and dry-runs the 9 platform packages, attaches the identify data and CLI documentation to the draft; runs beside `semver-check` |
| `publish-npm` | 9 platform packages → launcher → unscoped alias, in that order; the one npm job that waits for `semver-check` |
| `build-containers` | nothing registry-facing - the four single-architecture images as OCI archives, built beside `publish-npm` |
| `publish-containers` | `ghcr.io/rom-weaver/rom-weaver-cli` and `-webapp`, signed provenance; pushes the archives after every gate |
| `publish-release` | flips the draft release to published, creating the tag |
| `publish-homebrew` | formula commit to `rom-weaver/homebrew-tap` (stable only) |
| `publish-scoop` | manifest commit to `rom-weaver/scoop-bucket` (stable only) |
| `publish-winget` | `RomWeaver.RomWeaver` pull request to `microsoft/winget-pkgs` (stable only) |

The table is in dependency order. Everything above `publish-release` attaches an asset to the draft or gates it. The three package-manager updates come after it; [Package managers publish last](#package-managers-publish-last) explains why.

Every one of these jobs guards its `if` with `!cancelled()`. `release` needs `verify-main-ci`, which is skipped on the release-PR-merge path, and a skipped job propagates the skip to everything downstream of it - past `release`'s own `always()`. v0.10.0 was cut this way: the run reported success, created the draft release, and skipped the entire fan-out, leaving a draft with no assets. Opting out of skip propagation also means failed ancestors no longer stop a job either, so each one additionally asserts the `result` of the needs it depends on.

Ordering inside `publish-npm` is load-bearing: the unscoped `rom-weaver` alias is a dependency-only pointer at `@rom-weaver/cli`, so publishing it first would make installs resolve a version that is not on the registry yet.

### The release reuses the release pull request's CLI binaries

The release pull request's CI run already builds and tests all nine targets with `build-cli-platform`, so `npm-build.yml` ships those binaries instead of compiling them again when it can prove they are the same build.

On a same-repository release pull request into `main` (and nowhere else: not on ordinary pull requests, a release head opened into another base, pushes to `main`, or the nightly), each `cli-platforms` leg runs `scripts/ci/cli-release-binary.mjs pack` and uploads `release-cli-<package>` for 14 days. The artifact holds the binary alone plus a `build.json` with the tree and commit that were built (the pull request's merge commit), the run id, and the binary's sha256. `cli-platforms` keeps a read-only token: build scripts, proc macros, and third-party actions run there, so it never holds an OIDC token. A separate `cli-release-attest` job, which runs no build code and only on that same release pull request condition, downloads the binaries once every leg passed and attests them with `attest-retry` (best effort and `continue-on-error`; `CI gate` waits for it without checking it, as [below](#the-release-reuses-the-release-pull-requests-emulator-runtimes) explains).

In the release, the `release` job records `artifact_pr`: the merged release pull request's number, only when its base is `main` and its head tree equals the release commit's (the same check that sets `artifact_sha`). Without it nothing is reused. The `plan` job in `npm-build.yml` checks that the pull request is merged into `main` with that head from this repository's release branch, then looks up the newest successful `ci.yml` pull request run of that head (exact workflow path, this repository's head). It cannot use a run's `pull_requests`, which GitHub fills from the pull requests open at query time, so after the merge it no longer names the release pull request. It skips runs of other branches, and then marks each platform whose artifact is unexpired with `ci_run_id`; a missing run marks none, a lookup error marks none with a warning, and neither fails the release. A run cannot say which pull request it ran for, so a newer run of another pull request from the same branch can be picked; it fails the pinned attestation check below, so that release builds every binary from source. The release pull request's run builds with no cargo or compiler cache (`cache-restore` in `build-cli-platform`): anyone who can push to or retarget that pull request can write its cache scope, and the binaries it signs must be compiled only from its tree. Other jobs in that run still restore caches, and any job in a run can replace or add an artifact by name, so `cli-release-attest` downloads only the artifact ids each `cli-platforms` leg reports as its own job output (`artifact-<package>`), which no other job can change; if any leg's id is missing, nothing is signed, and an id whose artifact was since deleted is skipped; either way the release builds those binaries from source. Each `platform-build` leg then reuses the binary only if all of these hold, and otherwise restores and cleans the package directory and builds from source exactly as before:

- the artifact downloads;
- `build.json` names this package, target, binary and repository, and its `tree` equals the release commit's tree;
- the artifact holds exactly the binary, matching its recorded sha256;
- the binary's ELF, Mach-O or PE header is for the target's architecture and, on Linux, libc (`scripts/ci/binary-target.mjs`), which catches a swapped or mislabeled artifact without running it;
- the commit `build.json` names has the release commit's tree according to the GitHub API, so `build.json` cannot vouch for itself;
- `gh attestation verify` accepts the binary with the exact certificate identity `ci.yml@refs/pull/<artifact_pr>/merge`, that commit as both source and signer digest (so the workflow that signed is that commit's own `ci.yml`), and no self-hosted runner. Another pull request that shares the release head but targets a base whose `ci.yml` its author wrote signs as its own `refs/pull/<n>/merge` and is refused.

`scripts/ci/verify-release-pr-build.mjs` runs the last two checks, for the CLI binaries and the emulator runtimes alike. It fetches up to 1000 attestations of each digest: `gh` fetches 30 by default, and a file that several runs built byte for byte collects one per signing run.

`build.json` is unsigned, so nothing else comes from the artifact: `scripts/prepare-npm-platform-package.mjs` stages the package from the release checkout around the verified binary, adding the license files, third-party notices, and the identify tree the leg builds itself, exactly as a built leg does. The leg then uploads the same `npm-platform-<package>` and container-binary artifacts as a built leg, so nothing downstream changes. The dry-run still executes the staged binary on each target's oldest supported OS.

Verifying and staging never runs the binary, so `platform-reuse-darwin` packages the Darwin binaries on `ubuntu-24.04`. The checks live in `.github/actions/reuse-ci-binary`, which every non-Darwin leg of `platform-build` uses too. A Darwin leg reports `reused-<package>` only after it uploaded the staged package.

`platform-build-macos-plan` (`scripts/ci/darwin-release-plan.mjs fallback`) lists every Darwin package without that output, whether the CI binary was missing, failed a check, or the reuse leg itself failed. `platform-build-macos` compiles those on the build runner (`macos-26`, `macos-26-intel`) and uploads the same artifact. Only that fallback requests a macOS build runner.

`platform-dry-run` still runs every Darwin binary on macOS. It starts only when `platform-build` succeeded and every Darwin package came from the reuse leg (no fallback planned) or from a successful macOS build. A failed macOS build fails `npm-build`, so `publish-npm` does not run.

The `platform` job in `npm-publish.yml` also publishes the Darwin packages from `ubuntu-24.04`. It restores the executable bit (`scripts/ci/npm-publish-package.mjs`), then packs, uploads, and attests. It runs nothing from the package.

What the attestations now claim: the CI attestation says `ci.yml` built the binary on the release pull request's merge commit; the `platform` job's attestation of `rom-weaver-<package>.tar.gz` says `release.yml` packaged that archive from the release commit. For a reused binary the compile happened in the first, and the job summary of the `Build <package>` leg names the CI run and commit. The tree equality is what ties the two commits together, and the npm `--provenance` statement is unchanged (it describes the publish run). A built leg claims everything from `release.yml` as before.

### The release reuses the release pull request's emulator runtimes

Building the four runtimes takes 17 to 38 minutes per platform, and the `darwin-x64` leg can wait over an hour for an Intel Mac runner. The release pull request's CI run already runs the integration check on each. It reuses [the runtime `main` published](#jobs) when that is complete, immutable, and signed, and otherwise builds one. The release ships those when it can prove that run signed them. It follows the CLI binary reuse above:

- On the same release pull request condition as `cli-platforms`, `ci.yml` passes `release-pr` to `emulator-runtime.yml`. Each leg uploads `emulator-runtime-<platform>` for 14 days, with a `build.json` naming the merge commit it tested. It also reports the upload's id. `emulator-runtime-attest` attests exactly those uploads, in a job that runs no build code (best effort; `CI gate` waits for it without checking it).
- In the release, `emulator-runtime-reuse` finds the run with the same lookup as the CLI (`scripts/ci/resolve-emulator-runtime-run.mjs`, which shares `findReleaseRun` in `scripts/ci/release-pr-run.mjs`) and downloads every platform's upload by id. It accepts them only when each holds exactly the runtime, its checksum, the source archive, and `build.json`; the runtime matches its checksum; the commit `build.json` names has the release commit's tree; and both archives pass `scripts/ci/verify-release-pr-build.mjs`, the check the CLI binaries use. It then outputs the artifact ids, `emulator-runtime` is skipped, and `publish-emulator-runtime` downloads those ids from the CI run.
- Any failure (no run, a missing or expired upload, a failed download or check) leaves the ids empty, and `emulator-runtime` builds all four from source. The job log gives the reason; a failed lookup or check also adds a warning.

The release starts when its pull request merges and reuses only a completed CI run. `emulator-runtime-attest` starts after the slowest gate input, so `CI gate` waits for it, and for `wasm-attest` and `cli-release-attest`, without checking their results. A merge as soon as the gate passes then still finds the run complete.

For a runtime the release pull request reused, the signature shows which CI run tested the files, not which commit built them. The `emulator-runtime-ci-<key>` prerelease names the `main` commit that built them, and the matching key shows that the build inputs are the same.

### Containers reuse what the fan-out already built

`build-containers` waits for `static-webapp` and `npm-build` rather than starting with them, because both images are assembled from artifacts those jobs produce from the same commit (it then runs beside the npm publish, see [the build and publish split](#the-container-build-runs-before-the-gates-the-push-waits-for-them)):

| Image | Consumes | Instead of |
| --- | --- | --- |
| `rom-weaver-cli` | `cli-binary-linux-x64-gnu` and `cli-binary-linux-arm64-musl`, the binaries `npm-build` builds | a second `cargo build --release` of the workspace |
| `rom-weaver-webapp` | `webapp-dist`, the bundle `static-webapp` packages | rustup + WASI SDK + binaryen + a cold wasm build |

The webapp image has a third build arg, `WASM`, which is not part of this release path: it keeps the whole source build and only takes the compiled wasm module from the context. CI uses it on amd64. ARM pull-request and push legs use it when the diff leaves the image plumbing alone. The nightly run builds no webapp image. The release fan-out never sets it, so a fallback-to-source release still compiles everything.

With `IDENTIFY_DATA=prebuilt`, as CI passes, `wasm-compile` copies only its inputs. A docs or webapp-source change restores that layer from the registry build cache. A change to `packages/rom-weaver-webapp/package*.json`, a crate test, or a crate Markdown file still recompiles it. Only main writes that cache; the first pull request after a wasm change compiles cold.

Each Dockerfile keeps both paths and picks with a build arg (`BINARY`, `DIST`) that defaults to building from source, so `docker build` with no arguments - what self-hosters and the `docker` job in `ci.yml` run - is unchanged. The prebuilt half reads a `prebuilt/` directory out of the build context, which only has to exist for the build that asks for it: BuildKit builds only the stages the selected one depends on. `docker-publish.yml` downloads the artifact, falls back to `source` when there is none, and so still works standalone under `workflow_dispatch`, where there are no sibling jobs.

Consequences worth knowing:

- The CLI runtime is `gcr.io/distroless/cc-debian13`, and the `debian13` (trixie) half of that is load-bearing, not bookworm. The reused binary is linked against the glibc of the `ubuntu-24.04` runner `npm-build` builds on (2.39), which bookworm's 2.36 cannot load; trixie ships 2.41 and accepts both halves of the switch. `-cc` rather than `-base` supplies the libgcc/libstdc++ the vendored C deps expect. There is no shell in the image.
- `static-webapp` packages the self-hosted ZIP with maximum Deflate compression. Docker receives the build artifact and precompresses additional assets. Its static web server can gzip raw assets on demand.
- `static-webapp` sets the build channel for the self-hosted ZIP and container image. It sets `ROM_WEAVER_CHANNEL` to `beta` when the version contains a hyphen and `prod` otherwise. The Cloudflare deploy job sets its own channel. Local `npm run build` uses production by default.

A prebuilt build deliberately does **not** write the buildcache ref: exporting its layers would evict the source layer graph that the `docker` job in `ci.yml` restores.

### The container build runs before the gates, the push waits for them

`docker-publish.yml` has two phases that `release.yml` calls as two jobs. `build-containers` (`phase: build`) waits only for `static-webapp` and `npm-build`, so the four image builds overlap the npm publish instead of following it. `publish-containers` (`phase: publish`) keeps every gate it had: `static-webapp`, `publish-npm`, the semver gate, and now `build-containers`.

The build phase pushes nothing. Each leg writes its image, with the provenance and SBOM attestations buildx adds, to an OCI archive (`docker-build-arch`'s `export-oci`) and uploads it as `docker-oci-<image>-<arch>` for seven days, like the npm platform packages, so a rerun of a failed `publish-containers` pushes the same archives. Its job token is `packages: read` with no attestation or OIDC grants, so it exports no registry cache; `ci.yml`'s pushes to `main` keep the `buildcache` refs fresh. The `build-containers` caller still grants the publish job's write permissions, because GitHub rejects a run at startup when any job of a called workflow, even a skipped one, asks for more than its caller grants; the build job's own `permissions` block is what narrows its token. The per-architecture digest files also stay for seven days when the archives do, so a later `publish-containers` rerun finds them. The publish phase then runs `skopeo copy --all --preserve-digests` for each archive to `ghcr.io/<owner>/<image>@<digest>`, which is what a `push-by-digest` build pushed before, and checks the registry hashes what it stored to the same digest, before assembling and attesting the manifest list exactly as before. The digest read from the archive's `index.json` is the digest the registry reports; this was checked against a local `registry:2` with a two-platform build that carried provenance and SBOM attestations, and the manifest list assembled from the pushed digests listed both platforms and their attestation manifests.

The container build legs run two at a time (`max-parallel: 2`), which is what keeps nine npm publishes plus four image builds inside the 16 jobs the release window peaked at.

### Multi-arch images

Every published image is a manifest list covering `linux/amd64` and `linux/arm64`, and **no leg of it runs under emulation**. Both `ci.yml` and `docker-publish.yml` build one architecture per job on a runner of that architecture - amd64 on `ubuntu-24.04`, arm64 on `ubuntu-24.04-arm` - through the shared `.github/actions/docker-build-arch`, then join the results with `.github/actions/docker-manifest`.

The alternative, one job emulating arm64 through QEMU, is what the first multi-arch implementation did, and it is not close:

| Build | QEMU on `ubuntu-24.04` | Native |
| --- | --- | --- |
| CLI image, from source | 81 min | ~6 min |
| webapp image, from source | 121 min | ~9 min |
| webapp image, `DIST=prebuilt` | 5 min | ~1.5 min |

It took `ci.yml` on `main` from roughly 20 minutes to just over two hours.

Two mechanics follow from the split:

- The build legs produce **digest-addressed** images (CI's nightly legs push them with `push-by-digest=true`; the release writes OCI archives and pushes them by digest later, see above), claiming no tag. Nothing is tagged until a later job runs `docker buildx imagetools create` over both digests, so the two architectures can never race each other for `:nightly` and a half-published tag cannot exist. The digests travel between the jobs as artifacts rather than job outputs, because a matrix leg's outputs collapse to whichever leg finished last. The merge fails outright if it finds fewer than two - a manifest list quietly advertising one architecture pulls fine on amd64 and fails only for the arm64 users it exists for.
- Attestations name the **manifest list** digest, not either architecture's image: that is what a `docker pull` of the tag resolves against. Per-arch provenance and SBOMs still ride each leg's push.

The registry build cache is keyed per architecture (`<image>:buildcache-amd64`, `<image>:buildcache-arm64`). One shared ref would have each leg overwrite the other's layers on every run, so neither would ever restore.

### Draft-first releases

Release Please creates the GitHub release as a **draft** (`"draft": true` in `release-please-config.json`), every asset-producing job attaches to that draft, and `publish-release` publishes it only once they have all succeeded. This is what makes the repo's **immutable releases** setting workable: immutability is stamped at publish time, and a published immutable release accepts no further assets *and permanently reserves its tag name* - v0.6.0 was lost that way. A failure anywhere in the fan-out now leaves a draft, which can be deleted and re-cut at the same version.

A draft release has no tag until it is published, so every job builds from `needs.release.outputs.sha` rather than `v${version}` - the reusable npm and docker workflows take it as a required `sha` input. That also closes a race they had before: under `workflow_call` they checked out `github.ref`, which is `main`, so anything merged between the release pull request landing and the fan-out finishing would have been built and published as the release. The standalone Cargo and Docker dispatches fall back to `v${version}`, which by then exists.

`cargo-publish.yml` is triggered by the resulting `v*` tag push instead of being called by `release.yml`, so no crates.io publish ever runs inside the release fan-out - the fan-out holds no registry credentials and cannot half-publish on failure. Keying off the tag also orders it naturally last: the tag only exists once the draft has been published.

`cargo-semver-checks` runs as the `semver-check` job in `release.yml` and gates `publish-release`. A compatibility failure leaves the draft unpublished, while the version can still be corrected. The check needs no registry credentials. It runs beside `static-webapp` and `npm-build`, and only the jobs that publish wait for it: `publish-npm`, `publish-containers` and `publish-release` (the package-manager pushes follow `publish-release`).

It runs per-crate rather than `--workspace` so a crate with no published baseline (a first release, or a newly added crate) is skipped instead of failing the whole job. Each crate is its own matrix leg, at most two at a time (`max-parallel: 2`) because the org runs at most 20 jobs at once and a release already peaks near 16. Two legs bring the job from the sum of all five crates (about 13 minutes) to roughly half, for one extra runner; `semver-plan` reads the crate list from `cargo metadata`, so a newly published crate is checked without editing the workflow.

`semver-plan` (`scripts/ci/semver-plan.mjs`) also skips the whole check when it can show that every published crate's bump allows breaking changes: the new version is a stable major bump over the latest stable crates.io release, or a 0.x minor bump. `cargo-semver-checks` skips every lint for such a bump anyway (all 260 on 0.23.0) but still builds the rustdoc of both versions, which was 785 seconds of that job. The plan emits an empty matrix and a "skipped: breaking bump allowed" job summary, and `semver-check` is skipped. A patch release, a 404 or failed baseline lookup (the same `curl --retry 3` request the legs make, one request per second), a prerelease, a yanked-only or prerelease-ahead baseline, a version not greater than the baseline, and any mix of crates keep every leg running. The publishing jobs (`publish-npm`, `publish-containers`, `publish-release`) treat `semver-check` as passed when it succeeded, or when it was skipped while `semver-plan` succeeded with `skipped == 'true'`; a failed `semver-plan` also skips `semver-check`, and that skip does not publish.

`npm-build.yml` builds and dry-runs the nine platform packages beside the semver check instead of after it, so a patch release no longer pays for the check and then the builds in sequence. Nothing in it writes to npm, a registry, or crates.io, or publishes the draft; the identify data and CLI documentation it attaches to the draft are the same kind of upload `static-webapp` already makes before the check finishes. `scripts/release-install-regression.test.mjs` fails if any job that does publish lacks the semver gate, or if `npm-build.yml` gains a publishing step. `npm-build` waits for the cargo dry-run (about 30 seconds), so a package crates.io would reject fails before any macOS or Windows runner is spent.

The org runs at most 20 jobs at once and a release peaked at 16 with main's CI on the merge commit alongside, so the overlap is sized, not unbounded. Modeled from the 0.23.0 release run and main's CI run on its merge commit (both timelines are one sample), nine builds starting inside CI's first wave of nine jobs would peak at 20-22. `platform-build` therefore takes `max-parallel` from the caller: five when the semver check is skipped (static-webapp is the only other long job), three when its two legs overlap the builds. The dry-runs run three at a time. `cli-assets` runs longer than the builds and dry-runs together, so the limit costs no wall time. It reads nothing the builds make, so it does not wait for them. A patch release with the check running is modeled as peaking at 16 and, on its own, finishing about as fast as before; the saving there arrives with the builds shrinking (reusing CI's binaries) rather than from running them concurrently.

### Package managers publish last

`publish-homebrew`, `publish-scoop`, and `publish-winget` run after `publish-release`. Their manifests use public `releases/download/vX.Y.Z/...` URLs, which are unavailable while the release is a draft.

A Homebrew, Scoop, or winget failure can be retried by rerunning its job. These jobs update Git repositories or open a pull request. They do not gate release publication. npm and container publication gate `publish-release`; crates.io publication starts after the tag exists.

### Prerelease routing

One rule, applied to every target: a hyphen in the version means prerelease.

| Target | Stable | Prerelease |
| --- | --- | --- |
| npm dist-tag | `latest` | `beta` |
| docker tags | `X.Y.Z`, `X.Y`, `X` (≥1.0 only), `latest`, `beta`, `nightly` | `X.Y.Z`, `beta`, `nightly` |
| web channel | rom-weaver.com | beta.rom-weaver.com |
| GitHub release | normal | marked prerelease |
| Homebrew | formula updated | skipped |
| Scoop | manifest updated | skipped |
| winget | pull request opened | skipped |

The docker major tag starts at 1.0.0 because `0` would float across 0.5 → 0.6, which semver treats as breaking.

`latest`/`beta`/`nightly` are the image-side names for the webapp's prod/beta/nightly channels, and they cascade exactly like the [deploy ladder](#deploy-channels): a publish refreshes its own channel plus every less-stable one below it, so `beta` and `nightly` can never serve code older than `latest`. The three tags therefore line up one-to-one with the three hostnames in [Deploy channels](#deploy-channels):

| Ref | Web channel | Docker tag |
| --- | --- | --- |
| `vX.Y.Z` tag | rom-weaver.com, beta, nightly | `latest`, `beta`, `nightly` |
| `vX.Y.Z-alpha.N` tag | beta, nightly | `beta`, `nightly` |
| push to `main` | nightly | `nightly` |

The `main` row is the only one not published by `docker-publish.yml`. Its images come from `ci.yml` - the CLI from the `docker` job's source build, the webapp from `docker-prebuilt` - and carry the same change gating as the deploy they mirror, so a push touching neither image leaves `nightly` where it is. They are attested exactly like the release images: `provenance: mode=max`, an SBOM, and an `attest-retry` signature pushed to the registry. Every published image carries the same evidence regardless of which workflow built it.

Attestation is gated on the push rather than set outright, because it needs an exporter that can carry attestations - the plain local build a pull request runs is not one, and asking for provenance there fails the build.

### Build provenance

Every artifact the fan-out publishes carries signed provenance, so what a user can verify does not depend on which channel they installed from:

| Artifact | Attested by |
| --- | --- |
| 9 CLI platform archives and 3 Windows zips | `actions/attest-build-provenance` in `npm-publish.yml`'s `platform` job; the binary inside was either built by that release or attested by the release pull request's CI run (see [the reuse section](#the-release-reuses-the-release-pull-requests-cli-binaries)) |
| static webapp ZIP | the same, in `release.yml`'s `static-webapp` |
| npm packages | `npm publish --provenance` (`scripts/ci/npm-publish-package.mjs`) |
| container images | `provenance: mode=max` + `attest-retry`, in `docker-publish.yml` for `latest`/`beta` and in `ci.yml` for `nightly` |

Two gaps remain, both because no mechanism exists: crates.io has no attestation story, and neither does a Cloudflare Pages deploy. Homebrew, Scoop, and winget need no attestation of their own. All three pin release assets by sha256, so attesting the archives covers them.

Immutable releases separately make GitHub attest every release automatically, with an `in-toto.io/attestation/release/v0.2` statement listing each asset's digest. That is not build provenance and must not be mistaken for it: it says an asset was in a release, which is equally true of one a stolen token uploaded to the draft. It is also why every consumer query filters on `predicate_type=https://slsa.dev/provenance/v1` - without the filter, the automatic attestation answers and the check passes on anything in any release.

This replaced the `.sha256` sidecars that used to ship beside the main release assets. They were written by the job that wrote the binary, so they proved the download was intact and nothing about where it came from. The attestation covers both: it ties the asset to a workflow run and commit, and altered bytes hash to something it does not cover.

The optional emulator runtime is the one exception. Its online installer must verify the archive before extraction, so each platform's draft assets include `rom-weaver-emulator-PLATFORM.tar.gz.sha256`. The same job attaches `rom-weaver-emulator-sources.tar.gz`. It holds the pinned upstream sources and build materials for all four runtimes. All four runtimes must be built and smoke-checked before `publish-release`, so a failure leaves a deletable draft. The release pull request's CI run or the release itself builds them.

Attestations live in the repository's attestation store, not in the release's asset list. That is why adding them does not interact with [immutable releases](#draft-first-releases): nothing is attached to the draft, and the step is safe on a rerun and after the release is published.

The consumer side is a single query against the digest - see [Verify a download](../how-to/verify-downloads.md), where both install scripts' check and the `gh attestation verify` route for a file downloaded by hand are written out.

#### Testing it without cutting a release

The attest steps run only during a release, which is the one moment their failure costs the most: a 403 there strands a draft that has already published to npm. `attestation-dry-run.yml` (dispatch only) proves the wiring beforehand. It attests a throwaway file two ways - directly, and through a `workflow_call` into `attestation-dry-run-called.yml` - because the token cap is the failure mode worth catching: a reusable workflow receives the calling job's permissions and never more, so a grant declared only in the called workflow fails. Then it checks the result on Linux, macOS, and Windows the way each install script does, which is the only coverage `install.ps1`'s PowerShell path has anywhere.

It is dispatch only because every run writes a permanent public attestation record; firing it per push would be noise in the repository's attestation list.

The installers' fallback is duplicated into that workflow rather than invoked, because `install.sh` verifies only an asset it downloaded from a release and the dry run's subject is not one. `scripts/install.test.mjs` covers the same code against a captured real API response (`tests/fixtures/attestations-response.json`), so the duplication is checked from both ends: the fixture proves the shell agrees with GitHub's response shape, and the dry run proves it agrees with a live attestation.

## Actions cache budget

The cleanup script warns above 9 GiB to leave space within a 10 GiB cache budget. GitHub can evict older entries when the configured limit is reached; see [cache limits and eviction](https://docs.github.com/en/actions/reference/workflows-and-actions/dependency-caching#usage-limits-and-eviction-policy). The repository uses three controls:

1. `save-if: github.ref == 'refs/heads/main'` on the cargo cache, so branch runs restore but never write. The compiler stores follow the same rule. Ccache has a `CCACHE_MAXSIZE=300M` default, with `1G` in the WASM job: the 300 MB store filled and evicted entries during rebuilds (269 misses, 15 hits, and 14 cleanups in run `37396852534`). The larger WASM store remains bounded; sccache has a `SCCACHE_CACHE_SIZE=1G` limit in the WASM job. Their keys end in the commit SHA, so the superseded-generation sweep below keeps only the newest compatible generation per ref.
2. `cache-cleanup.yml` runs after CI completes on a push to `main`, with a daily scheduled fallback. It reads every cache page before deleting entries. It removes caches for closed or merged pull requests and older generations only where callers can restore a newer cache by prefix. The job warns if usage remains above 9 GiB.

   Rust generations retain their environment hash; all groups retain their ref and cache-version boundaries. Exact-key caches, including finished WASM modules, node_modules, and SDKs, remain available to older branches. Tested webapp bundles keep the newest three. A tag finds its commit's bundle until three newer ones exist.
3. `parity.yml` caches only its release CLI binary and the NKit fixture writer built beside it, keyed without restore prefixes over the Rust/C source and toolchain inputs (`scripts/ci/parity-cli-key.mjs`), and saves only on `main`. The key ignores the workspace's own version in `Cargo.toml`, `crates/*/Cargo.toml`, and `Cargo.lock`, so the first nightly after a release reuses the binary built from the same sources instead of rebuilding it (about 150 seconds). Any other manifest or source change misses. A restored binary reports the previous version; the CLI embeds `CARGO_PKG_VERSION` in `--version`, the xdelta application header, SARIF output, and the identify-data download URL, and neither `scripts/parity-check.mjs` nor `scripts/bench-compare.py` compares any of them (a test fails if either mentions a version). The nightly check still installs and runs the current external tools.

The cleanup runs trusted default-branch code with Actions write permission. It never checks out the commit from the triggering CI run. It does not run on pull-request CI completion; the next main completion or daily fallback removes caches from closed fork and Dependabot pull requests.

### Why the Docker build cache is not in this budget

The image builds cache to `ghcr.io/rom-weaver/<image>:buildcache-<arch>`, not `type=gha`. Publishing runs only when a release pull request merges, and Actions entries are evicted after seven days without a read, so a gha cache was reliably cold by the next release while `mode=max` still wrote the whole layer graph - Rust builder stage included - into the 10 GiB budget above. Those entries were also beyond the cleanup's reach, which reaps closed-pull-request scopes while these were written on a tag. A registry cache costs no Actions budget, expires on no timer, and the `docker` job in `ci.yml` reads the same refs.

Cache **mounts** (`--mount=type=cache`) are a separate mechanism and remain local-only: BuildKit exports them to neither backend, so CI always pays a cold compile for the layer that runs the build.

## Secrets

| Secret | Used by | For |
| --- | --- | --- |
| `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID` | `ci.yml`, preview cleanup | Pages Direct Upload and preview deletion |
| `CLOUDFLARE_ZONE_ID` (optional) | `ci.yml` | Maintaining the `/assets/*`, negotiated-page, offline-copy, and MCP discovery zone Cache Rules and purging negotiated pages after custom-domain deploys; the API token also needs Cache Rules edit and Cache Purge permissions |
| `RELEASE_PLEASE_TOKEN` | `release.yml` | Release pull request and release-metadata operations |
| `PACKAGE_MANAGER_TOKEN` | `release.yml` | Pushing stable releases to the Homebrew tap and Scoop bucket repositories |
| `WINGET_TOKEN` | `release.yml` | Classic `public_repo` token that opens stable-release pull requests on `microsoft/winget-pkgs` from its owner's fork |
| `NPM_BOOTSTRAP_TOKEN` (optional) | `npm-publish.yml` | First publication of a newly added npm package before trusted publishing can be configured |
| `GITHUB_TOKEN` | everywhere | ghcr.io, releases, statuses, cache deletion |

crates.io needs no stored secret - `rust-lang/crates-io-auth-action` mints a short-lived token from the workflow's OIDC identity.

npm trusted publishing likewise uses the workflow's OIDC identity and needs no stored npm secret.

Permissions are declared per workflow and widened per job rather than granted workflow-wide; `cache-cleanup.yml` starts from `permissions: {}` and takes `contents: read`, `actions: write`, and `pull-requests: read`.

## Gotchas

- **Third-party actions are pinned by commit SHA, first-party `actions/*` by major tag.** The version stays in a trailing comment (`# v4`) so Dependabot's weekly github-actions group can still propose bumps. `dtolnay/rust-toolchain` is pinned to the `stable` branch head it used to float on (`# stable`); bump it deliberately, since the toolchain version it installs still comes from `.config/mise.toml`.

- **Never set `RUSTFLAGS` in the wasm build job.** Cargo *replaces* configured target flags instead of extending them, silently dropping shared memory, LTO, and exports. The same restriction applies to `wasm-check`: replacing the configured flags checks a different target configuration even when no linking occurs.
- **`cargo publish --dry-run` exits 0 when a package sets `publish = false`**, so that CI gate becomes a silent no-op rather than an error.
- **A glob of `*[bot]` does not match a bot login.** In a bash `[[ ]]` pattern `[bot]` is a character class, so it matches a trailing b, o or t - never the literal `[bot]` every GitHub App account ends with. `cla-gate.mjs` escapes the brackets before matching; any new glob-matching code needs the same.
- **The root `package-lock.json` needs generated `@rom-weaver/*` optional entries.** The scope is not fully published when Release Please opens a new release PR, so `scripts/sync-version.mjs` writes local platform-package lock entries without registry `resolved`/`integrity` fields. A lefthook `root-lock-sync` hook guards this.
- **`COPY --chmod` silently drops the sticky bit.** It takes the low nine bits only, so `--chmod=1777` yields `drwxrwxrwx`, not `drwxrwxrwt`. Naming a directory as the COPY *source* does not preserve its mode either - only its contents are contributed, and the destination is recreated 0755. The CLI image needs a sticky-writable `/work` and has no shell to `mkdir` with, so it builds the directory in a throwaway stage and copies the **parent**, which does preserve the mode of everything inside. Verify with `ls -ld /work` from a shell-bearing stage; `drwxrwxrwt` is the passing result.

## Additional correctness evidence

The independent signals below target plausible incorrect implementations and changes that weaken evaluation. They are evidence, not an AI quality score. Each signal has its own command, status, and artifacts.

| Signal                 | Tier                                                                   | Detects                                                                                                                                                           | Does not establish                                                                |
| ---------------------- | ---------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| Architecture           | Nightly `ci.yml` + manual dispatch                                     | Cargo reverse dependencies, competing domain errors, direct OPFS/worker API, transitive main-thread reachability and generated-name ownership violations          | External-package internals or a complete Rust syntax proof                        |
| Verification diff      | Nightly `ci.yml` + manual dispatch                                     | Focused tests; unjustified new skips/suppressions; removed justifications                                                                                         | Approval of intentional weakening; review findings still need a human             |
| Test selection         | Nightly `ci.yml` + manual dispatch                                     | Missing feature-gated example selection and empty/changed browser suite patterns                                                                                  | That statically discovered tests passed                                           |
| Frozen reference       | Nightly `ci.yml` when selected since the last green nightly; manual dispatch | ZIP/7z decoding and CHD/RVZ/7z compressed-payload mismatches against frozen versioned oracles                                                                     | Whole-archive CHD/RVZ/7z byte parity or every container format                    |
| Properties             | Ordinary Rust/unit/WASM tests; heavier weekly/manual Rust cases        | Edge-heavy patch/container round trips, path normalization, independent checksum chunking, thread determinism, save edit isolation, lifecycle/resource invariants | Correctness for arbitrary inputs or shared round-trip bugs                        |
| Mutation               | Advisory nightly `ci.yml` lane since the last nightly that ran it; broad weekly/manual deep lane; rotating weekly container, CLI, save, and webapp lanes | Plausible alterations not caught by the selected tests                                                                                                            | Test sufficiency; timeouts are not catches, unviable mutants are counted, not failed, and the nightly sweeps list gaps without failing                         |
| Fuzz                   | Advisory nightly smoke for changed areas; weekly/manual long runs       | Structured IPS apply disagreement, malformed saves/weaves, CUE/GDI states, owned DCP ZIP and ISO9660 metadata                                                    | Exhaustive input coverage, correctness, or general resource bounds                |
| Regression proof       | Selective manual/CI invocation                                         | Exact new test fails behaviorally at merge base and passes at candidate                                                                                           | Compile/setup/discovery failure as evidence                                       |
| Coverage               | Existing weekly/manual coverage workflow                               | Instrumented Rust/example and browser-host source execution; ignored/filtered test counts                                                                         | Correctness, Rust guest coverage from V8, or worker-context coverage from page V8 |
| Changed coverage       | Weekly/manual coverage workflow and local current LCOV plus merge base | Changed measured lines/branches with zero hits, separately from unmeasured lines                                                                                  | That comments/uninstrumented code are uncovered executable code                   |
| Native sanitizers      | Weekly/manual deep lane                                                | ASan in selected Rust tests; ASan/UBSan in verified vendored libarchive and LZMA SDK objects                                                                      | UBSan for Rust, assembly, all linked system libraries, or every native path       |
| Miri                   | Weekly/manual deep lane                                                | Compatible core chunk-planner and ordered-writer ownership/byte operations at seeds 0 and 1                                                                       | Soundness of the workspace, FFI, browser code, or all executions                  |
| Bounded model checking | Weekly/manual deep lane                                                | Full-u64 single-chunk production planner arithmetic with explicit assumptions                                                                                     | Unbounded partitions or arbitrary vector sizes                                    |
| Live reference         | Existing nightly `parity.yml`                                          | Compatibility with current external tools                                                                                                                         | A stable oracle independent of upstream changes                                   |

`quality-fast` and the pinned-reference lane run only on the nightly CI schedule, a manual dispatch, or a release pull request update; the selected mutation/fuzz analysis runs only on the nightly schedule or a manual dispatch. Other pull requests and ordinary main pushes do not start these extra runners. On those runs the gate also checks the fast and selected reference jobs; on other pull requests it covers the Rust build, lint, and native test jobs. Apart from the mutation lane, the quality checks compare against the previous successful scheduled CI commit, so changes made since the last green nightly remain visible. If no successful nightly exists yet, path selection runs broadly and the guardrail diff checks against the current commit's parent. Mutation and fuzz remain advisory because baseline survivors and platform/tool cost need observation before a required policy is justified. Their failures stay visible; `continue-on-error` applies only to these advisory jobs, not the existing required tests. The only budget raised for them is the `quality-analysis` job timeout, 90 minutes; the required tests keep theirs.

`quality-plan.mjs` selects mutation for core/checksum/patch changes, fuzz for Rust and fuzz target changes, and reference for core/container/CLI changes. Shared manifests, configuration and quality orchestration select all lanes. Its tests exercise these boundaries. Fast architecture and test-selection guards always run independently of changed paths. Nightly and manual runs compare against the previous successful scheduled CI commit; if none exists, path selection is broad. An empty analysis matrix is explicitly not selected; an empty broad mutation run, Miri selection, sanitizer selection, or model-checking proof is an error. A diff mutation run with no selected mutants explicitly reports no mutation evidence. The mutation lane alone diffs against another baseline (`mutation_base`): the newest of the last 10 completed scheduled runs on `main` whose `Quality signal (mutation)` job ran, whatever that job concluded, found by `scripts/ci/mutation-base.mjs`. Its 90-minute job can time out, a cancelled run never counts as a successful nightly, so a last-successful-nightly baseline would stay stuck and widen the diff every night. A night that skipped the job or did not select it, or that ended before the job existed, keeps the earlier baseline, so its commits stay in the next diff. When none of those runs ran the job, or the lookup fails with a warning, the lane falls back to the last successful nightly. The other quality checks, the native matrix narrowing and the guardrails keep the last successful nightly, so a red nightly never hides untested changes from them. A mutation job that fails or times out still moves the baseline, so its commits are not tested again; the advisory issue reports it.

`quality-deep.yml` runs nightly and by dispatch, with independent jobs and timeouts. They are a 98-shard broad mutation sweep split over seven nights (one or more selected shards on dispatch), 15-minute-per-target fuzzing, native sanitizers, Miri, Kani, 256-case Rust patch/container properties, and a separate production-WASM browser lifecycle/resource lane. The lanes other than mutation run on Thursday. Ordinary Rust property tests default to 32 cases.

`plan-mutation` (`scripts/quality-deep-plan.mjs`) gives each night every seventh shard, 14 in all, and expands `mutation_shard=all` into all 98. The night comes from the date, so a skipped run is not made up until the next week. Manual dispatch accepts a single `i/n` shard or shard indices like `1,3,4,5`. Both Rust mutation lanes deal mutants to shards one at a time (`--sharding round-robin`), so no shard gets a whole slow crate.

Each `mutation-sweep` job has a 360-minute timeout, with up to 20 running at once. All 14 of a night start together. The slowest needs most of the 3 hours before 6 AM. It sets `QUALITY_MUTATION_JOBS=1` for one `cargo-mutants` worker per 4-core runner. One worker prevents CPU and memory starvation.

On Linux, `scripts/quality-mutation-runner.sh` caps each test binary at 6 GiB of address space. Set `QUALITY_MUTATION_MEM_LIMIT_KB` to override the limit, or `0` to disable it. Unbounded-allocation mutants then abort the test instead of crashing the runner.

Scheduled and `all` sweeps share the `sweep` concurrency group. Single-shard and subset dispatches key their concurrency group on `mutation_shard`. Distinct shard dispatches do not cancel each other or an active sweep.

Setting `mutation_only=true` on dispatch skips the non-mutation `assurance` and `browser` jobs.

`quality-deep-rotation.yml` also runs nightly. Its two rotating lanes cover the code that the sweep leaves out:

- `mutation-wide` mutates the containers and CLI crates, the save engine, and the core file I/O (`.config/mutants-wide.toml`).
- `mutation-webapp` mutates the webapp's `lib`, `platform`, `storage`, `wasm`, and `workers` TypeScript. It runs the unit tests against that code with StrykerJS.

Together they are too large for one week. Each week takes one eleventh, split over its seven nights. The next week takes the next eleventh (`planRotation` in `scripts/quality-deep-plan.mjs`). The week and the night come from the date, so a skipped run is not made up until its turn comes again. To run a week by hand, set `rotation` to `0` through `10`, or to `current`.

Set `sample` to run only that many shards of each lane. A manual run takes the whole week, on at most 12 runners.

StrykerJS has its own manifest and lockfile in `packages/rom-weaver-webapp/mutation`, so an ordinary webapp install does not download it. It edits the sources in place and restores them afterward, because the tests read files outside the package. A file's path decides its week, so edits never move a file out of the rotation. A night's webapp shard runs as two jobs, each with half of its files.

Container properties compare independently generated paths/bytes after ZIP and 7z creation at thread budgets 1 and 3, including empty entries, 64/128 KiB boundaries, byte-identical outputs across budgets and unsafe member names. The CI import-graph classifier test also covers the real runtime suite’s host helpers outside worker directories; ordinary unrelated UI changes retain their existing selection.

Browser lifecycle sequences print fixed seeds; the real OPFS sweep compares entry counts at fixed budgets using live/peak handles, buffers, and worker counts, allowing the existing worker-pool headroom. The real-runtime suite holds native archive selection open, replays an actual stale response, cancels/disposes operations, retries after a CRC failure, and checks listener/request/output ownership and released exclusive OPFS handles. Scheduled/manual runs use twelve seeds instead of two. Existing many-entry checks remain intact.

The BPS progress contract uses independently authored patch actions and asserts exact stage/format/command/family/label/status and monotonic percentages for both apply paths; a focused mutation run caught all seven meaningful reporter mutations. A redundant explicit `details: None` initializer was removed, with the contract test preserving the shared default, rather than introducing an equivalent-mutant exclusion.

### Interpretation and exclusions

Mutation artifacts retain outcome locations, diffs and logs. `CaughtMutant`, `MissedMutant`, `Timeout` and `Unviable` are reported separately; unviable mutants never compiled, so they do not fail the lane, and baseline failures invalidate the run. There are no equivalent-mutant claims.

The nightly sweeps, `mutation-sweep` in `quality-deep.yml` and both lanes of `quality-deep-rotation.yml`, set `QUALITY_MUTATION_GAPS=report`: surviving and timed-out mutants are listed in the log and the summary artifact, and do not fail the job. A broken baseline, a run with no caught mutant, and a run that did not finish still fail. Without the variable, which includes local runs and the `ci.yml` diff lane, a surviving or timed-out mutant fails.

The initial core scope is a positive list of pure/low-I/O modules; codecs, OS I/O and generated schema catalogs are not measured by this lane. The rotating `mutation-wide` lane measures the save engine and `io.rs`, but still not the save schema catalog, whose field offsets alone are about 16,000 mutants.

In the `mutation-webapp` lane, a mutant that no unit test reaches counts as surviving. A mutant in module-level code reruns every related test, which takes a few minutes each. Components are not measured. `.config/mutants.toml` excludes only patch `test_support.rs`, which constructs tests rather than shipped behavior. `.config/mutants-wide.toml`, the `mutation-wide` lane, excludes the save schema catalog, `crates/**/tests/**` and `emulator_runtime/tests.rs`. Cargo-mutants respects gitignore so build trees and agent scratch cannot recursively enter the sandbox. Add a narrow exclusion with its reason in the file for its lane; the verification-diff checker surfaces changes for review.

Verification findings distinguish blocking errors from review signals. Added `.only`/focused tests fail. New skips, `.todo`, conditional skips and disable comments require an adjacent `quality-reason: <specific reason>` (at least ten characters), or a descriptive Rust `#[ignore = "reason"]`. A reason does not approve the exclusion: it turns the finding into review evidence. JSON policy changes are analyzed structurally; JSONC/TOML/YAML configuration, snapshots, fixtures, assertion removal and checker changes are conservatively surfaced for review. The trusted runner executes the merge-base guardrail implementation when it exists; first introduction is explicitly a bootstrap. Workflow changes still require review; this does not protect against a reviewer approving removal of the check itself.

Architecture allowances name exact existing storage/root owners and the synchronous worker owners, with reasons in `quality-architecture.mjs`. Fourteen existing browser presentation/enriched type declarations are grandfathered by path and name; new protocol duplicates fail. Vendored chd-rs/nod/xdvdfs domain errors and the central core error module are outside the domain-error scan. Rust derives/implementations use narrow syntax analysis, not a complete Rust AST. JavaScript/TypeScript checks use the lockfile-pinned existing Oxc parser. The AST import graph starts at the HTML entry points, follows runtime imports/re-exports/literal dynamic imports, and rejects worker-only modules reachable on the main thread. Worker asset boundaries and erased type imports do not create runtime edges. Missing entries, unresolved local modules, aliases and opaque dynamic imports fail rather than silently truncating the graph. External package internals are outside this first-party graph. Generated drift still uses `typegen-check`. Crates set `autotests = false` and compile one `tests/integration.rs` binary, so every `tests/*.rs` file must be a test target root or a `mod` of one; Cargo would otherwise skip it silently. Existing thread/CSS/touch checks remain separate and unchanged.

The frozen ZIP oracle is `scripts/quality-reference-fixture.json`: Info-ZIP Zip 3.0, `-X -9`, a mathematical 8,193-byte input and fixed timestamp. A second oracle, `scripts/quality-reference-7z-fixture.json`, freezes bsdtar 3.8.9 7z output for the same generated input; its producer library versions are recorded in the manifest. Both input and archive hashes are validated; the verifier extracts and compares and cannot regenerate answers.

`scripts/quality-reference-encoder.json` additionally freezes generated inputs and compressed payloads from chdman 0.289.0, dolphin-tool 0.2606.2 and 7-Zip 26.02, recording exact executable versions/hashes and commands. CHD metadata/map and RVZ framing/layout differ between implementations, so these cases compare canonical compressed hunk/group/stream bytes rather than claiming whole-archive equality. RVZ frames are independently decoded and bounded before comparison.

All oracles are loaded before candidate commands execute; verification has no regeneration path. No external reference tool/network is needed in this lane. Fixture changes are explicit review signals. Live/latest parity remains a separate compatibility job and may change when upstream changes.

Fuzz corpus seeds are generated from redistributable structured examples; crashes are uploaded, never added automatically to tests. The IPS target has an independent literal/RLE interpreter and bounded output; saves start valid before mutation, and CUE/GDI seeds reach metadata handling. Smoke runs use a fixed seed and 15 seconds per target; deep runs use 900 seconds. RSS, input and per-case time limits are fuzzer bounds, not proofs of parser complexity. The weave target delegates to the production validator through a feature-gated `fuzzing` seam, exercises bounded valid dependency graphs and independently checks normalized members/checksums and ordering. The DCP target independently writes ZIP records, checks manifest classification, extracted bytes/CRC and length/offset bounds. The ISO9660 target independently writes directory/PVD records and checks field values, identifier normalization, sector padding and truncation. These are repository-owned parsers, not vendored nod/xdvdfs wrappers. Additional patch formats and filesystem implementations remain outside this initial target set.

Sanitizers require Linux x86_64 and pinned nightly Rust plus Ubuntu clang-18/compiler-rt packages. The distro patch version is recorded rather than claimed immutable. The selected full libarchive module and production 7z short-period LZMA2 regression must actually be discovered.

`nm` must find ASan and UBSan symbols in both built `libarchive.a` and `liblzma_sdk.a` before the lane runs. Native dependencies are compiled in a separate target directory with C/C++ sanitizer flags. This verifies both vendored native archives, including the production LZMA2 writer/overlapping-match decoder path. Assembly and linked system libraries remain outside the verified instrumentation.

Exercising the SDK exposed misaligned typed wire accesses and zero-length null-pointer advancement during finalization. Repository-owned forced-include byte accessors and an exact staged bridge patch fix those cases; the vendored snapshots remain verbatim. A native harness checks unaligned endian accesses, neighboring canaries and zero/positive pointer advancement under GCC/clang ASan and UBSan. Compiler runtime tests run on Linux; structural integration tests run on every host.

Miri deliberately filters compatible pure core helpers; codecs/FFI/platform/browser tests are excluded rather than forced through unsupported calls.

Kani 0.68.0 uses its bundled compiler/CBMC. The single-chunk proof covers full-u64 lengths with positive chunk size at least length and unwind 3, and checks empty/single-chunk offsets, index, exact length and overflow safety. Multi-chunk attempts bounded at 64 and then 8 bytes exhausted local solver memory; those attempts are not proofs and their harnesses are not retained. Compiler wrappers are cleared for Kani because sccache cannot recognize `kani-compiler`.

Rust coverage now runs both feature-gated example targets with `typescript-types,wasm-app`, retaining earlier profiles. Artifacts contain discovery lists, execution logs, and `selection.json` with passed/ignored/filtered counts. Discovery lists the instrumented binaries with the same targets, features and optional branch flags as execution; it does not compile a second uninstrumented test set.

Doctests are executed but stable llvm-cov does not instrument them; that distinction is explicit. Opt-in `coverage-rust-branch` uses pinned nightly branch instrumentation. The V8 suites measure TypeScript host code; they do not measure WASM guest Rust, native C, or claim complete worker isolate coverage. The summary labels that limit and rejects reports with no executed source lines.

The coverage workflow fetches its chosen base (dispatch `base_ref`, default `main`), records the fetched commit, and reports changed coverage from all four successful suites; it does not publish diff evidence after a suite failure. Stable Rust supplies lines; browser V8 supplies decisions where available.

Separate summaries retain surviving mutants, invalid mutation outcomes, fuzz target failures, runtime assertion failures, coverage gaps/test-selection counts and reference mismatches. Live parity uploads its log and its own status separately from pinned parity.

See [local reproduction](reproduce-ci-locally.md#additional-correctness-checks) for commands and regression-proof reporting.
