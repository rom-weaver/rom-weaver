# Environment variables

Lists the supported runtime variables, webapp container variables, and main developer overrides. Each entry gives its type, default, and source.

Most runtime unsigned integers are parsed by `rom_weaver_core::env`; the table notes exceptions.

<!-- START doctoc -->
## Table of contents

- [Command-scoped configuration](#command-scoped-configuration)
- [Runtime knobs](#runtime-knobs)
- [Webapp container server and build](#webapp-container-server-and-build)
- [Webapp container defaults](#webapp-container-defaults)
- [Test / build-only knobs](#test--build-only-knobs)
- [Browser / PWA runtime handles (`window.*` globals)](#browser--pwa-runtime-handles-window-globals)
- [Webapp build/test/bench tooling (`*.mjs`)](#webapp-buildtestbench-tooling-mjs)

<!-- END doctoc -->

## Command-scoped configuration

Patch metadata and browser command arguments are command inputs, not ambient environment configuration. SOLID metadata is supplied with the `patch create --solid-*` flags documented in [patch creation metadata](../reference/cli.md#patch-creation-metadata), or with the corresponding `solid_*` fields on a typed WASM `PatchCreateCommand`.

The browser OPFS runner likewise has no constructor-level `program`, `argv0`, or `env` options. WASI argv0 is always `rom-weaver`. A command may still supply `env` in its per-run options when it needs one of the runtime knobs below.

## Runtime knobs

| Variable | Type | Default | Read at | Purpose |
| --- | --- | --- | --- | --- |
| `ROM_WEAVER_LOG` | filter string | unset | `crates/rom-weaver-cli/src/lib.rs` | Tracing filter spec (e.g. `rom_weaver_app=trace`); also honored via `RUST_LOG` when no explicit CLI log level is selected. |
| `ROM_WEAVER_DATA_DIR` | directory path | platform data directory + `rom-weaver` | `crates/rom-weaver-cli/src/identify_database.rs` | Parent of the native identify database's `identify` directory, and the default discovery base for native cheat shards when `--cheat-database` and `ROM_WEAVER_CHEAT_DATABASE` are unset. An empty value counts as unset. `--database-dir` overrides the full database path. |
| `ROM_WEAVER_CHEAT_DATABASE` | directory path | unset | `crates/rom-weaver-cli/src/cheat_database.rs` | Cheat shard directory used when `--cheat-database` is absent. It wins over the discovered data directories, even when it lacks the needed shard. |
| `ROM_WEAVER_MAN_DIR` | directory path | `$XDG_DATA_HOME/man/man1` (else `~/.local/share/man/man1`) on Unix, `%LOCALAPPDATA%\rom-weaver\docs\man` on Windows | `crates/rom-weaver-cli/src/manpages.rs` | Install directory for `rom-weaver man --install`. An empty value counts as unset. `--man-dir` overrides it. |
| `ROM_WEAVER_PATCH_IN_MEMORY_LIMIT` | u64 (bytes) | 256 MiB | `crates/rom-weaver-patches/src/lib.rs` | Cap for buffering patch apply/create in memory; above it patches stream. On native builds only, sparse PPF/MOD/APS/APSGBA patches stream at 32 MiB and above (PAT at 64 MiB), even under the cap. `0` forces streaming. |
| `ROM_WEAVER_DISC_TRACK_IN_MEMORY_LIMIT` | u64 (bytes) | 256 MiB | `crates/rom-weaver-cli/src/patch_apply_disc.rs` | Cap for buffering a single freshly produced disc track in memory during compression instead of a temp file (only ever bounds one track, never the whole disc). `0` forces temporary-file storage. |
| `ROM_WEAVER_MEMORY_LIMIT_BYTES` | u64 (bytes) | physical RAM on Linux and macOS, 1 GiB on wasm, unlimited elsewhere | `crates/rom-weaver-core/src/threads.rs` | Memory the engine may use. Three quarters of it caps how many 7z solid blocks decode at once (each worker allocates its own dictionary, sized to the block's output when smaller than declared) and bounds buffered parallel writes during IPS and VCDIFF/xdelta patch application. The browser runner sets it to the shared memory maximum the browser granted. |
| `ROM_WEAVER_ZIP_ZSTD_MEM_BUDGET_MB` | u64 (MiB) | physical RAM / 2 on Linux/macOS, 512 MiB on wasm, 2 GiB fallback elsewhere | `crates/rom-weaver-containers/src/handlers/zip.rs` | Memory budget that caps zstd multi-thread job count for zip create. |
| `ROM_WEAVER_7Z_MEM_BUDGET_MB` | u64 (MiB) | physical RAM / 2 on Linux/macOS, 1 GiB on wasm, 2 GiB fallback elsewhere | `crates/rom-weaver-containers/src/handlers/sevenz.rs` (raw `std::env::var`) | Memory budget that caps the LZMA2 multi-thread count for 7z create. Invalid text is silently ignored. |
| `ROM_WEAVER_7Z_ENCODER` | `liblzma` | 7-Zip SDK encoder | `handlers/sevenz.rs` planner and `archive_write_set_format_7zip.c` writer (raw `getenv`) | Selects the seeded parallel-block liblzma LZMA2 encoder for 7z create instead of the default 7-Zip SDK one. Output is slightly smaller than 7zz's, at a large time cost on inputs bigger than the dictionary; any other value keeps the SDK encoder. Native builds only - the wasm build never compiles the SDK encoder in, so it always uses liblzma and ignores this. |

## Webapp container server and build

[Self-hosting](self-hosting.md#docker) covers the procedures.

| Variable | Read by | Default | Purpose |
| --- | --- | --- | --- |
| `PORT` | `docker-compose.yml` | `8080` | Host port for HTTP. Ignored when `HTTPS_PORT` is set. |
| `HTTPS_PORT` | `docker-compose.yml` and the container | unset | Any value makes the container serve HTTPS on its port 8080. Compose also uses the value as the host port. |
| `HTTPS_CERT_DIR` | `docker-compose.yml` | `./certs` | Host directory mounted read-only at `/certs`. |
| `HTTPS_CERT`, `HTTPS_KEY` | the container | `/certs/fullchain.pem`, `/certs/privkey.pem` | Certificate and key paths inside the container. Set both or neither. |
| `BASE_PATH` | the container | `/` | Path prefix that a reverse proxy strips. It changes the 404 page and the built-in storage address. |
| `PUID`, `PGID` | the container | `1000` | User and group the server runs as. Ignored with `docker run --user`. |
| `TZ` | the container | UTC | Time zone of the container's logs. |
| `DATA_DIR` | `docker-compose.yml` | `./rom-weaver-data` | Host folder mounted at `/data`. |
| `ROM_WEAVER_STORAGE` | the container | `auto` | `auto` serves `/data` over WebDAV when something is mounted there; `on` or `off` overrides it. [Storage](self-hosting.md#store-roms-and-saves-on-the-server) covers it. |
| `ROM_WEAVER_STORAGE_PASSWORD` | the container | unset | Password for that storage. Unset leaves it open. |
| `ROM_WEAVER_STORAGE_USERNAME` | the container | `rom-weaver` | User name for that password. Needs `ROM_WEAVER_STORAGE_PASSWORD`. |
| `ROM_WEAVER_SERVER_URL` | the container | unset | Address of the server visitors start with. [Preset your server](self-hosting.md#preset-your-server) covers it. |
| `ROM_WEAVER_SERVER_KIND` | the container | `webdav` | `webdav`, `http-index`, or `s3`. Needs `ROM_WEAVER_SERVER_URL`. |
| `ROM_WEAVER_SERVER_USERNAME` | the container | unset | User name filled in with that server. Public to every visitor. Needs `ROM_WEAVER_SERVER_URL`. |
| `ROM_WEAVER_SITE_ORIGIN` | `vite.config.mjs`, at build time | `https://rom-weaver.com` | Origin written into generated files such as `llms.txt`. [Build static files from source](self-hosting.md#build-static-files-from-source) lists them. |

## Webapp container defaults

The webapp Docker image reads these variables at startup and writes them to `host-config/settings.js`. The app loads that file before it starts. Each one sets the value that a visitor without a saved choice starts from; a visitor's own saved choice still wins. [Seed default settings](self-hosting.md#seed-default-settings) covers the procedure.

A settings file at `/etc/rom-weaver/settings.toml` takes the same settings in snake_case. `ROM_WEAVER_SETTINGS_FILE` can name another path. An example is `byte_units = "binary"`. The file holds one `name = value` line per setting, with a quoted string, an integer, or `true` or `false` as the value, and `#` comments; it has no tables or arrays. A variable wins over the same setting in the file. A `ROM_WEAVER_SETTINGS_FILE` that does not exist stops the container.

Each variable name is `ROM_WEAVER_DEFAULT_` plus the setting in SCREAMING_SNAKE case. As with the CLI's variables, an empty value counts as unset. Booleans accept `true`, `false`, `1`, `0`, `yes`, `no`, `on`, and `off` in any letter case. Codec values use the CLI's `CODEC[:LEVEL]` spelling.

The container refuses to start on an unknown `ROM_WEAVER_DEFAULT_` name, a boolean it cannot read, or a value with a control character. The browser checks every other value with the rules it applies to saved settings. It ignores a value they reject and keeps the built-in default. It logs a warning in the browser console.

| Variable | Settings control | Values | Built-in default |
| --- | --- | --- | --- |
| `ROM_WEAVER_DEFAULT_DEFAULT_COMPRESSION` | Download format | `7z/special`, `zip/special`, `special only`, `7z only`, `zip only`, `none` | `zip/special` |
| `ROM_WEAVER_DEFAULT_ACCENT` | Accent | `madder`, `woad`, `violet`, `verdigris`, `teal`, `plum` | channel accent |
| `ROM_WEAVER_DEFAULT_LANGUAGE` | Language | `en`, `de`, `es`, `pt-br`, `id`, `fr` | the browser's language |
| `ROM_WEAVER_DEFAULT_BYTE_UNITS` | File size units | `decimal`, `binary` | `decimal` |
| `ROM_WEAVER_DEFAULT_LOG_LEVEL` | Log level | `off`, `error`, `warn`, `info`, `debug`, `trace` | `info` |
| `ROM_WEAVER_DEFAULT_DETAILED_VIEW_ENABLED` | Show detailed file information | boolean | `false` |
| `ROM_WEAVER_DEFAULT_ALPHA_TOOLS_ENABLED` | Enable alpha tools | boolean | `false` |
| `ROM_WEAVER_DEFAULT_EMULATOR_SAVE_STORAGE_ENABLED` | Store emulator saves on this device | boolean | `true` |
| `ROM_WEAVER_DEFAULT_KEEP_TESTED_ROMS_ENABLED` | Keep tested ROMs on this device | boolean | `false` |
| `ROM_WEAVER_DEFAULT_OFFLINE_COPY_ENABLED` | Keep an offline copy | boolean | `true` |
| `ROM_WEAVER_DEFAULT_ONBOARDING_ENABLED` | Show practice-run links | boolean | `true` |
| `ROM_WEAVER_DEFAULT_SUPPORT_PROMPT_ENABLED` | Ask for support after a run | boolean | `true` |
| `ROM_WEAVER_DEFAULT_FIX_CHECKSUM` | Repair the header checksum | boolean | `false` |
| `ROM_WEAVER_DEFAULT_IDENTIFIED_OUTPUT_NAME` | Name outputs after the identified title | boolean | `true` |
| `ROM_WEAVER_DEFAULT_REQUIRE_INPUT_CHECKSUM_MATCH` | Only patch ROMs whose checksum matches | boolean | `true` |
| `ROM_WEAVER_DEFAULT_WEAVE_PACKAGE` | What a shared weave includes | `patches`, `rom` | `patches` |
| `ROM_WEAVER_DEFAULT_POST_APPLY_DOWNLOAD_BEHAVIOR` | Download after patching | `auto-show`, `show` | `auto-show` |
| `ROM_WEAVER_DEFAULT_POST_APPLY_TEST_BEHAVIOR` | Open the Emulator after patching | `show`, `auto-show`, `hide` | `show` |
| `ROM_WEAVER_DEFAULT_VERIFY_BOOT_AFTER_APPLY` | Verify boot after Apply | boolean | `false` |
| `ROM_WEAVER_DEFAULT_COMPRESSION_PROFILE` | Compression level | `min`, `very-low`, `low`, `medium`, `high`, `very-high`, `max` | `max` |
| `ROM_WEAVER_DEFAULT_CHD_CREATE_CD_CODECS` | Advanced (Codecs): CD | comma-separated `cdzs`, `cdlz`, `cdzl`, `cdfl`, each with an optional `:LEVEL` | `cdlz,cdzl,cdfl` |
| `ROM_WEAVER_DEFAULT_CHD_CREATE_DVD_CODECS` | Advanced (Codecs): DVD | comma-separated `zstd`, `lzma`, `zlib`, `huff`, `flac`, each with an optional `:LEVEL` | `lzma,zlib,huff,flac` |
| `ROM_WEAVER_DEFAULT_RVZ_CODEC` | Advanced (Codecs): RVZ | `zstd[:LEVEL]` | `zstd` |
| `ROM_WEAVER_DEFAULT_RVZ_BLOCK_SIZE` | Advanced (RVZ): Block size | power of two from 32768 bytes | `131072` |
| `ROM_WEAVER_DEFAULT_FILE_NAME_REPLACE_CHAR` | Advanced (File names): Replacement character | one character other than `<`, `>`, `:`, `"`, `/`, `\`, `\|`, `?`, or `*` | none |
| `ROM_WEAVER_DEFAULT_KEEP_FILE_NAMES` | Advanced (File names): Keep original file names | boolean | `false` |
| `ROM_WEAVER_DEFAULT_SEVEN_ZIP_CODEC` | Advanced (Codecs): 7z | `lzma2[:LEVEL]` | `lzma2` |
| `ROM_WEAVER_DEFAULT_ZIP_CODEC` | Advanced (Codecs): ZIP | `deflate`, `store`, or `zstd`, with an optional `:LEVEL` | `deflate` |
| `ROM_WEAVER_DEFAULT_THREADS` | Advanced (Compression): Threads | `auto` or a thread count | `auto` |

## Test / build-only knobs

Not for production use.

| Variable | Read at | Purpose |
| --- | --- | --- |
| `ROM_WEAVER_TEST_THREAD_POOL_FAIL` | `crates/rom-weaver-core/src/threads.rs` | Forces a thread-pool build failure to exercise the single-thread fallback. |
| `ROM_WEAVER_TEST_WORKER_LIMIT` | `crates/rom-weaver-core/src/threads.rs` | In debug builds, refuses worker spawns from this count on, to exercise the inline fallback. |
| `ROM_WEAVER_TEST_STALL_SECS` | `crates/rom-weaver-patches/src/test_support.rs` | Opt-in patch test watchdog: after this many seconds without test progress it exits the test process with code 101. A mutation run that trips it counts the mutant as caught, not as a timeout. |
| `ROM_WEAVER_TEST_TMPDIR` | container test harness | Overrides the temp dir used by container tests. |
| `ROM_WEAVER_WASI_THREADS` | crate `build.rs` scripts | Forces the `rom_weaver_wasi_threads` cfg on (otherwise gated on the `wasm32-wasip1-threads` target). |
| `ROM_WEAVER_LZMA_ASM` | `crates/rom-weaver-containers/libarchive/build.rs` | Names the MASM-compatible assembler used for the x86-64 LZMA decode loop, replacing the `jwasm`/`asmc`/`asmc64`/`uasm`/`ml64` probe. Missing or failing assemblers fall back to the portable C loop with a build warning, never an error. Read only on x86-64 targets. |
| `ROM_WEAVER_UASM` | `crates/rom-weaver-containers/libarchive/build.rs` | Alias for `ROM_WEAVER_LZMA_ASM`. Both are honoured; when both are set `ROM_WEAVER_LZMA_ASM` is tried first and `ROM_WEAVER_UASM` is the fallback candidate. |

## Browser / PWA runtime handles (`window.*` globals)

These JavaScript globals expose diagnostics and service-worker controls. They are separate from process environment variables.

| Global | Direction | Set/read at | Purpose |
| --- | --- | --- | --- |
| `window.ROM_WEAVER_CONSOLE_LOGS` | exposed by app | `webapp/console-log-capture.ts` | Console-log capture API (`getReport`/`copy`/`clear`/...) for debugging. |
| `window.ROM_WEAVER_SERVICE_WORKER` | exposed by app | `webapp/webapp.ts` | Service-worker cache controls (`forceCacheAndReload`/`getState`/...). |
| `window.ROM_WEAVER_BROWSER_DIAGNOSTICS` | exposed by app | `webapp/browser-runtime-diagnostics.ts` | Browser runtime diagnostics handle. |
| `window.ROM_WEAVER_MOBILE_SAFARI_DIAGNOSTICS` | exposed by app | `webapp/browser-runtime-diagnostics.ts` | Mobile-Safari runtime diagnostics handle (alias of the same diagnostics API). |
| `window.ROM_WEAVER_IOS_SAFARI_MATRIX` | exposed by app | `webapp/mobile-safari-matrix.ts` | iOS-Safari format-matrix diagnostic harness API (diagnostic page only). |


## Webapp build/test/bench tooling (`*.mjs`)

The webapp build/test/bench also reads a `ROM_WEAVER_*` family in `*.mjs` (vite/vitest configs, scripts) - e.g. `ROM_WEAVER_COMMIT_HASH`, `ROM_WEAVER_WASM_ARTIFACT_DIR`, `ROM_WEAVER_COVERAGE`, `ROM_WEAVER_BROWSER`, `ROM_WEAVER_WASM_STRESS_1GB`, `ROM_WEAVER_WASM_STRESS_WBFS_4GB`, and the `ROM_WEAVER_WASM_BENCH*` benchmark toggles. Those are front-end tooling knobs, not part of the Rust runtime surface above.

`ROM_WEAVER_APP_VERSION` is both. The tooling reads it as a version override. The page passes it to the WASM module, which uses it in xdelta application headers and startup trace logs. Native builds ignore it and always use the compiled crate version.
