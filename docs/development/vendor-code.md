# Vendored third-party code

`rom-weaver` carries a few dependencies in-tree rather than taking them from crates.io. Each one is a deliberate exception with a cost, and each should be retired when upstream makes it unnecessary. This page records what is vendored, why, and the exact steps to go back to upstream.

<!-- START doctoc -->
## Table of contents

- [The publishing constraint](#the-publishing-constraint)
- [What is vendored](#what-is-vendored)
- [Patch queues and updates](#patch-queues-and-updates)
- [`libarchive`, inlined into `rom-weaver-containers`](#libarchive-inlined-into-rom-weaver-containers)
  - [Refreshing the snapshot](#refreshing-the-snapshot)
  - [Rust bindings](#rust-bindings)
  - [Going back to upstream](#going-back-to-upstream)
- [LZMA SDK, inlined into `rom-weaver-containers`](#lzma-sdk-inlined-into-rom-weaver-containers)
  - [One 7z LZMA backend policy](#one-7z-lzma-backend-policy)
  - [The SDK encoder is native-only](#the-sdk-encoder-is-native-only)
  - [Which platforms get the assembly decode loop](#which-platforms-get-the-assembly-decode-loop)
- [`chd-rs`, inlined into `rom-weaver-containers`](#chd-rs-inlined-into-rom-weaver-containers)
- [`nod`, inlined into `rom-weaver-containers`](#nod-inlined-into-rom-weaver-containers)
- [`xdvdfs`, inlined into `rom-weaver-containers`](#xdvdfs-inlined-into-rom-weaver-containers)
  - [Why it is not a crates.io dependency](#why-it-is-not-a-cratesio-dependency)
  - [Going back to upstream when a release lands](#going-back-to-upstream-when-a-release-lands)
  - [Local changes against 0.8.3](#local-changes-against-083)
- [Validate after any vendor change](#validate-after-any-vendor-change)

<!-- END doctoc -->

## The publishing constraint

`cargo publish` rewrites every path dependency into a registry dependency and then requires that crate to exist on crates.io. `rom-weaver-cli` is published so that `cargo install rom-weaver-cli` works. Every internal path dependency in its graph must therefore also be published. There is no way to publish a crate while keeping one of its path dependencies private.

To see the current list:

```bash
cargo tree -p rom-weaver-cli -e normal | grep -o 'rom-weaver-[a-z-]*' | sort -u
```

That has one consequence worth stating plainly: vendoring someone else's crate as a workspace member means publishing a renamed fork of their work under the `rom-weaver-*` namespace, permanently. Where that is not acceptable, the source is inlined as a module inside a crate that will already be part of the release. See [`src/xdvdfs`](#xdvdfs-inlined-into-rom-weaver-containers) below.

## What is vendored

| Code                                                        | Form              | Packaged as                     | Reason                                                                        |
| ----------------------------------------------------------- | ----------------- | ------------------------------- | ----------------------------------------------------------------------------- |
| `crates/rom-weaver-containers/libarchive/vendor/libarchive` | Inlined C sources | part of `rom-weaver-containers` | Pristine upstream sources; the build applies the tracked patch queue          |
| `crates/rom-weaver-containers/lzma-sdk/vendor/C`            | Inlined C sources | part of `rom-weaver-containers` | 7-Zip's LZMA1/LZMA2 coders, used by the 7z reader and native writer           |
| `crates/rom-weaver-containers/src/chd_rs`                   | Inlined module    | part of `rom-weaver-containers` | CHD reader and writer, carrying encoder patches not yet upstream              |
| `crates/rom-weaver-containers/src/nod`                      | Inlined module    | part of `rom-weaver-containers` | GameCube/Wii disc support without publishing a renamed `rom-weaver-nod` crate |
| `crates/rom-weaver-containers/src/xdvdfs`                   | Inlined module    | part of `rom-weaver-containers` | Upstream's published `write` feature forces `wax`                             |

Everything else that was once vendored has gone back upstream: `qbsdiff` now comes from crates.io, and the `akv` wrapper was removed outright. That is the preferred outcome whenever upstream can serve the need. Inlining is the fallback for when it cannot, and a published fork is the last resort.

No vendored dependency has its own `rom-weaver-*` package.

The webapp also compiles the LZMA/LZMA2 decoder into the worker that unpacks EmulatorJS cores (`packages/rom-weaver-webapp/scripts/emulator-7z/`). Its output, `src/wasm/generated/emulator-7z-worker.ts`, is committed. After changing those scripts or refreshing the SDK's decoder files, rebuild it. A unit test fails when it is stale:

```bash
cd packages/rom-weaver-webapp
mise exec -- node scripts/emulator-7z/build.mjs
```

## Patch queues and updates

The five modified dependencies have ordered patch queues under `crates/rom-weaver-containers/vendor-patches/<name>/`. Each `manifest.json` pins an upstream archive, revision, SHA-256, extraction rules, and destination. Its ordered `patches` entries explain each change, its upstream status, and relevant checks. The `nod` and `xdvdfs` queue READMEs record coverage limits.

Generic fixes use the `source` stage. Project adaptations use `integration`; build-only changes use `build`, `wasm`, or `arm64`. Keep import rewriting, disabled features, and formatting in integration patches so generic fixes remain readable against upstream. Give each integration concern its own patch, so reviewers can tell mechanical rewrites and formatting from hand edits. Project-owned C bridges and shims stay separate, with copy/append adapters recorded in the manifest where applicable.

Generate plain `git diff` patches beginning with `diff --git`; email headers are rejected. Patch files preserve upstream line endings; Git must not normalize their bytes.

The shared maintainer command uses Node.js, Git, and `tar`; SDK extraction also needs `7zz`, `7z`, `7za`, or `bsdtar`. Start by listing the patches:

```bash
npm run vendor:list
```

Check every queue against its pinned upstream source:

```bash
npm run vendor:check
```

Archives are cached under `$XDG_CACHE_HOME/rom-weaver/vendor-sources`, falling back to `~/.cache/rom-weaver/vendor-sources`. Every use verifies the archive checksum. After the first download, `npm run vendor:check -- --offline` checks without network access. Add a dependency name such as `nod` to select one queue.

To update a dependency, change its manifest's upstream revision, archive URL, root directory, and verified SHA-256. Run its check command and resolve each reported patch conflict. Add `--keep-work` to retain the extracted, pristine, and partially patched trees; the command prints their location. Remove a patch only after verifying upstream includes its required behavior. A successfully replayed queue may still differ from the committed source until refresh runs:

```bash
npm run vendor:refresh -- nod
```

Refresh verifies and replays the complete selected queues before replacing source trees. It saves replaced trees under `$XDG_STATE_HOME/agents/backups/rom-weaver/dependency-refresh`, falling back to `~/.local/state/agents/backups/rom-weaver/dependency-refresh`, and prints the backup path. Backups are retained. Check and refresh reject source checksum mismatches, incompatible patch context, unsafe paths, and symbolic links.

C and assembly snapshots stay pristine: Cargo applies their patches to copies under `OUT_DIR`. Rust modules are committed after source and integration patches are applied. Explicit `preserve` entries retain version notes and the xdvdfs license omitted from its published archive; they are not regenerated. `check` detects unexplained additions, removals, and changed source bytes, and also dry-runs the C queues for native, WASM, and ARM64 stages.

Normal Cargo builds apply C patches through the Rust build helper. They do not run this maintainer command or require Node.js, Git, an external patch program, or source downloads. The manifests and patches are packaged with `rom-weaver-containers`.

After changing a queue, run `npm run vendor:check`, its listed regression checks, and the validation commands at the end of this page. Patch replay proves reproducibility, not behavior: output parity and malformed-input tests remain necessary.

## `libarchive`, inlined into `rom-weaver-containers`

The pristine libarchive sources live at `crates/rom-weaver-containers/libarchive/vendor/libarchive/`. The manifest in `vendor-patches/libarchive/` pins the exact upstream commit and records the patches previously developed in [brandonocasey/libarchive](https://github.com/brandonocasey/libarchive). Updating no longer requires that fork checkout.

### Refreshing the snapshot

Use the [shared patch workflow](#patch-queues-and-updates) with the `libarchive` dependency name. `LIBARCHIVE_VERSION` points to its manifest. Source pruning is recorded in the manifest: tests, documentation, examples, and unused release/build helpers stay out of the published crate.

`libarchive/build.rs` copies the pristine snapshot into `OUT_DIR`, applies common patches and project adapters, then applies WASM patches when appropriate. Feature-dependent CMake source selection remains in the build integration. The patch removing unconditional test-subdirectory calls keeps the pruned source configurable with tests disabled.

The queue includes threaded bzip2, ZIP Zstd tuning, WASI zlib allocators, LZMA2 threading/progress, SDK backend integration, LZMA dictionary caps, and gzip integrity checks. Separate gzip patches verify member CRC32/size and drain filters at archive EOF, so nested filters cannot bypass trailer validation.

`libarchive/patches/7zip_solid_block.c` holds project-owned accessors for extraction scheduling: an entry's solid block and the decoder memory that block declares. Its append adapter is recorded in the manifest. The accessors live in the 7zip reader's translation unit because the struct they read is private; their declarations remain in `src/libarchive/read.rs`.

The dictionary-cap patch sizes each LZMA1/LZMA2 dictionary from the folder's output instead of its declared size, on both the SDK and liblzma paths. A match never reaches past the bytes already produced, so output is unchanged, and a folder that declares a dictionary larger than a 1 GiB WebAssembly memory still decodes when its data fits.

### Rust bindings

The Rust declarations for libarchive's API are checked in under `crates/rom-weaver-containers/libarchive/bindings/`, so ordinary builds need neither bindgen nor libclang. `native.rs` serves every native target. `wasm32.rs` and `wasm32-write-extra.rs` serve wasm, where the allowlist names only the functions the trimmed WASI build compiles, with and without the `libarchive-write-extra` feature. Types that differ between platforms (`mode_t`, `dev_t`, `time_t`, `wchar_t`, `FILE`, `stat`) come from `libc` through a prelude in `libarchive/build.rs`, which is why one file fits every target. libarchive 3.x declares `mode_t` as `unsigned short` on Windows, and the prelude maps it that way.

Regenerate all three files after updating the vendored snapshot or changing `libarchive/wrapper.h` or the bindgen settings. Run the commands on Linux: `native.rs` comes from glibc's headers, and Windows headers declare some types and functions differently. Each command needs libclang; the wasm ones also need the WASI SDK:

```sh
ROM_WEAVER_WRITE_BINDINGS=1 cargo build -p rom-weaver-containers --features regenerate-bindings
ROM_WEAVER_WRITE_BINDINGS=1 mise exec -- cargo check -p rom-weaver-containers --target wasm32-wasip1-threads --lib --features regenerate-bindings
ROM_WEAVER_WRITE_BINDINGS=1 mise exec -- cargo check -p rom-weaver-containers --target wasm32-wasip1-threads --lib --features regenerate-bindings,libarchive-write-extra
```

Without `ROM_WEAVER_WRITE_BINDINGS=1`, the `regenerate-bindings` feature builds against freshly generated bindings and prints a Cargo warning when they differ from the checked-in file, but leaves the file alone. `--all-features` turns the feature on, so CI's clippy job and the pre-commit hook check the bindgen path this way without rewriting the source tree.

### Going back to upstream

Drop each generic patch once its behavior is included in the pinned upstream release. The clean C snapshot can remain vendored for reproducible native and WASM builds. The project-specific bridges and source selection may remain even after upstream accepts every generic fix.

## LZMA SDK, inlined into `rom-weaver-containers`

7-Zip's own LZMA SDK (public domain) supplies the LZMA1/LZMA2 coders the 7z reader and writer use. The C sources live at `crates/rom-weaver-containers/lzma-sdk/vendor/C/`, upstream's `lzma-sdk.txt` sits beside them, and `libarchive/build.rs` compiles them with `cc` into a `lzma_sdk` static library that links after `libarchive.a`.

The SDK supplies the same codec implementation as `7zz`, with local decoder patches described below. This lets rom-weaver compare output and performance against `7zz`; it does not guarantee equal speed on every input.

The exact drop, source URL, archive SHA-256, included C/assembly files, and license mapping are pinned in `vendor-patches/lzma-sdk/manifest.json`. `lzma-sdk/LZMA_SDK_VERSION` records the version and points to that manifest. Use `npm run vendor:refresh -- lzma-sdk` after updating the pin and resolving its patches.

The copy is verbatim. The manifest selects LZMA1/LZMA2 coders, match finders, threading helpers, and assembly decoders. The portable and ARM64 optimizations are unified patches applied only under `OUT_DIR`. The project-owned SDK bridge and alignment-safe endian-access header remain under `lzma-sdk/glue/`.

Build wiring lives in `libarchive/build.rs`:

- `build_lzma_sdk` compiles the sources at `-O3` regardless of the Cargo profile. They are third-party coders nobody steps through, and a debug-profile build of them makes the test suite unusably slow.
- The threaded units (`LzFindMt`, `MtCoder`, `MtDec`, `Threads`) are dropped and `Z7_ST` is defined on **every** wasm target, which also drops the glue's encoder bridge and leaves `rom-weaver-app.wasm` encoding 7z with liblzma. See [The SDK encoder is native-only](#the-sdk-encoder-is-native-only) for why. The _decoder_ is unaffected and stays on the SDK everywhere - `LzmaDec` and `Lzma2Dec` have no threads.
- `Z7_AFFINITY_DISABLE` is set on every wasm target: wasi-libc has no `sched_setaffinity` and no `<cpuid.h>`/`<sys/auxv.h>`.
- Every portable-C decoder stages `LzmaDec.c` and ports the assembly loop's short-distance match copies: distance 1 uses `memset`, while distances 2 through 8 cache and copy one full period of the repeated pattern. Clang lowers the fill to WebAssembly `memory.fill` and the short patterns to fixed loads and stores. Other matches and the serial range decoder stay on the upstream C loop.
- The SDK's hand-written decode loop (`vendor/Asm/`, selected with `Z7_LZMA_DEC_OPT`) replaces `LzmaDec.c`'s C loop wherever it can be assembled. Its staged ARM64 source caches the same distance-2 through distance-8 periods as the portable loop. It decodes the same bitstream and is what `7zz` itself runs. Before these short-period copies, the upstream loop accounts for ~26% of a 1 GiB LZMA1 extract's time. The matrix below lists which platforms get it.

The portable fill was measured separately because it is deliberately narrower than the assembly port. On an arm64 native build forced onto the C decoder, a 256 MiB repeated-byte LZMA2 stream fell from a 497 ms median to 123 ms (4.0× faster). A 128 MiB literal-heavy stream stayed effectively flat (66.4 ms to 64.6 ms). In the browser-WASM runner, the same change improved the repeated-byte case from 1.055 s to 0.853 s (1.24× faster) and left the literal-heavy case within 2%. The distance-2 path reduced a 512 MiB alternating-byte stream from 873 ms to 310 ms on the same portable native decoder (2.8× faster). It also reduced a 256 MiB browser-WASM extraction from 2.302 s to 2.105 s (1.09× faster). Extending the same cached-pattern copy to periods 3 through 8 cut native decoder CPU by 2.3× to 3.2× on 512 MiB pure-pattern streams. End-to-end 128 MiB browser extractions were 1.02× to 1.07× faster. The period 1, period 2, periodic 4 KiB, and random-data controls stayed within run-to-run variation. These are targeted microbenchmarks, not a claim that every archive gets faster.

The assembly version was measured end-to-end on native ARM64 over ten runs per case. Against the unmodified SDK assembly loop, 512 MiB period-2 through period-8 archives were 1.67× to 2.49× faster by median wall time. Period 1 was unchanged, and literal-heavy random data was within 2%. The x86 assembly loop stays unpatched. Its port of these copies is staged separately so it can be reviewed and measured on x86 hardware on its own.

### One 7z LZMA backend policy

`libarchive` always owns the 7z container framing, folder graph, and backend routing. It is not a third LZMA implementation. The two codec providers have one policy:

| Operation                                                | Targets     | Codec provider                                          | Reason                                                                                              |
| -------------------------------------------------------- | ----------- | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Read LZMA1/LZMA2 without a liblzma-executed filter chain | all         | 7-Zip SDK decoder                                       | One decoder API everywhere; its implementation is assembly where supported and portable C otherwise |
| Read LZMA filter chains                                  | all         | liblzma                                                 | liblzma already owns delta and architecture-filter execution                                        |
| Write LZMA1                                              | all         | liblzma                                                 | The SDK integration adds no LZMA1 encoder                                                           |
| Write LZMA2                                              | native      | 7-Zip SDK encoder by default; liblzma fallback/override | Uses the SDK encoder with a fallback if its bridge thread cannot start                              |
| Write LZMA2                                              | WebAssembly | liblzma                                                 | The SDK encoder bridge is disabled for WASM targets                                                 |

The SDK decoder's assembly and C loops are implementations of the same `rw_lzma_dec_*` interface, not separate backends. Build flags name the two actual capabilities independently: `ROM_WEAVER_7Z_SDK_DECODER` and `ROM_WEAVER_7Z_SDK_LZMA2_ENCODER`.

### The SDK encoder is native-only

The SDK's LZMA2 encoder consumes stream callbacks in one blocking call. `glue/rom_weaver_lzma_sdk.c` runs that call on a bridge thread to work with libarchive's incremental writes. The encoder can then create match-finder and block threads.

The browser uses liblzma for encoding. Its single-thread command configuration reserves no WASI pool workers, so an encoder that requires a bridge thread cannot run in that configuration. The browser also supports nested dedicated workers; the disabled SDK encoder has not been validated against that path. The restriction here belongs to this encoder integration, not to nested workers in general.

`lzma_sdk_lzma2_encoder_available()` in `libarchive/build.rs` is the single switch: false for wasm, which drops `Z7_ST`-guarded code from the SDK build and leaves `ROM_WEAVER_7Z_SDK_LZMA2_ENCODER` undefined so the writer never reaches for it. The planner in `handlers/sevenz.rs` mirrors the split with `cfg(target_family = "wasm")` so its worker-memory and parallelism model describes the backend that actually runs.

Native builds keep a second safety net: if the bridge thread cannot start for any reason, `compression_init_encoder_lzma2_sdk` returns `ARCHIVE_FAILED` without setting an archive error and the writer falls through to liblzma.

### Which platforms get the assembly decode loop

| Target                     | Decode loop                                            | Why                                                                                                                                                     |
| -------------------------- | ------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `aarch64-*` except Windows | assembly, always                                       | The staged `Asm/arm64/LzmaDecOpt.S` is GNU-as syntax; clang assembles it with no extra tool                                                             |
| `aarch64-pc-windows-*`     | portable C with short-period copies                    | The MSVC build path does not assemble the SDK's GNU-as `.S` file                                                                                        |
| `x86_64-*-linux-*`, BSDs   | assembly when a MASM-compatible assembler is on `PATH` | `Asm/x86/LzmaDecOpt.asm` is MASM syntax and no C compiler reads it. `-elf64 -DABI_LINUX`                                                                |
| `x86_64-pc-windows-*`      | assembly when `ml64` (or jwasm/asmc/uasm) is on `PATH` | MSVC's own `ml64` is already there under `VsDevCmd`. `-win64`                                                                                           |
| `x86_64-apple-darwin`      | portable C with short-period copies                    | Nothing in reach emits Mach-O: jwasm has no Mach-O writer, asmc only bootstraps on an x86 host, and uasm's tree does not compile on a current Unix host |
| `i686-*`, other arches     | portable C with short-period copies                    | The SDK ships no loop this build uses for them                                                                                                          |
| `wasm32-*`                 | portable C with short-period copies                    | No assembler; clang lowers the fill to `memory.fill` and the cached periods to fixed loads/stores                                                       |

`build.rs` probes `jwasm`, `asmc`, `asmc64`, `uasm`, then `ml64`, or takes an explicit path from `ROM_WEAVER_LZMA_ASM` (`ROM_WEAVER_UASM` is accepted as an alias). **A missing assembler is never a build failure** - it prints a `cargo:warning` naming what it looked for and compiles the C loop instead. A build that found one says so in a warning too, so which loop a binary carries is always visible in its build log.

`scripts/install-jwasm.sh` builds and installs the assembler (pinned to JWasm `v2.20`; plain C, builds anywhere in seconds). It runs in the `Dockerfile` builder stage on `amd64`, in `.github/actions/build-cli-platform` for the native x86-64 Linux leg, and in `ci.yml`'s Rust job so the test suite actually covers the x86-64 loop. JWasm rather than the alternatives because asmc is itself written in assembly (so it only bootstraps on an x86 host, and its repo ships prebuilt binaries instead) and uasm's tree no longer compiles on a current Unix host; all three emit a byte-identical object from this source.

**Known gap:** the `linux-x64-musl` npm package builds through `cross`, which compiles inside cross-rs' own container where that script never runs, so that one binary keeps the C loop. Closing it means a repo-root `Cross.toml` with a `pre-build` that inlines the install (the project directory is not mounted during `pre-build`, so it cannot call the script), which would apply to every `cross` leg of the release fan-out. `linux-x64-gnu`, the Docker image, and anything built from source with the assembler present are unaffected.

The libarchive CMake build always gets `-DROM_WEAVER_7Z_SDK_DECODER=1`; native builds also get `-DROM_WEAVER_7Z_SDK_LZMA2_ENCODER=1`. Both get only the opaque glue include directory, never the SDK headers, so the two capability boundaries remain independent.

## `chd-rs`, inlined into `rom-weaver-containers`

CHD reading and writing come from [SnowflakePowered/chd-rs](https://github.com/SnowflakePowered/chd-rs) (BSD-3-Clause). The source lives at `crates/rom-weaver-containers/src/chd_rs/` with upstream's license beside it, and is exposed internally as `rom_weaver_containers::chd_rs`. The CHD handler creates every CHD through its `ChdWriter`; workers compress hunks with `HunkCompressor::compress_owned` and the writer stores them in order.

`src/chd_rs/CHD_RS_VERSION` points to `vendor-patches/chd-rs/manifest.json`, which pins the v0.4.0 archive. Five source patches are meant for upstream:

- `HunkCompressor::compress_owned`, so a compressed hunk owns its input and can move to the writer thread.
- Per-codec compression levels through `ChdWriteOptions::compression_levels`, with chdman's levels as the defaults. rom-weaver's `--level` maps onto them, clamped to each codec's range.
- Skipping the CD FLAC trial on hunks whose every frame starts with the data-sector sync header. Unlike chdman, a data hunk that FLAC would compress best is stored with another codec.
- `std::sync::RwLock` instead of `parking_lot` for the shared hunk index. On stable Rust, parking_lot cannot park on wasm32, so a contended lock panicked on browser wasi-threads.
- Sizing the hunk map and the index of stored hunks from the hunk count up front, so neither grows while other threads compress. On browser wasi-threads, heap growth during a threaded section can trap sibling threads.

The integration patches after them inline the crate, resolve its feature gates to the pinned set (encode with the `zstd` C library, no zrip), take `zstd_safe` from the workspace `zstd` crate, and apply workspace formatting, lints, and test adjustments. The `liblzma-encoder` patch compresses LZMA hunks with `liblzma-sys`, matching libarchive so WASM ships one LZMA encoder. It uses raw LZMA1 with chdman's `lc`/`lp`/`pb`, a hunk-bounded dictionary, and `LzmaEncProps_Normalize` per-level settings; decoding stays on `lzma-rust2`. Smaller follow-up patches handle ECC visibility, shared metadata, storage-full errors, errors instead of panics on corrupt input, and parent offsets past 4 GiB on 32-bit targets. The workspace `flate2` keeps the C zlib backend, so Deflate hunks use the same zlib as chdman.

Use `npm run vendor:check -- chd-rs` to reconstruct the module and compare every source byte.

When a chd-rs release contains the source patches, replace the copy with the registry crate:

1. Add the released `chd` version to `[workspace.dependencies]` with the `encode` and `fast_zstd` features, keeping `flate2` on the C zlib backend.
2. Replace `pub mod chd_rs;` with a re-export of the dependency, then remove `crates/rom-weaver-containers/src/chd_rs/` and the dependencies only it used.
3. Run `cargo test --workspace`, the CHD `cli_smoke` tests, and `cargo publish --workspace --locked --dry-run --no-verify --allow-dirty` before deleting this section.

## `nod`, inlined into `rom-weaver-containers`

GameCube and Wii disc support comes from [encounter/nod](https://github.com/encounter/nod) (MIT OR Apache-2.0). The source lives at `crates/rom-weaver-containers/src/nod/`, with both upstream license files beside it, and is exposed internally as `rom_weaver_containers::nod`.

The inlined copy is adapted from [encounter/nod](https://github.com/encounter/nod) and is intentionally self-contained; no nod checkout is required to build or publish rom-weaver.

`src/nod/NOD_VERSION` points to `vendor-patches/nod/manifest.json`. That manifest pins the upstream source and both license files. Its source patches capture the local behavior, including preloader read-ahead, Wii FST alignment, partition bounds, DOL/FST arithmetic, GCZ geometry (including sub-sector block sizes, which are read as whole sectors), and NFS sparse-sector handling.

Integration patches adapt nod to this workspace, one concern per patch. They cover workspace codec backends, WASI path resolution, Python binding removal, crate/doctest paths, rustfmt, lint allowances, dead-code cleanup, test hooks, and bug fixes. Generic changes stay ahead of formatting and inlining so they remain easy to review.

Use `npm run vendor:check -- nod` to reconstruct the module and compare every source byte. Use the [shared refresh workflow](#patch-queues-and-updates) to update it. A nod fork checkout and manual source synchronization are no longer required.

When a published nod version contains the needed API and feature support, replace the copy with the registry crate:

1. Verify the release contains the required Rust disc reader/writer APIs and compression/threading features.
2. Add the released `nod` version to `[workspace.dependencies]` and make it a dependency of `rom-weaver-containers`.
3. Replace `pub mod nod;` with a re-export of the dependency so the public `rom_weaver_containers::nod` path remains stable.
4. Remove `crates/rom-weaver-containers/src/nod/` and its copied license files, then remove any dependencies used only by the inlined implementation.
5. Run `cargo test --workspace` and `cargo publish --workspace --locked --dry-run --no-verify --allow-dirty` before deleting this section.

The inlined module drops nod's Python bindings and OpenSSL backend because rom-weaver only uses the Rust disc reader/writer API. Keeping the source inside the containers crate avoids creating a `rom-weaver-nod` package for upstream code.

## `xdvdfs`, inlined into `rom-weaver-containers`

Xbox XISO support comes from [antangelo/xdvdfs](https://github.com/antangelo/xdvdfs) (MIT). The source lives at `crates/rom-weaver-containers/src/xdvdfs/`, with upstream's `LICENSE` beside it, and is re-exported as `rom_weaver_containers::xdvdfs`.

`src/xdvdfs/XDVDFS_VERSION` points to `vendor-patches/xdvdfs/manifest.json`, which pins the published archive and its crates.io checksum. Seven patches separate directory-cycle protection, removal of the unused remap module, and five integration steps: crate paths, pinned features, proc-bitfield compatibility, edition and lint fixes, and test adaptations. Together they preserve the existing adaptations described below.

Use `npm run vendor:check -- xdvdfs` to verify reconstruction. The published archive omits its license file, so refresh preserves the existing `LICENSE` alongside the version note.

Two things make a diff against upstream awkward. Upstream 0.8.3 is edition 2021 and this workspace is edition 2024, so neither side parses under the other's edition and each has to be formatted under its own. And unlike nod, formatting is _not_ a source of noise here - neither project has a `rustfmt.toml`, so both already use stable defaults.

### Why it is not a crates.io dependency

The published 0.8.3 release defines `write = ["std", "arrayvec", "wax"]`, so using it pulls in `wax` and with it `nom` 7, `regex`, `pori`, `const_format`, and `itertools`: six crates for a glob-remap module this project never calls.

Upstream `main` **already fixes this**, moving `wax` behind its own `remap` feature:

```toml
write = ["std"]
remap = ["dep:wax"]
```

That is [antangelo/xdvdfs#189](https://github.com/antangelo/xdvdfs/pull/189) (`6b05af7`, merged 2026-07-18). It matters for reading this vendored tree: in 0.8.3 the `remap` module is declared unconditionally, so there is no feature to turn it off, and the inlined copy simply deletes it. The content here is therefore 0.8.3 plus the outcome of that commit, which is why the queue records that upstream change alongside the release pin.

However, no release has been cut since 0.8.3 (2024-11-13). This was still true as of 2026-07-25, with crates.io's `write` feature still listing `wax`. A `git` dependency is not an option because crates.io rejects any crate that has one. Keeping it as a vendored workspace member would have meant publishing `rom-weaver-xdvdfs`, so it is inlined instead.

### Going back to upstream when a release lands

**Check first:** a release only helps if it contains the `remap` split above. Confirm the published manifest has `write` without `wax`:

```bash
cargo info xdvdfs                       # is there anything newer than 0.8.3?
curl -s -H 'User-Agent: rom-weaver' \
  https://crates.io/api/v1/crates/xdvdfs | jq '.versions[0].features'
```

If `write` still lists `wax`, stay inlined.

Once a published version has the required feature split:

1. Compare it with the local changes listed below. Preserve any required behavior that upstream does not include.
2. Add that verified version to the workspace dependencies with `std`, `read`, `write`, and `sync`, and disable default features. Add `xdvdfs.workspace = true` to the containers crate.
3. Replace the local module with a re-export of the dependency. Remove the inlined source only after all callers compile against the replacement.
4. Remove dependencies used only by the inlined module. Check current callers before removing `arrayvec`, `async-trait`, `bincode`, `encoding_rs`, `maybe-async`, `proc-bitfield`, `serde-big-array`, or `rand`, and update the cargo-machete exception if it is no longer needed.

Call sites do not change. `rom_weaver_containers::xdvdfs::...` keeps working in `rom-weaver-cli` and `cli_smoke`, and the internal paths (`blockdev`, `layout`, `read`, `write::fs`, `write::img`) match upstream's layout.

Also revisit the `RUSTSEC-2025-0141` ignore in `.config/deny.toml`. `bincode` 1.3.3 is surfaced by `unmaintained = "workspace"` because it is currently a direct dependency of `rom-weaver-containers`; as a transitive dependency of a registry crate it falls outside that scope and the ignore can likely go.

### Local changes against 0.8.3

The module is **not** a verbatim copy. `#![no_std]` and `#[cfg(feature = "...")]` are crate-level concepts that cannot survive being moved into a module. The deltas are listed at the top of `src/xdvdfs/mod.rs`; in short:

- `#![no_std]` dropped; `extern crate alloc;` moved to the `rom-weaver-containers` crate root so the source's `use alloc::*` imports still resolve.
- Feature gates resolved to the pinned set (`std`, `read`, `write`, `sync` on; `logging`, `checksum`, `ciso_support`, `wax` off). Left alone, those cfgs would have resolved against `rom-weaver-containers`' own features and silently deleted the code they guard. Disabled-feature code is removed, not gated.
- `crate::` paths rewritten to `crate::xdvdfs::`.
- Directory readers reject repeated tree-node offsets and recursive directory extents. These guards stop malformed images from looping during lookup, listing, or XISO rebuilding.
- Edition 2024 fixes upstream never needed on 2021: `rng.gen()` → `rng.random()`, two `ref` bindings dropped for match ergonomics, and `if let` pairs collapsed into let chains in `write/avl.rs`.
- Seven clippy fixes, because the module now falls under the workspace `-D warnings` gate, including `% n > 0` → `!is_multiple_of(n)` and `<'_>` lifetime elision.
- `#[repr(C)]` dropped from a bitfield newtype in `layout.rs`: proc-bitfield 0.5 makes those `#[repr(transparent)]` itself, so the explicit attribute became a hard error. The layout is unchanged.
- **`layout.rs`'s two tests are not carried over.** They need `futures::executor` and `futures` is not a dependency of `rom-weaver-containers`. The other nine upstream tests (`util.rs` 3, `write/avl.rs` 6) are kept and run. This is the only place the inlining costs coverage; adding `futures` as a dev-dependency would let them come back.

One coupling to know about: `handlers/xiso.rs` matches `ProgressInfo` exhaustively with no `_` arm. rustc suppresses the unreachable-pattern lint for foreign enums so upstream can add variants, but not for local ones. A future upstream version that adds a variant will therefore be a compile error rather than a silent no-op, which is the safer failure, but it is new.

## Validate after any vendor change

Every vendored source is a normal committed file, so these run the same from a linked worktree as from the main checkout.

```bash
cargo check -p rom-weaver-patches
cargo check -p rom-weaver-cli
cargo test --workspace
mise run deny                                          # advisories, licenses, sources
mise run machete                                       # unused dependencies
cargo publish --workspace --locked --dry-run --no-verify --allow-dirty
```

The publish dry-run checks every package and its file list without uploading. Workspace tests compile the local dependency graph. `--no-verify` keeps Cargo from replacing same-version workspace dependencies with older copies from the registry while checking each tarball.
