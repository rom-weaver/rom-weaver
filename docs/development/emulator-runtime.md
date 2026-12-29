# Native emulator runtime

The native ROM smoke test uses a separate RetroArch and libretro core runtime built from pinned sources. The CLI binary does not embed these components.

Release assets carry both the runtime and its corresponding source package.

<!-- START doctoc -->
## Table of contents

- [Supported targets](#supported-targets)
- [Build the release artifacts](#build-the-release-artifacts)
- [Verify and smoke-test the runtime](#verify-and-smoke-test-the-runtime)
- [Runtime manifest contract](#runtime-manifest-contract)
- [Release flow](#release-flow)

<!-- END doctoc -->

## Supported targets

The runtime targets are:

| Target | Host | Core library suffix |
| --- | --- | --- |
| `linux-x64-gnu` | Linux x86-64 with GNU libc 2.35 or later | `.so` |
| `darwin-x64` | macOS Intel | `.dylib` |
| `darwin-arm64` | macOS Apple Silicon | `.dylib` |
| `win32-x64` | Windows x64 | `.dll` |

Each runtime contains:

- a headless RetroArch binary with networking and unused drivers disabled;
- libretro cores for the supported ROM systems;
- packaged core assets, including PPSSPP assets;
- a schema-version 2 manifest with pinned revisions and SHA-256 values;
- the RetroArch, core, and dependency license files.

The source lock is `scripts/emulator-runtime/sources.json`. It pins the upstream archive URL, revision, and SHA-256 for each component.

Each component retains its upstream license. Snes9x, Genesis Plus GX, and PicoDrive restrict commercial redistribution; their source-lock entries record `redistribution: "noncommercial-only"`. The runtime and source archives include their license notices. The full GPLv3 text used by PokeMini is also included in `licenses/RetroArch-COPYING`.

## Build the release artifacts

Use separate empty build and output directories. The build needs `cc`, `c++`, `cmake`, `curl`, `gzip`, `make`, `nasm`, `node`, `python3`, `sha256sum`, and `tar`. It also needs OpenGL and zlib development libraries (`libgl-dev` and `zlib1g-dev` on Ubuntu).

On Linux, build on Ubuntu 22.04, as CI does, or on another host with GNU libc 2.35 or earlier. The build ends with `verify-dependencies.mjs`, which rejects a binary that needs symbols newer than GLIBC 2.35, GLIBCXX 3.4.30, or CXXABI 1.3.13. A newer host such as Ubuntu 24.04 links newer symbols, so build in an Ubuntu 22.04 container there.

On macOS, use Xcode command-line tools and Homebrew's `cmake`, `make`, `gnu-tar`, `coreutils`, and `nasm`. Put the GNU tools' `libexec/gnubin` directories on `PATH`.

On Windows, build in an MSYS2 UCRT64 shell with GCC, CMake, Node, Python, NASM, and GNU make, tar, and coreutils. The result runs as a native Windows executable. Users do not need MSYS2 to install or run it.

The build selects the current host architecture. It does not cross-compile runtime packages directly. To build `darwin-x64` on Apple Silicon, run the build under Rosetta (`arch -x86_64 /bin/sh scripts/emulator-runtime/build.sh ...`), with x86_64 Node, x86_64 GNU make, universal CMake, and compiler wrappers that invoke native arm64 `clang -arch x86_64` first on `PATH`. An arm64 tool starts universal programs such as `uname` as arm64, while running `clang` natively avoids Rosetta compiler overhead. `emulator-runtime.yml` sets up this `PATH` for CI.

```sh
root=$HOME/.cache/rom-weaver-emulator
```

```sh
mkdir -p "$root/build" "$root/output"
```

```sh
build=scripts/emulator-runtime/build.sh
```

```sh
$build --build-dir "$root/build" --output-dir "$root/output"
```

The build creates three release files:

- `rom-weaver-emulator-PLATFORM.tar.gz`;
- `rom-weaver-emulator-PLATFORM.tar.gz.sha256`;
- `rom-weaver-emulator-sources-PLATFORM.tar.gz`.

The source archive contains the exact upstream source archives, source lock, build and smoke scripts, verifier, and license files. These materials let users rebuild the runtime from the pinned sources. Build dates can make rebuilt binary bytes differ.

Every platform's source archive holds the same files, so CI publishes one copy as `rom-weaver-emulator-sources.tar.gz`. `scripts/ci/merge-emulator-sources.sh` fails when any platform's files differ.

## Verify and smoke-test the runtime

Verify the unpacked runtime manifest and file hashes:

```sh
node scripts/emulator-runtime/verify-runtime.mjs PATH_TO_RUNTIME
```

Run the repository's generated NES sample through the unpacked runtime:

```sh
smoke=scripts/emulator-runtime/smoke.sh
```

```sh
$smoke --runtime-dir PATH_TO_RUNTIME --scratch-dir "$root/smoke"
```

The smoke script uses isolated configuration, data, cache, save, and state directories. It requires a nonempty PNG with the PNG signature. It checks the baseline FCEUmm path; it does not prove every packaged core or game.

The build loads all core libraries. The CI integration check requires the installed catalog to match the native source lock. It also requires the catalog to cover every browser core. The four EmulatorJS/native name pairs are `stella2014`/`stella`, `mednafen_pce`/`beetle_pce_fast`, `mednafen_ngp`/`beetle_ngp`, and `mednafen_wswan`/`beetle_wswan`. The native catalog also includes SuperGrafx (`beetle_supergrafx`) and Pokémon Mini (`pokemini`) cores.

CI captures frames from NES, Game Boy, GBA, DS, PSP, and all eight additional cores. The additional core fixtures also check automatic selection against explicit core selection. Downloaded inputs have SHA-256 checks and remain outside distributed archives. Their pinned URLs and hashes are in `scripts/ci/emulator-fixtures.json`; the PSP fixture is pinned in the check script.

The SuperGrafx fixture runs the PC Engine 240p Test Suite with forced SuperGrafx mode. It checks startup and rendering through that core, not SuperGrafx-specific graphics features.

The PPSSPP source recipe waits for asynchronous startup before it returns the first frame. Without this patch, a short frame budget can unload the core while its loader thread still writes to emulated memory.

## Runtime manifest contract

`manifest.json` has `schemaVersion: 2` and one of the supported target names as its `platform`. Its `retroarch` object records `path`, the 40-character source `revision`, and `sha256`. The executable path is `bin/retroarch.exe` on Windows and `bin/retroarch` on Linux and macOS.

Each `cores` entry records `id`, `platform`, `path`, `revision`, `sha256`, `extensions`, `options`, and `firmware`. Extensions drive automatic core selection. Options become an isolated RetroArch core-options file. Firmware paths describe files the user must supply through `--system-dir`.

The `systemFiles` array records the relative `path` and `sha256` of each packaged core asset. The CLI copies these assets into the isolated system directory before it adds user-supplied firmware. The PPSSPP assets use this mechanism.

The CLI also accepts the original schema-version 1 NES manifest. It supplies the `.nes` extension for the legacy FCEUmm entry when it is absent.

The CLI rejects extra manifest fields, unsafe or duplicate paths, symbolic links, missing executable permission, hash mismatches, unsupported platforms, invalid core metadata, and empty or oversized core sets.

## Release flow

CI builds and smoke-tests all four runtimes on their native runners from the pinned source lock. The release fan-out attaches each runtime archive, its SHA-256 sidecar, and the shared source archive. It does this while the GitHub release is still a draft. Draft publication waits for every platform's artifacts and checks to succeed.

The runtime checksum is the deliberate exception to the project's general rule against release checksum sidecars. `rom-weaver emulator install` needs the public sidecar before it downloads and installs the optional runtime.

Users install the runtime that matches their CLI version. The online installer reads the matching versioned release. The offline `--archive` and `--sha256` path can install a locally built artifact before publication.
