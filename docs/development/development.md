# Development guide

ROM Weaver is a Rust workspace with a native CLI and a React webapp backed by a threaded WASI module.

[mise](https://mise.jdx.dev) pins the Rust, Node.js, and Binaryen versions and exposes the repository's build and test tasks.

<!-- START doctoc -->
## Table of contents

- [Prerequisites](#prerequisites)
- [Clone and bootstrap](#clone-and-bootstrap)
- [Build and run the webapp](#build-and-run-the-webapp)
  - [Update the stock EmulatorJS files](#update-the-stock-emulatorjs-files)
  - [Update the emulator core forks](#update-the-emulator-core-forks)
- [Build and run the native CLI](#build-and-run-the-native-cli)
- [Test and lint](#test-and-lint)
- [Generated files](#generated-files)
- [Translations](#translations)
- [Dependencies](#dependencies)
  - [bzip2 backend](#bzip2-backend)
- [Linked worktrees](#linked-worktrees)
- [Project map](#project-map)

<!-- END doctoc -->

## Prerequisites

Install these system tools before the first build:

- [mise](https://mise.jdx.dev/installing-mise.html), which installs and pins everything in [`.config/mise.toml`](../../.config/mise.toml) - including Rust and Node.js, so neither is a prerequisite here
- CMake, Ninja, pkg-config, Clang with libclang, and a native compiler toolchain. `mise run clippy`, `mise run ci`, and the pre-commit hook build with `--all-features`, which runs bindgen and needs libclang
- [WASI SDK](https://github.com/WebAssembly/wasi-sdk/releases) v33 or newer for web builds
- ccache and sccache are installed by mise at the versions pinned in `.config/mise.toml`. ccache reuses compiled C objects and sccache reuses Rust compiler results, across target directories and worktrees.
  - Local dev, test, and `build-wasm-fast` builds compile workspace crates incrementally. An edit recompiles only the changed parts of a crate. Dependencies still come from sccache
  - Release, `build-wasm`, and `build-wasm-prod` builds are not incremental
  - Leave `CARGO_INCREMENTAL` unset. `0` rebuilds an edited crate from scratch, and sccache exits when it is `1`

On macOS with Homebrew:

```bash
brew install mise cmake ninja pkg-config llvm
```

On Ubuntu or Debian:

```bash
sudo apt-get install build-essential cmake ninja-build pkg-config clang libclang-dev
```

Windows cannot build the WASM module, because its compiler wrappers are Bash scripts. The native CLI builds there with MSVC, but the `mise` tasks expect a POSIX shell. Use Linux or macOS for webapp work.

WASI SDK is detected in `/opt/wasi-sdk`, `/opt/homebrew/opt/wasi-sdk`, or `~/.local/toolchains/wasi-sdk-<version>`. Set `WASI_SDK_PATH` when it is installed elsewhere. That detection is [`scripts/wasm/detect-wasi-sdk.sh`](../../scripts/wasm/detect-wasi-sdk.sh), and it is POSIX shell rather than Node.js because mise [renders `[env]`][mise-env] before installing the tools it pins.

[mise-env]: https://mise.jdx.dev/templates.html

## Clone and bootstrap

All vendored source is committed in-tree, so a plain clone is complete:

```bash
git clone https://github.com/rom-weaver/rom-weaver.git
cd rom-weaver
```

Trust and install the pinned toolchains, install both JavaScript dependency sets, and install the repository hooks:

```bash
mise trust
mise install
npm ci
npm ci --prefix packages/rom-weaver-webapp
npm --prefix packages/rom-weaver-webapp exec playwright -- install chromium
npm run hooks:install
```

Run `mise tasks` at any time to list the supported task entry points.

## Build and run the webapp

Choose the WASM build that matches the task:

```bash
mise run wasm-check        # type-check the threaded WASI target
mise run build-wasm-fast   # local development build: no link-time optimization (LTO) or wasm-opt. Keeps a module built from current inputs. Uses its own target directory.
mise run build-wasm        # LTO build without wasm-opt or Brotli
mise run build-wasm-prod   # optimized release build with wasm-opt and Brotli; use it for performance and size work
```

Choose an unused port for each worktree, then start the HTTPS development server. This example uses port 5174; use another port if it is occupied:

```bash
export PORT=5174
npm run dev
```

Open the URL that the server prints. The local certificate may need a browser exception or trust setup. The server supplies HTTPS and the COOP/COEP headers needed for the production `SharedArrayBuffer` runtime.

`npm run dev` runs `build-wasm-fast` when the artifact is missing or its sources changed. The source fingerprint ignores installed tools, so run `ROM_WEAVER_WASM_FORCE=1 mise run build-wasm-fast` after upgrading one. A fast module is slower and larger than a production one. Measure speed or size with `mise run build-wasm-prod`.

The PlayStation 2 core in `packages/rom-weaver-webapp/vendor/emulatorjs.lock.json` is not a stock EmulatorJS build. It is TabStationToo (PCSX2 compiled to WebAssembly), packed as an EmulatorJS core by the `emulatorjs-core` branch of `rom-weaver/TabStationToo`. Its BIOS is ROM Weaver's OpenPS2BIOS build. The lock's `sources` map holds their download URLs: release assets for the core and BIOS, and raw files at a pinned commit for the licences.

To pin another release, change those URLs and the matching SHA-256 values under `files`. Also change the release tags in `packages/rom-weaver-webapp/vendor/emulatorjs/NOTICE`.

The fingerprint also ignores the workspace's own version and the identify data in `crates/rom-weaver-cli/data/`. Only the native CLI bundles that data. `build-wasm`, `build-wasm-fast`, and `build-wasm-prod` build from `<target>/wasm-workspace/`, a copy with the crate version pinned. A version-only release then produces the same module, and browsers keep their cached copy. `build-wasm-twiggy` builds from the checkout without the pin.

All three WASM build tasks share finished modules between checkouts through `${XDG_CACHE_HOME:-~/.cache}/rom-weaver/wasm/`. An entry is keyed by the source fingerprint, build mode, tool versions, and compiler-flag environment, including `HOST_`/`TARGET_` C/C++ overrides and cc's parsing/default switches. Cargo home and ancestor `config`/`config.toml` contents and their recursively included TOML files also enter the key; external configuration paths are included because relative values resolve from those locations. A matching build copies the module and skips Cargo.

The build remaps the Cargo home and Rust sysroot paths that Rust embeds in the module, so the bytes do not depend on where those are installed. The 60 most recently used owned entries are kept. A versioned ownership marker identifies cache entries and staging directories; unmarked directories and symlinks are preserved, including entries from earlier cache versions.

The build skips caching when a source or Cargo configuration file changes during the build. It also skips caching for a change within one second before the input snapshot. A configuration file that is switched and restored counts as a change.

Directory timestamps are not checked. A configuration file created and removed during one build goes unnoticed. A directory swapped for a symlink and restored also goes unnoticed.

If a configuration snapshot cannot be read or parsed, a configuration path traverses a symlink, or `CARGO_HOME` contains parent (`..`) components, the shared cache is disabled and Cargo runs normally. Set `ROM_WEAVER_WASM_FORCE=1` to rebuild and replace both the local artifact and its owned cache entry, `ROM_WEAVER_WASM_CACHE=0` to bypass the cache, or `ROM_WEAVER_WASM_CACHE_DIR` to move it.

By default, build artifacts are written to `packages/rom-weaver-webapp/src/wasm/`. The binary and attribution outputs are gitignored; runtime source and generated TypeScript remain tracked. To keep a separate artifact directory:

```bash
ROM_WEAVER_WASM_OUT_DIR=/path/to/artifacts mise run build-wasm-fast
```

The build synchronizes the artifacts back into the webapp package when the custom directory differs from the default. The threaded target flags and WASI compiler wiring live in `.cargo/config.toml` and `.config/mise.toml`; use `mise exec` for ad hoc target commands:

```bash
mise exec -- cargo check -p rom-weaver-containers --target wasm32-wasip1-threads
```

To synchronize an existing artifact directory without rebuilding, run this command from `packages/rom-weaver-webapp`:

```bash
npm run prepare:dist -- /path/to/wasm-artifacts
```

See the [WASM runtime notes](../../packages/rom-weaver-webapp/src/wasm/README.md) for the browser OPFS and worker API.

### Update the stock EmulatorJS files

`packages/rom-weaver-webapp/vendor/emulatorjs.lock.json` pins each EmulatorJS file by SHA-256. Files without a `sources` entry are stock upstream builds. They download from `baseUrl`, a release of [rom-weaver/EmulatorJS](https://github.com/rom-weaver/EmulatorJS/releases). The upstream content delivery network (CDN) overwrites its nightly files in place, so builds never download from it.

Release assets have no folders. Each stock file therefore needs a unique file name.

To publish and pin an update:

1. On a new branch, change `version` and set the `files` hashes to the current CDN files. The script also saves the files locally, because the pre-push build cannot get them from the old release. Run it in `packages/rom-weaver-webapp`:

   ```bash
   node --input-type=module <<'EOF'
   import { createHash } from "node:crypto";
   import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
   import { dirname } from "node:path";
   const lockFile = "vendor/emulatorjs.lock.json";
   const lock = JSON.parse(readFileSync(lockFile, "utf8"));
   for (const path of Object.keys(lock.files)) {
     if (path in lock.sources) continue;
     const response = await fetch(`https://cdn.emulatorjs.org/nightly/data/${path}`);
     if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
     const body = Buffer.from(await response.arrayBuffer());
     lock.files[path] = createHash("sha256").update(body).digest("hex");
     const target = `vendor/emulatorjs/data/${path}`;
     mkdirSync(dirname(target), { recursive: true });
     writeFileSync(target, body);
   }
   writeFileSync(lockFile, `${JSON.stringify(lock, null, 2)}\n`);
   EOF
   ```

2. Commit and push the branch. Leave `baseUrl` unchanged and do not open a pull request yet: its checks would fail.
3. Find the [EmulatorJS commit](https://github.com/EmulatorJS/EmulatorJS/commits/main) that the CDN serves, usually the newest on `main`. Start the publish workflow with both full commit IDs:

   ```bash
   gh workflow run rom-weaver-release.yml -R rom-weaver/EmulatorJS \
     -f lock_ref=<rom-weaver-commit> -f emulatorjs_commit=<emulatorjs-commit>
   ```

   The workflow checks every hash, then publishes a new `data-<date>-<time>` release with licenses and source links. It publishes nothing if a check fails. If it asks for a source entry, update `.github/rom-weaver/sources.json` in that repository.

4. Set `baseUrl` to the release's download URL, with a trailing slash. Change the release tag in `packages/rom-weaver-webapp/vendor/emulatorjs/NOTICE`.
5. Run `node scripts/ensure-emulatorjs.mjs --force` in `packages/rom-weaver-webapp`. It downloads every file and checks its hash.

Never replace or delete the assets of a published release. Older commits still download them. Do not add stock files to `sources`: `scripts/ci/check-emulator-runtime.mjs` skips the cores listed there.

### Update the emulator core forks

The `sources` entries for Azahar, Dolphin, TabStationToo, and OpenPS2BIOS point to releases of the rom-weaver forks.

- **Nightly releases:** each merge to a fork's release branch publishes a prerelease, such as `2612-nightly.167071a`.
- **Numbered releases:** a maintainer starts the fork's release workflow in GitHub Actions. TabStationToo's is named "Pages". A release is named after the upstream version and a number, such as `2612-rw.1`.

The upstream version comes from the fork's Git history. After a fork merges a newer upstream release, the numbers start at 1 again.

`.github/workflows/emulator-core-updates.yml` looks for newer numbered releases every six hours. It opens one pull request per core with the new links and hashes. Start a game on that system in the preview, then merge the pull request by hand.

To pin a nightly release, run the workflow with its tag:

```bash
gh workflow run emulator-core-updates.yml -R rom-weaver/rom-weaver \
  -f core=dolphin -f tag=<release-tag>
```

## Build and run the native CLI

```bash
cargo build -p rom-weaver-cli
cargo run -p rom-weaver-cli --bin rom-weaver -- --help
```

The `rom-weaver-cli` package contains the reusable `rom_weaver_app` command library plus the native CLI, WASM entrypoint, and type generator.

## Test and lint

Run the complete local quality gate before submitting a change:

```bash
mise run ci
```

That task covers:

- Rust formatting, Clippy, generated types, and threaded-WASM guards
- architecture and verification-selection checks, license inventory, dependency policy, and unused dependencies
- Markdown, workflow, shell, and Dockerfile linting
- Rust tests and the production WASM build
- frontend linting, unit tests, browser/WASM tests, full-browser tests, and webapp E2E
- the production frontend build

The frontend `lint` command is the source of truth for formatting, Oxlint and Biome (including complexity limits), TypeScript, browser compatibility, unused exports, copy/paste duplication, i18n catalog integrity, and the legacy-string audit. The pre-commit hook selects these and the Rust checks from the staged paths; CI runs its lint jobs over the whole tree.

Useful narrower checks:

```bash
mise run fmt
mise run clippy
mise run test-rust
mise run typegen-check
mise run actionlint    # GitHub Actions workflows and composite actions
mise run shellcheck    # tracked shell scripts
npm test               # test the Node.js tooling
mise run hadolint      # Dockerfiles

npm --prefix packages/rom-weaver-webapp run lint    # complete frontend lint fan-out
npm --prefix packages/rom-weaver-webapp run test:unit
npm --prefix packages/rom-weaver-webapp run test:browser
```

Use the repository's browser-test runner instead of invoking browser Vitest directly; it isolates files and avoids browser-mode hangs in linked worktrees.

The runner runs the file with the shortest recorded duration alone first, then starts the slowest files first. It orders by the durations recorded in `packages/rom-weaver-webapp/scripts/browser-test-durations.json` and estimates unrecorded files from size. Update that file when a test's runtime changes a lot. A stale or missing entry changes the order and which CI leg runs a file, never whether it runs.

Files that cannot reach browser storage or workers are listed in `packages/rom-weaver-webapp/scripts/browser-test-storage-free-files.json`. A Chromium run gives them one shared Vitest process instead of one each. That saves a Vitest and Chrome start per file. A script test follows each listed file's imports. It fails when one reaches storage or a worker. If the shared process fails or stalls, the runner runs its files alone. Only those results count.

`tests/browser/verify-boot.browser.test.js` boots the patched NES sample in a hidden EmulatorJS player. It needs the pinned EmulatorJS files in `packages/rom-weaver-webapp/vendor/emulatorjs/data`. The `test:browser` scripts fetch them with `node scripts/ensure-emulatorjs.mjs`. Run that command yourself before you run the file alone:

```bash
cd packages/rom-weaver-webapp
node scripts/ensure-emulatorjs.mjs
node scripts/run-browser-tests.mjs tests/browser/verify-boot.browser.test.js
```

`tests/browser/emulator-dolphin.browser.test.js` boots a GameCube homebrew DOL (`gxtest`, GPL-2.0-or-later, from a pinned commit of [gamecube-webgpu](https://github.com/alishobeiri/gamecube-webgpu)). The DOL is not committed. The `test:browser` scripts download it into the ignored `packages/rom-weaver-webapp/vendor/test-roms/` and check its pinned SHA-256; CI does the same in the `webapp-browser` job. A missing DOL fails the test, so fetch it before you run the file alone:

```bash
cd packages/rom-weaver-webapp
node scripts/ensure-gamecube-test-dol.mjs
node scripts/run-browser-tests.mjs tests/browser/emulator-dolphin.browser.test.js
```

`tests/browser/emulator-additional-systems.browser.test.js` boots homebrew ROMs for Atari 2600, PC Engine, and Virtual Boy. It also boots Neo Geo Pocket, WonderSwan, and Sega 32X ROMs. Their pinned URLs and hashes are in `scripts/ci/emulator-fixtures.json`. The ROMs are not committed; the `test:browser` scripts fetch and hash-check them into `packages/rom-weaver-webapp/vendor/test-roms/`. Fetch them before running that file alone:

```bash
cd packages/rom-weaver-webapp
node scripts/ensure-emulator-test-roms.mjs
node scripts/run-browser-tests.mjs tests/browser/emulator-additional-systems.browser.test.js
```

The fast end-to-end gate is also available separately:

```bash
mise run test-e2e-fast
```

The [Mobile Safari guide](mobile-safari-verification.md) owns the WebKit, nightly matrix, iOS Simulator, and real-device verification procedures.

## Generated files

When Rust command types or metadata change, regenerate the TypeScript surface:

```bash
mise run typegen
mise run typegen-check
```

The build generates third-party attribution files from the resolved Cargo dependency graph. Public-domain and no-attribution-only licenses are omitted. To check that generation still works:

```bash
mise run licenses-check
```

When Clap commands or argument help changes, regenerate the man pages from those definitions (they are generated artifacts, not checked in):

```bash
mise run manpages
man ./docs/man/rom-weaver.1
```

The webapp's sample NES ROMs, IPS patches, and ZIP weaves are reproducible from source. Generate the four public sample files in `packages/rom-weaver-webapp/dist/` with:

```bash
npm --prefix packages/rom-weaver-webapp run samples:generate
```

Do not edit files under `packages/rom-weaver-webapp/src/wasm/generated/` or `docs/man/` manually.

## Translations

| What | Where | Languages |
| --- | --- | --- |
| UI text | English in `packages/rom-weaver-webapp/src/presentation/localization/messages.ts`, translations in the `.po` files under `locales/` beside it | `es` and `de` are complete. A missing `pt-br`, `id`, or `fr` message shows English. |
| Guides | `docs/<language>/how-to/` | `de`, `es`, `fr`, `id`, and `pt-br` cover the guides whose `DOC_SOURCES` entries in `packages/rom-weaver-webapp/src/webapp/docs-routing.mjs` have a `locale` |

Some English guides and UI strings have translations. When you change one, update them in the same pull request. If you cannot, list each stale file or message ID in the pull request description. No check finds stale text: the tests only confirm that a translation exists and is linked.

For UI text, edit `messages.ts`, then update every `.po` file:

```bash
npm --prefix packages/rom-weaver-webapp run i18n:extract
npm --prefix packages/rom-weaver-webapp run lint:i18n
```

Extraction rewrites `en.po`. In the other files it adds new messages without text. A reworded message keeps its old translation. `lint:i18n` fails on a missing `es` or `de` translation. In guides and help text, name controls as that language's interface shows them. A guide in a language the app does not have uses the English labels.

To add a UI language:

1. Add its code to `locales` in `packages/rom-weaver-webapp/lingui.config.ts`. Add an entry to `fallbackLocales` if it starts partial.
2. Add its loader to `CATALOG_LOADERS` and its own name to `LOCALE_LABELS` in `catalog.ts`, beside `messages.ts`.
3. Run `i18n:extract`, then translate the new `.po` file.
4. Add the compiled `.ts` path beside the other locales in `scripts/ci/classify-changes.mjs`, and the code to `ROM_WEAVER_DEFAULT_LANGUAGE` in [Environment variables](../hosting/env-vars.md#webapp-container-defaults).

To add a translated guide, put it at the English guide's path under `docs/<language>/`. Add a `DOC_SOURCES` entry with `locale` and `englishSlug`. Link it from `docs/README.md`, and extend the translated-guide cases in `packages/rom-weaver-webapp/tests/unit/docs-routing.test.ts`.

## Dependencies

`.config/deny.toml` owns the dependency policy - advisories, licenses, and sources. Check it with:

```bash
mise run deny             # advisories + licenses + sources
mise run deny-policy      # licenses + sources only (the gating half)
mise run deny-advisories  # advisories only
mise run machete          # unused Rust dependencies
```

The two halves are split because CI treats them differently: licenses and sources gate the build, while advisories run as deliberately non-gating scans in [`repo-lint`](ci.md#jobs), alongside `npm audit`. Findings show up as job annotations and a run summary, and are still expected to get fixed.

New crates must resolve to an already-allowed license. When one does not, prefer a per-crate entry in `exceptions` over widening the global `allow` list, and write down why - a scoped entry keeps the next crate carrying that license from landing unnoticed.

### bzip2 backend

`bzip2` exposes two backends and picks one with `#[cfg(feature = "bzip2-sys")]`: the C `bzip2-sys` library, or the pure-Rust `libbz2-rs-sys`. The workspace pins `bzip2` to `default-features = false, features = ["bzip2-sys"]`, which keeps every build on the C backend.

The `bzip2-sys` feature selects the C backend. Cargo combines features across the dependency graph, and `qbsdiff` enables bzip2's default features. Removing the workspace's `bzip2-sys` feature therefore selects the Rust backend and can change BDF patch output.

As a result, `libbz2-rs-sys` compiles but is never linked. Keep the scoped `.config/deny.toml` exception for its `bzip2-1.0.6` license. If `qbsdiff` later exposes a feature that disables its default bzip2 backend, remove the extra backend and the exception together.

## Linked worktrees

After creating a linked worktree, run its setup helper before building or testing:

```bash
node scripts/setup-worktree.mjs
```

The helper installs package dependencies and copies available WASM artifacts. If the module is not known to match this worktree, it prints `mise run build-wasm-fast`. When the worktree has no current identify data, it copies the main checkout's if that matches the worktree's pinned sources; otherwise it prints `mise run identify-data`. It also generates the other ignored webapp inputs the pre-commit type and knip checks need (the compiled Lingui catalogs and the channel icons under `dist/generated-assets`). On a branch checkout, it primes the pre-commit Cargo directories: `target` for clippy, `target/hook-typegen`, and `target/hook-wasm`. A detached checkout, such as a pull-request review, skips priming. Pass `--prime` or `--no-prime` to override; unprimed builds happen on the first Rust commit. A failed input generation, such as icons that need a Chromium the installed Playwright version has not downloaded, prints the command to rerun and does not stop setup. Before installing, the helper also runs `scripts/prune-targets.mjs`, which frees disk by deleting Cargo target directories and `incremental/` and `deps/` files that nothing has read or written for a week (`--no-prune` skips it). The prune runs only when the machine is idle, meaning no build process and low load, and at most once a day. Cargo rebuilds what it removed and sccache replays the compile work. Preview what a prune would delete with `mise run prune-targets`, and pass `-- --yes` to delete. Each worktree must use its own Cargo target directories; sharing them between checkouts can reuse stale staged C sources.

After verifying that a worktree has no real changes, remove it from the main checkout with:

```bash
node scripts/remove-worktree.mjs .worktrees/<name>
```

## Project map

- `crates/` contains the Rust format libraries, shared app orchestration, and native CLI.
- `packages/rom-weaver-webapp/` contains the React app, browser workers, OPFS adapters, PWA shell, and WASM package surface.
- `scripts/` contains build, test, release, and license automation.
- `docs/` contains the tutorials, how-to guides, reference, and explanation, plus hosting and development guides.

Read [ARCHITECTURE.md](ARCHITECTURE.md) for the full crate graph, ownership boundaries, worker model, generated-type path, and browser runtime flow.
