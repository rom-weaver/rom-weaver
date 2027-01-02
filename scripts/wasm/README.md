# WASM scripts

This directory contains the scripts that build, check, compress, and exercise the WebAssembly files. These are `rom-weaver-app.wasm`, `rom-weaver-save.wasm`, and `rom-weaver-zstd.wasm`. Run the public tasks from the repository root:

```bash
mise run wasm-check
mise run build-wasm-fast
mise run build-wasm-prod
```

`build-app.mjs` copies the finished files from the shared cache in `wasm-artifact-cache.mjs` when another checkout already built the same inputs. Otherwise it builds a copy of the workspace with the crate version pinned (`wasm-version-pin.mjs`; see the [development guide](../../docs/development/development.md#build-and-run-the-webapp)). Code compiled into the module MUST use `rom_weaver_core::app_version()`, not `env!("CARGO_PKG_VERSION")`. `verify-wasm-artifact.mjs` fails a module that contains the pinned version. The [development guide](../../docs/development/development.md#build-and-run-the-webapp) lists the key inputs and overrides.

`split-save-part.mjs` runs after `wasm-opt` in a production build. It finds the functions that only save commands reach, and moves them into `rom-weaver-save.wasm` with `wasm-split`. It fails when the save part is too small: code outside the save commands then calls the save engine. Development builds stay in one piece and write an empty save part.

`build-zstd.mjs` compiles `zstd-stream.c` and the zstd-sys C sources into `rom-weaver-zstd.wasm`. Every build mode does this. It takes the version that `Cargo.lock` pins. Only the fast compression strategies stay in, because a save state is packed while its game waits.

Production WASM sidecars use Brotli quality 11 with Node's default 22-bit window. The larger 24-bit window used for other build assets increased the compressed module size in the measured production build. Both paths preserve the decoded WASM bytes.

Use `run-browser-cli.mjs` when a smoke test must run in a real browser. It is a developer tool, not a supported application API. Use the native Rust CLI for command-line work.

The [development guide](../../docs/development/development.md#build-and-run-the-webapp) explains the toolchain and build flow. The [browser WASM runtime guide](../../packages/rom-weaver-webapp/src/wasm/README.md) documents the TypeScript worker and OPFS APIs. Keeping those API examples in one place prevents the build-script notes from drifting away from the runtime.

<!-- START doctoc -->
## Table of contents

- [Browser command wrapper](#browser-command-wrapper)

<!-- END doctoc -->

## Browser command wrapper

This example runs a checksum command through the real browser WASM runtime:

```bash
node scripts/wasm/run-browser-cli.mjs \
  --wasm-module packages/rom-weaver-webapp/src/wasm/rom-weaver-app.wasm \
  -- checksum /path/to/input.bin --algo crc32 --no-extract
```

The wrapper starts Vite and Chromium for each command, so it is useful for smoke tests but not performance measurements. Use the Vitest browser benchmark suites described in the browser WASM runtime guide for timing work.
