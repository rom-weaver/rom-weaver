# Reproduce a CI failure locally

Use the failed job name to choose a local check. Use the broad gate when you need to check the complete change. For what each workflow is and when it runs, see [Continuous integration](ci.md).

<!-- START doctoc -->
## Table of contents

- [Match a specific job](#match-a-specific-job)
- [Run release regressions](#run-release-regressions)
- [Prevent repeat failures](#prevent-repeat-failures)
- [Reproduce the Docker jobs](#reproduce-the-docker-jobs)
- [Check the complete change](#check-the-complete-change)
- [Still red in CI but green locally?](#still-red-in-ci-but-green-locally)
- [Additional correctness checks](#additional-correctness-checks)
  - [Prove a bug-fix regression test](#prove-a-bug-fix-regression-test)

<!-- END doctoc -->

## Match a specific job

```bash
mise run actionlint ::: docs-lint ::: shellcheck ::: hadolint # repo-lint
node --test scripts/ci/classify-changes.test.mjs             # change boundaries
node --test scripts/ci/docker-matrix.test.mjs                # image/arch leg planning
node --test scripts/ci/wasm-runtime-coverage.test.mjs        # wasm_runtime vs. the suite
mise run fmt ::: clippy ::: typegen-check ::: whitespace ::: thread-guards
mise run test-rust # rust-host
mise run licenses-check ::: deny-policy ::: machete # rust-lint
mise run libarchive-bindings-check                 # rust-lint, needs the WASI SDK
mise run identify-data
cargo publish --workspace --locked --dry-run --no-verify --allow-dirty # rust-host
mise run wasm-check                                          # local threaded-target check
mise run build-wasm-prod                                     # wasm
npm test                                                     # repository tooling tests
npm run docs:lint                                            # owned Markdown
npm --prefix packages/rom-weaver-webapp run lint             # webapp lint fan-out
npm --prefix packages/rom-weaver-webapp run test:static              # icons + icon check + root/webapp script tests + unit
npm --prefix packages/rom-weaver-webapp run test:browser:wasm
npm --prefix packages/rom-weaver-webapp run test:browser
npm --prefix packages/rom-weaver-webapp run test:e2e:webapp
npm --prefix packages/rom-weaver-webapp run build
npm --prefix packages/rom-weaver-webapp run test:performance     # performance gates
```

The performance gates need the production WASM artifact and the webapp build first (`mise run build-wasm-prod`, then `run build` above). The audit picks a free port unless `PORT` is set.

`actionlint` is shellcheck-aware and lints inline workflow `run:` scripts; the separate `shellcheck` task covers the tracked shell files, and `npm test` covers the Node.js tooling.

## Run release regressions

From the repository root, run the browser and CLI regression gate:

```bash
mise run test-e2e-fast
```

The gate builds production WASM and the webapp, then checks the worker runtime chunk guard. It runs CLI, Chromium, WASM, and E2E tests. E2E reuses the checked bundle.

Build or chunk-guard failures stop the gate. Its summary reports each stage and total time, including preparation.

| Behavior | Regression coverage |
| --- | --- |
| Patching | CLI formats, chains, headers; browser Create → Apply byte parity. |
| Weaves | CLI schema, selection, members; browser export → import → Apply byte parity. |
| Archives | CLI valid/damaged streams; browser ZIP roundtrip and recovery. |
| Checksums | CLI ranges, empty files, vectors; browser independent hashes and mismatch recovery. |
| Trim | CLI batches/platforms; browser exact NDS extent. |
| Saves | CLI failure atomicity/retry; browser edit, checksum repair, download, reopen. |
| Other workflows | Native/browser/WASM Identify, cheats, disc images, PPF Undo. |
| Browser state | Settings, navigation, mobile accessibility, worker recovery, seeded lifecycles, OPFS handle counts. |

Also run Rust/frontend unit tests, documentation, and tooling checks:

```bash
mise run ci
```

Run browser component checks in WebKit, using isolated persistent profiles and sequential file processes:

```bash
npm --prefix packages/rom-weaver-webapp run test:browser:webkit
```

Run WebKit E2E against the same production bundle:

```bash
ROM_WEAVER_CHANNEL=prod ROM_WEAVER_E2E_USE_PREBUILT_DIST=1 npm --prefix packages/rom-weaver-webapp run test:e2e:webapp:webkit
```

CI runs WebKit E2E as two legs. Append `-- --a11y-app` (navigation, accessibility, hydration) or `-- --docs-journeys` (docs pages, journeys) to run one leg. Chromium E2E also runs as two legs in CI: `-- --a11y` (navigation, accessibility, hydration, docs pages) and `-- --links-journeys` (link audit, journeys).

For the larger valid codec, level, and thread matrix:

```bash
mise run test-e2e-nightly
```

Run nightly after production checks: it replaces local assets with development builds.

Fixtures cannot cover every input. Keep platform CI and [real-device checks](mobile-safari-verification.md) for hardware coverage.

## Prevent repeat failures

Before pushing webapp or published-doc changes, check the generated bundle, even when lint and pre-commit hooks pass.

The pre-push hook runs steps 1 and 2 when CI's change classifier (`scripts/ci/classify-changes.mjs`) selects the webapp build for the commits since the default branch. It skips them for other pushes and when the pushed commits are not the checked-out `HEAD`. The hook runs `build-wasm-fast`, which skips link-time optimization (LTO), wasm-opt, and Brotli quality 11. It keeps a module already built from the current inputs, such as a production one.

It also skips both steps when the same checks already passed on the identical state. That state is the same plan, `HEAD` tree, uncommitted tracked changes, and untracked unignored files.

The record lives under `$XDG_STATE_HOME/rom-weaver/pre-push` (default `~/.local/state`), one file per checkout. Delete it to force a rerun after changing dependencies or toolchains. The state does not track them.

That module satisfies the guards but says nothing about size or speed. It does not prove that the production profile builds. Set `ROM_WEAVER_PRE_PUSH_WASM=prod` to build the production module instead. Another checkout's production module for the same inputs is copied, not rebuilt ([development guide](development.md#build-and-run-the-webapp)).

Set `ROM_WEAVER_PRE_PUSH_E2E=1` to add `test:e2e:a11y` on the same bundle for UI changes, or push with `--no-verify` to skip the hook.

1. Prepare the worktree with the [development guide](development.md#linked-worktrees). Build WASM from the current sources with `mise run build-wasm-fast` for the bundle guards. Use `mise run build-wasm-prod` when size or speed matters; only it matches CI's artifact.
2. From the repository root, build the production channel and run the chunk and Brotli sidecar guard:

   ```bash
   ROM_WEAVER_CHANNEL=prod npm --prefix packages/rom-weaver-webapp run build
   npm --prefix packages/rom-weaver-webapp run check:worker-chunk
   ```

3. If the guard fails, follow the error. A chunk error names the chunk and the `ARCHITECTURE.md` bullet that explains the invariant; a missing `.br` file points to `packages/rom-weaver-webapp/scripts/vite-config/brotli-sidecars.mjs`. Rerun it after the fix.
4. For UI changes, also run the affected browser tests and `test:e2e:a11y`. Run `test:e2e:webapp:webkit` for Safari-sensitive behavior. Reproduce failures against the same production channel as CI. When changing tutorial steps, Settings controls, or navigation, check the browser assertions, E2E locators, and screenshot targets together. Prefer stable state attributes for readiness; keep assertions for intended step counts and content.

Choose browser test files from the behavior you changed. These are starting points, not an exhaustive dependency map; include other affected tests and run the full browser suite when shared behavior makes the selection unclear. Paths below are relative to `packages/rom-weaver-webapp/tests/browser/`.

| Changed behavior                                  | Browser test files                                                         |
| ------------------------------------------------- | -------------------------------------------------------------------------- |
| Docs navigation, tutorial entry points, app shell | `webapp.browser.test.js`                                                   |
| Remote URL imports and restoring imported files   | `remote-url-session.browser.test.js`                                       |
| Create source selection, swapping, and queues     | `create-form-queue.browser.test.js`                                        |
| Settings state and persistence                    | `settings-context.browser.test.js`, `settings-persistence.browser.test.js` |
| Codec menu interactions                           | `codec-combobox.browser.test.js`                                           |

From the webapp directory, pass one or more files to the existing runner. For example:

```bash
cd packages/rom-weaver-webapp
npm run test:browser -- tests/browser/webapp.browser.test.js
```

After the production build and size check above, reuse that bundle for accessibility or E2E checks, also from the webapp directory:

```bash
ROM_WEAVER_CHANNEL=prod ROM_WEAVER_E2E_USE_PREBUILT_DIST=1 npm run test:e2e:a11y
```

The accessibility shard also checks keyboard navigation at desktop and mobile widths: the skip link preserving the current route and moving focus to main content, Settings and reset dialog names and focus, Escape and cancellation focus return, saving settings, and opening the file picker. It asserts focused ARIA snapshots alongside accessible-name and role checks. The raw and archive Apply journeys select files through the keyboard file picker and activate Apply through the tab order and Enter, then verify the downloaded bytes. These checks run headlessly in Chromium and WebKit using the existing Playwright dependency.

Treat these as regression checks, not screen-reader certification. They do not run NVDA or VoiceOver or verify spoken live-region announcements. For those checks, use a real screen reader to import files, select and reorder patches, apply a patch, and confirm progress, errors, and completion announcements. Guidepup can automate real-reader journeys on Windows (NVDA) or macOS (VoiceOver) with a headed browser; it requires a separate platform runner.

Use `test:e2e:webapp` for all Chromium E2E scenarios or `test:e2e:webapp:webkit` for WebKit with the same environment. Rebuild and recheck the chunk guard after changes to build inputs; the prebuilt option validates the channel and required files, not source freshness. Do not reuse a bundle from an earlier revision. Running E2E without these variables builds again and defaults to the development channel.

For webapp build or tooling changes, run `npm run test:scripts` from the webapp directory. From the repository root, `node --test scripts/ci/*.test.mjs` checks the change classifier and its WASM dependency coverage without compiling Rust or launching browsers. The pre-commit hook runs these CI script tests when CI files, webapp JavaScript/TypeScript, or fixture trees change, including runtime imports outside `src/wasm`.

If the final `CI gate` job reports `webapp-chunk-guard=failure`, open **Build WASM module + webapp → Worker runtime chunk guard**. The build job can be green because that step deliberately continues on error; the final aggregate still blocks the change.

Retry browser crashes or connection failures only after checking the first error. A repeated missing locator, changed count, accessibility violation, or size-budget failure needs a fix; increasing timeouts or rerunning the same assertions does not address it.

## Reproduce the Docker jobs

`docker` runs only on image-plumbing changes. Reproduce it most directly with the source-build commands in the [self-hosting guide](../hosting/self-hosting.md). The `docker` job passes `IDENTIFY_DATA=prebuilt` to every leg it builds. For the CLI image it stages `target/identify-release/share`. Run `mise run identify-data` and `node scripts/build-identify-release-data.mjs --tree-only` before that variant. For the webapp image it stages the built packs under `target/identify-data/v1`. Before that variant, run:

```bash
mise run identify-data
rm -rf target/identify-data/v1
mkdir -p target/identify-data
cp -a crates/rom-weaver-cli/data/identify/v1 target/identify-data/v1
```

`docker-prebuilt` is `docker build --file packages/rom-weaver-webapp/Dockerfile --build-arg DIST=prebuilt .` with the bundle staged under `prebuilt/`. Every selected CLI leg in `docker` also smoke-tests the `BINARY=prebuilt` (with `IDENTIFY_DATA=prebuilt` and `DOCS=prebuilt`) release path using stub files.

Build the clean source-input check even when using prebuilt identify data:

```bash
docker build --target identify-data-verify .
```

Run the container checks against your locally tagged images:

```bash
node scripts/ci/docker-smoke.mjs --image rom-weaver-cli:local --kind cli
node scripts/ci/docker-smoke.mjs --image rom-weaver-webapp:local --kind webapp
```

Both commands need Docker, Node.js, and Python 3. The webapp check also needs the webapp dependencies and Playwright Chromium installed. It runs HTTP, HTTPS, the documented Nginx subpath configuration, and a browser import/apply/download journey. It creates and removes its own containers, network, and synthetic fixtures.


<a id="run-the-broad-gate-first"></a>

## Check the complete change

After the matching check passes, run the complete local gate:

```bash
mise run ci
```

The pre-commit hooks select lint and CI script checks from staged paths. CI uses the same tasks, then adds tests, builds, publishability checks, and macOS and Windows Rust jobs. `mise run ci` runs repository tests, webapp script tests, lint, and unit tests, then builds the production webapp once and checks its worker chunk graph before browser suites run. E2E reuses that same production bundle. It does not reproduce those other operating systems or run every hosted check: run Lighthouse separately with `test:performance`, and use the matching commands above for publishability checks.

## Still red in CI but green locally?

Check the [CI constraints](ci.md#gotchas), including Cargo target-flag replacement and the publishability check for packages with `publish = false`. Compare the failed job's toolchain, environment variables, and command with the local run.

## Additional correctness checks

Install dependencies with the worktree setup helper before invoking the AST guards. Tools are pinned in `.config/mise.toml`; expensive analyses have independent entry points. Run the fast checks from the repository root:

```bash
mise run quality-architecture
mise run quality-selection
mise run quality-guardrails main
node --test scripts/quality-*.test.mjs scripts/coverage-rust.test.mjs
```

Review the JSON guardrail findings even when the command succeeds: `review` means intentional/uncertain evaluation changes need attention; `error` blocks the gate. Use a fetched target ref or exact base SHA. Missing merge-base history is an error, not an empty successful diff. Local guardrail comparison includes tracked working changes; stage new files so Git can include them in the comparison.

Run focused or broad mutation evidence:

```bash
mise run quality-mutation diff main
mise run quality-mutation broad
mise run quality-mutation broad 0/98
mise run quality-mutation wide 0/480
mise run quality-mutation list
```

`wide` covers the containers and CLI crates, the save engine, and core file I/O. The webapp has its own tool, installed on its own. It edits `src` in place and restores it when it ends. Commit or stash your changes first:

```bash
npm --prefix packages/rom-weaver-webapp/mutation ci --ignore-scripts
mise run quality-mutation-webapp 0/64
```

Inspect `.agent/quality-mutation/summary.json` and `mutants.out` for surviving locations and timeouts. A timeout is not a test catch. A local run fails on either; the nightly sweeps set `QUALITY_MUTATION_GAPS=report` and only list them. Unviable mutants (ones that fail to compile, such as `Default::default()` for a type without `Default`) are counted under `unviable` but neither catch nor fail the run; a broken baseline build still fails it. Investigate an apparent equivalent survivor before proposing a narrow documented exclusion. Do not relax limits merely to make a run green.

Run the independent property checks:

```bash
cargo test -p rom-weaver-patches --test integration behavior_properties::
cargo test -p rom-weaver-containers --test integration behavior_properties::
cargo test -p rom-weaver-checksum edge_checksum_chunking
cargo test -p rom-weaver-save single_money_edit_preserves
```

Set `PROPTEST_CASES=256` for deeper runs. Preserve a reported proptest regression seed when fixing failures. The patch suite includes boundary sizes, independent streaming apply paths, thread budgets and an explicit UPS scan/chunk boundary matrix.

Run worker lifecycle and OPFS resource checks from the webapp package after preparing the current WASM artifact:

```bash
npm run test:unit -- worker-lifecycle-properties.test.ts
npm run test:browser:wasm -- browser-runtime-lifecycle.test.mjs browser-opfs-many-entries.test.mjs
ROM_WEAVER_WASM_EXHAUSTIVE=1 npm run test:browser:wasm -- browser-runtime-lifecycle.test.mjs browser-opfs-many-entries.test.mjs
```

Compare live/peak handles and buffered bytes at fixed concurrency as entry counts increase. Worker counts include the documented pool headroom. These are deterministic resource assertions, not wall-clock performance budgets. The real runtime suite prints reproducible seeds and checks cancellation, stale responses, retries after CRC failures, idempotent cleanup, listener/request removal and released OPFS handles. Use the heavier command for twelve runtime seeds and the extended entry-count matrix.

Prepare the pinned nightly toolchain for fuzz, sanitizer and Miri lanes:

```bash
rustup toolchain install nightly-2026-08-25 --component rust-src,miri
mise run quality-fuzz smoke
mise run quality-fuzz deep
node --test scripts/quality-native-unaligned.test.mjs
mise run quality-sanitizer
mise run quality-miri
mise run quality-kani
```

Fuzz artifacts live under `fuzz/artifacts/<target>/`. Replay one with the pinned `cargo +nightly-2026-08-25 fuzz run <target> <crash-path>`. Minimize with the same command's `tmin` subcommand. Promote the minimized bytes into an ordinary test that checks the intended behavioral error, preferably expressing small inputs directly rather than adding binary blobs. The empty-filename CUE/GDI regression is an example. Targets also include `weave_parse`, `dcp_zip` and `iso9660`; pass a target after `smoke` or `deep` to focus the run. The weave harness activates the CLI-only `fuzzing` seam without enabling it in normal release builds. Do not commit generated corpus growth, target directories or crash artifacts. Miri/sanitizer discovery and instrumentation records live under the matching `.agent/quality-*` directory; Kani retains its solver log and bounded assumptions.

Build the native candidate and verify the frozen reference:

```bash
cargo build --locked -p rom-weaver-cli --bin rom-weaver
mise run quality-reference
```

The command verifies ZIP/7z extraction and CHD/RVZ/7z canonical compressed payloads, reporting frozen tool versions, provenance and hashes. Whole-archive layouts can differ; the encoder manifest records the exact comparison scope. It never rewrites the frozen oracle. Use the existing live parity workflow separately for current upstream compatibility.

Check RetroAchievements hashes against the reference rcheevos code. The first run downloads rcheevos and needs a C compiler:

```bash
ROM_WEAVER_RC_HASH="$(node scripts/ra-hash-oracle/build.mjs)" cargo test -p rom-weaver-checksum --lib rcheevos_reference
```

The script builds the rcheevos revision that `scripts/emulator-runtime/sources.json` pins and prints the binary path. With `ROM_WEAVER_RC_HASH` set, the test runs that binary on each cartridge and disc fixture and compares its hash. Without it, the test compares with hashes recorded from that binary.

Run coverage or opt into nightly branch coverage (also install `llvm-tools-preview` for that nightly):

```bash
mise run coverage-rust
mise run coverage-rust-branch
mise run quality-diff-coverage main dist/coverage/rust/lcov.info --webapp-lcov dist/coverage/react-unit/lcov.info
```

Use only LCOV produced from the current candidate. `changed-lines.json` separates covered, zero-hit, and not-measured lines and branch records; not-measured includes comments and unsupported/instrumentation-omitted code. The stable Rust lane has no branch instrumentation; browser LCOV may have decision records. Use `--webapp-lcov` for browser-relative source paths; pass `dist/coverage/react-browser` to include every UI shard. Empty report directories fail. Check selection logs before interpreting percentages. The weekly/manual Coverage workflow also combines current Rust, unit, UI and WASM-host LCOV for changed-line/decision reporting; its dispatch `base_ref` selects the comparison branch. Its WASM label measures page-host TypeScript, not Rust guest code or separate worker isolates. An all-zero source report fails.

### Prove a bug-fix regression test

Invoke `quality-regression-proof` with a base ref, package, integration test target, exact test name, a specific behavioral diagnostic and one or more `--test-file` paths. It archives the merge base into task scratch, overlays only Rust tests, and builds base/candidate into separate target directories. Production files and manifests cannot be overlaid. A regression test in a new `tests/*.rs` file also needs its crate's `tests/integration.rs`, which declares it, as a `--test-file`. Required fixture/data dependencies must already be available; their absence is an unproven setup failure, not proof.

For the CUE regression added by fuzzing, the arguments are:

```text
--base main
--package rom-weaver-core
--target integration
--test disc_sheet_regressions::empty_quoted_disc_sheet_filename_is_rejected
--diagnostic "empty filename must be a validation error"
--test-file crates/rom-weaver-core/tests/disc_sheet_regressions.rs
```

Pass them together to `mise run quality-regression-proof`. An optional `--features` argument selects required features. The tool requires the exact named test to fail with the supplied diagnostic and `0 passed; 1 failed` at base, then pass with `1 passed; 0 failed` at candidate. Compile errors, unrelated failures, timeouts and zero-test runs produce `unproven` evidence and a nonzero exit. A new manifest/feature needed by the test may make this mechanism inappropriate; report that limitation rather than transplanting the fix into the base.

An agent's report should name the base SHA, candidate SHA plus uncommitted state if applicable, exact command/test, expected assertion, both outcomes, and the `proof.json`/log paths. Do not simply say “red then green.” Preserve needed evidence before cleaning disposable task scratch.
