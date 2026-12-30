# Test a ROM from the CLI

Use the native CLI to start a ROM for a fixed frame count and capture the final frame. This is a smoke test.

It proves that the ROM starts in the packaged emulator core. It does not test controller input, later gameplay, or game completion.

Native testing supports Linux x86-64 with GNU libc 2.35 or later (Ubuntu 22.04 and Debian 12 qualify). It also supports macOS on Intel and Apple Silicon, and Windows x64. The packaged runtime uses headless RetroArch and libretro cores. The RetroArch frontend is built without networking.

<!-- START doctoc -->
## Table of contents

- [Install the runtime](#install-the-runtime)
- [Run a smoke test](#run-a-smoke-test)
- [Attach an MSU-1 audio pack](#attach-an-msu-1-audio-pack)

<!-- END doctoc -->

## Install the runtime

Install the CLI version that you want to use. On Linux, the N64 and PSP cores need the system OpenGL loader library, even with software rendering. mGBA needs the system zlib library. On Debian or Ubuntu, install these libraries:

```sh
sudo apt-get install libgl1 zlib1g
```

No display server or GPU is required. Then install the matching runtime. The [install scripts](install-cli.md#install-script-macos-linux) can do this in the same run when `ROM_WEAVER_WITH_EMULATOR=1` is set. Otherwise run:

```sh
rom-weaver emulator install
```

The command selects the runtime for the CLI's operating system and architecture. It downloads `rom-weaver-emulator-PLATFORM.tar.gz` and its SHA-256 file from the matching GitHub release. A newly built version cannot download its runtime until that release is published.

For an offline install, select the archive that matches your CLI:

| CLI host | `PLATFORM` |
| --- | --- |
| Linux x86-64 with GNU libc | `linux-x64-gnu` |
| macOS Intel | `darwin-x64` |
| macOS Apple Silicon | `darwin-arm64` |
| Windows x64 | `win32-x64` |

Download that runtime archive and obtain its SHA-256 value. Use Git Bash for these commands on Windows. This example uses Linux:

```sh
archive=rom-weaver-emulator-linux-x64-gnu.tar.gz
```

```sh
sha256=SHA256
```

```sh
rom-weaver emulator install --archive "$archive" --sha256 "$sha256"
```

The offline form works before publication when you have a locally built runtime archive. Both forms verify the archive, manifest, RetroArch binary, cores, and packaged system assets before installation.

`emulator install` keeps a runtime that is already installed. Add `--force` to install it again, for example when `rom-weaver emulator info` reports a checksum mismatch:

```sh
rom-weaver emulator install --force
```

The offline form replaces the installed runtime without `--force`.

Neither form deletes files of yours. The one file kind they delete beyond the runtime itself is a RetroArch core options file, `bin/config/<core>/<core>.opt`, which `test` in releases up to v0.30.0 wrote on Windows. If the directory holds a file that is not part of the runtime, the command names it and stops. Move that file, or choose another `--runtime-dir`. If `manifest.json` is missing or damaged, delete or move the directory and install again.

Check the installed runtime:

```sh
rom-weaver emulator info
```

## Run a smoke test

Run 600 frames and save the final frame:

```sh
rom-weaver test game.nes --frames 600 --screenshot frame.png
```

The CLI chooses a core when exactly one installed core accepts the input extension. Select a core when extensions overlap:

```sh
rom-weaver test game.bin --core genesis_plus_gx --screenshot frame.png
```

Run `rom-weaver emulator info` to list installed core IDs, platforms, extensions, and required firmware.

The command refuses to replace an existing screenshot. It also captures and hashes a frame when you omit `--screenshot`; the temporary image is removed after the test.

The RetroArch frontend has no networking support. A custom `--runtime-dir` can name a different executable. rom-weaver does not place that executable in an operating-system network sandbox.

Use `--timeout` to change the 30-second wall-clock limit:

```sh
rom-weaver test game.nes --frames 1200 --timeout 60 --screenshot frame.png
```

The input can be an archive. The CLI extracts the complete archive, then selects the input. Use `--select` when the archive contains more than one candidate:

```sh
rom-weaver test games.zip --select 'Games/Mario.nes' --screenshot mario.png
```

For CUE, GDI, and M3U inputs, keep relative track and playlist files beside the selected file. The CLI copies those companions into its private workspace. References must stay inside the source directory.

Some games need firmware. The installed manifest lists unconditional requirements; individual disc formats can require additional files. Supply your firmware directory:

```sh
rom-weaver test game.nds --core melonds --system-dir firmware
```

The CLI copies regular files from this directory into the private workspace. It rejects links, more than 4,096 entries, more than 512 MiB, and paths deeper than 16 directories.

For automation, add `--json`. A successful result reports `status: "smoke-tested"`, the requested frame count, elapsed time, the runtime revisions, and the screenshot SHA-256. It does not report an observed frame count.

```sh
rom-weaver --json test game.nes --frames 600 --screenshot frame.png
```

`--dry-run` shows the input, requested runtime directory, and planned screenshot. It downloads and writes nothing, and starts no emulator. It fails when the input is missing or the screenshot already exists. It does not check the runtime. Add `--json` to see the whole plan, including the requested runtime directory, core, and frame count.

See the [`test` and `emulator` reference](../reference/cli.md#native-rom-testing) for every option and result field.

## Attach an MSU-1 audio pack

For a Super Nintendo ROM, the CLI attaches an MSU-1 audio pack that sits beside the ROM under the ROM's name. Beside `Game.sfc`, it looks for `Game.msu` and attaches it with its `Game-N.pcm` tracks. Without `Game.msu`, it attaches `Game.msu1`. Tracks without `Game.msu`, and a pack under another name, are not attached.

Pass `--msu1` to attach a pack under any name. It takes a pack folder, a `.zip` or `.msu1` archive, or the `.msu` and `.pcm` files, one per `--msu1`:

```sh
rom-weaver test Game.sfc --msu1 "Game MSU-1 pack/" --screenshot frame.png
```

An explicit pack replaces the pack beside the ROM completely; the two are never mixed. The CLI copies the pack into its private workspace under the ROM's name and leaves your files as they are. `--msu1` with a ROM for another system fails.

The test does not report missing or damaged tracks. Check the pack first with a dry run of `rename`, which lists them and writes nothing:

```sh
rom-weaver rename --dry-run -i "Game MSU-1 pack/" --rom Game.sfc
```

A passing test shows that the game started with the pack attached. The screenshot shows no audio, so it does not show that the tracks play. Listen in an emulator to check playback.
