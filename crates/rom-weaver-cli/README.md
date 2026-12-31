<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/rom-weaver/rom-weaver/main/packages/rom-weaver-webapp/design/icon-masters/renders/light/madder.svg">
    <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/rom-weaver/rom-weaver/main/packages/rom-weaver-webapp/design/icon-masters/renders/dark/madder.svg">
    <img src="https://raw.githubusercontent.com/rom-weaver/rom-weaver/main/packages/rom-weaver-webapp/design/icon-masters/renders/dark/madder.svg" alt="" width="64" height="64">
  </picture><br>
  rom-weaver-cli
</h1>

<p align="center">
  ROM patcher and toolkit CLI: apply and create IPS, BPS, UPS, xdelta, and PPF patches. Convert CHD, PBP, RVZ, Z3DS, and ISO/BIN/CUE. Extract ZIP, 7z, and RAR; identify ROMs by checksum; bake in cheats; edit saves. No telemetry.
</p>

<p align="center">
  <a href="https://crates.io/crates/rom-weaver-cli"><img alt="crates.io" src="https://img.shields.io/crates/v/rom-weaver-cli?color=d9690f"></a>
  <a href="https://docs.rs/rom-weaver-cli"><img alt="docs.rs" src="https://img.shields.io/docsrs/rom-weaver-cli?color=365d82"></a>
  <a href="https://github.com/rom-weaver/rom-weaver/blob/main/LICENSE"><img alt="AGPL-3.0-or-later license" src="https://img.shields.io/badge/license-AGPL--3.0--or--later-365d82"></a>
</p>

> **Beta software.** The `rom-weaver` command is the supported interface. Its five library dependencies (`rom-weaver-core`, `-checksum`, `-containers`, `-patches`, and `-save`) expose internal Rust APIs; direct use is unsupported.

<!-- START doctoc -->
## Table of contents

- [What does this crate do?](#what-does-this-crate-do)
- [Install](#install)
  - [Build from source](#build-from-source)
- [Usage](#usage)
- [Related crates](#related-crates)
- [Stability](#stability)
- [Documentation](#documentation)
- [License](#license)

<!-- END doctoc -->

## What does this crate do?

This crate ships the `rom-weaver` binary and the shared `rom_weaver_app` command library. The native CLI and the `wasm32-wasip1-threads` build used by the [webapp](https://rom-weaver.com/) share command orchestration.

- **Apply and create patches.** Supported formats include IPS, BPS, UPS, xdelta/VCDIFF, PPF, RUP, BDF/BSDIFF40, APS, and DCP (Dreamcast). You also get ordered multi-patch chains, strict checksum validation, and cheat-code baking. Three formats (DCP, BSP, and HDiffPatch) can only be applied, not created.
- **Inspect and extract archives, disc images, and compressed ROMs.** ZIP, 7z, RAR, tar, CHD, RVZ, Z3DS, CSO, ZSO, PBP, GCZ, WIA, WBFS, and more, including nested archives.
- **Create output containers.** ZIP, 7z, CHD, PBP, RVZ, WBFS, Z3DS, CSO, and ZSO. CHD and RVZ output is validated against `chdman` and `dolphin-tool`, respectively.
- **Checksum and verify.** CRC-32, CRC-32C, CRC-16, Adler-32, MD5, SHA-1, SHA-256, and BLAKE3, with copier-header detection and header-aware checksum variants. `verify` checks a CHD against its stored checksums.
- **Trim and restore.** Trimming for NDS, GBA, 3DS, and XISO. GameCube/Wii discs are not trimmed; `compress` converts them to RVZ. NDS, GBA, and 3DS support padding restoration. An opt-in footer stores the original size and a fill byte; it does not store removed data.
- **Convert.** `convert` turns a ROM, disc image, archive, or patch into another format.
- **Headers, names, and playlists.** Remove, add, or repair ROM headers. Rename discs and MSU-1 packs. Write `.m3u` or RetroArch playlists.
- **Edit saves.** `save` reads, edits, converts, and creates supported game saves.
- **Share workflows.** `rom-weaver-weave.json` weaves pin patch order, checksums, and output naming so others can replay the exact workflow.
- **Scriptable.** `--json` emits one complete result document and `--jsonl` emits line-delimited events; generated assets use result details in JSON modes.

Everything runs locally. Nothing is uploaded.

## Install

Install a release binary. It has the identify and cheat databases built in and needs no compiler:

```bash
cargo binstall rom-weaver-cli
rom-weaver man --install
```

`rom-weaver man --install` writes the generated manpages. [Install the CLI](https://github.com/rom-weaver/rom-weaver/blob/main/docs/how-to/install-cli.md) covers Homebrew, Scoop, npm, the install scripts, and every other method.

To run the published Linux image instead:

```bash
docker run --rm --user "$(id -u):$(id -g)" --volume "$PWD:/work" \
  ghcr.io/rom-weaver/rom-weaver-cli:latest probe --input /work/game.iso
```

Mount your ROM directory at `/work` and pass paths under it. `--user` matters: bind-mounted files keep their host ownership, so without it the container may be unable to read private files and writes use the image's uid.

### Build from source

Build from source only when no release binary fits your system:

```bash
cargo install rom-weaver-cli --locked
rom-weaver man --install
rom-weaver setup
```

A source build has no built-in data. `rom-weaver setup` downloads this version's identify and cheat databases into the per-user data directory. `identify`, cheat baking, and `playlist` with a `.lpl` output need that data. Other commands work without it.

A source build needs **Rust 1.95+**. It links native C libraries, so it also needs **CMake**, **Clang**, and a native compiler toolchain. The default `bundled-identify-data` feature lets the binary find identify and cheat data packaged beside it. The other Cargo features are `typescript-types`, `wasm-app`, and `fuzzing`. They serve this project's own type generation, WebAssembly builds, and fuzz tests. They are not meant for external use.

## Usage

```bash
# What is this file?
rom-weaver probe --input game.iso

# Apply a patch, verifying checksums at every step
rom-weaver patch apply --input game.sfc --patch hack.bps \
  --output game-hacked.sfc --no-compress

# ...or let the output extension choose a compression format
rom-weaver patch apply --input game.sfc --patch hack.bps --output game-hacked.zip

# Build a patch you can share
rom-weaver patch create --original original.sfc --modified hacked.sfc --output hack.bps

# Checksum, including the header-aware variants
rom-weaver checksum --input game.sfc --algo crc32,sha1

# Shrink a disc image; the .cue brings its tracks along
rom-weaver compress --input game.cue --output game.chd

# Machine-readable output for scripts
rom-weaver probe --input game.chd --json
```

Some commands and flags have alternate names:

- `rom-weaver weave --input ...` is a compatibility spelling of `patch apply`. `weave create`, `weave parse`, and `weave schema` manage weave recipes.
- `inspect` is an alias for `probe`.
- `trim --untrim` and `trim --restore` are aliases for `trim --revert`.

Format names have alternates too, so `--format 7zip` and `--format 7z` are the same. The [CLI guide](https://rom-weaver.com/docs/cli#alternate-names) lists them all.

DCP patches rebuild a GD-ROM filesystem. DCP does not support `--expect-in`, `--expect-out`, `--patch-input-check`, or `--patch-output-check`. These guards fail before output is written. This includes archive-wrapped patches. It also applies when the disc file's checksum matches.

The [CLI reference](https://rom-weaver.com/docs/cli) covers commands, shared flags, JSON output, and file permissions. [Supported formats](https://rom-weaver.com/docs/supported-formats) and [Install the CLI](https://rom-weaver.com/docs/install) cover capabilities and installation.

## Related crates

| Crate | Role |
| --- | --- |
| [`rom-weaver-core`](https://crates.io/crates/rom-weaver-core) | Registry traits, `RomWeaverError`, I/O and threading helpers. |
| [`rom-weaver-checksum`](https://crates.io/crates/rom-weaver-checksum) | Checksum engines and the streaming variant engine. |
| [`rom-weaver-containers`](https://crates.io/crates/rom-weaver-containers) | Archive, disc-image, and ROM-specific compression handlers. |
| [`rom-weaver-patches`](https://crates.io/crates/rom-weaver-patches) | ROM patch format handlers. |
| [`rom-weaver-save`](https://crates.io/crates/rom-weaver-save) | Save containers, game catalog, checked edits, and conversion. |

## Stability

Before v1.0, breaking changes increase the minor version. CLI flags and JSON output can change between minor releases. The `rom_weaver_app` library is an internal API shared by the native and WASM frontends.

## Documentation

- [CLI reference](https://rom-weaver.com/docs/cli)
- [Documentation index](https://rom-weaver.com/docs)
- [Project README](https://github.com/rom-weaver/rom-weaver#readme)

## License

Copyright © Brandon Casey. Licensed under [AGPL-3.0-or-later](https://github.com/rom-weaver/rom-weaver/blob/main/LICENSE). Bundled third-party components retain their own licenses; release builds ship a generated `CLI_NOTICE` attribution and license inventory.
