# Test a ROM from the CLI

Launch a ROM in a built-in emulator without a window for a few seconds and take a screenshot to verify it boots (600 frames is about 10 seconds at 60 fps).

This quick check proves that the ROM starts cleanly. It does not test controller input, later gameplay, or game completion.

Native testing works on Linux x86-64 (Ubuntu 22.04, Debian 12, or newer), macOS (Intel and Apple Silicon), and Windows x64. The packaged runtime runs offline with no network access and needs no display server or GPU.

<!-- START doctoc -->
## Table of contents

- [Install the runtime](#install-the-runtime)
- [Run a smoke test](#run-a-smoke-test)
- [Attach an MSU-1 audio pack](#attach-an-msu-1-audio-pack)

<!-- END doctoc -->

## Install the runtime

First install the `rom-weaver` CLI, then install its matching emulator runtime (if you used an install script with `ROM_WEAVER_WITH_EMULATOR=1`, you already have it):

```sh
rom-weaver emulator install
```

On Debian or Ubuntu Linux, N64, PSP, and GBA emulator cores also need two system libraries installed first:

```sh
sudo apt-get install libgl1 zlib1g
```

`rom-weaver emulator install` picks the runtime for your operating system and CPU, then downloads `rom-weaver-emulator-PLATFORM.tar.gz` and its `.sha256` checksum file from the matching GitHub release. A newly built unreleased version cannot download a runtime until its release is published.

For an offline install, download the matching runtime archive and its `.sha256` file from the [GitHub release page](https://github.com/rom-weaver/rom-weaver/releases):

| CLI host | `PLATFORM` |
| --- | --- |
| Linux x86-64 | `linux-x64-gnu` |
| macOS Intel | `darwin-x64` |
| macOS Apple Silicon | `darwin-arm64` |
| Windows x64 | `win32-x64` |

Copy the SHA-256 hash from the `.sha256` file and install from the local archive (use Git Bash for these commands on Windows, or replace the variables directly):

```sh
archive=rom-weaver-emulator-linux-x64-gnu.tar.gz
sha256=SHA256
rom-weaver emulator install --archive "$archive" --sha256 "$sha256"
```

Both online and offline installs verify the archive, manifest, and emulator files before installing. The offline form works before a release is published if you built a runtime archive locally.

`emulator install` keeps a runtime that is already installed. Add `--force` to reinstall it, for example if `rom-weaver emulator info` reports a checksum mismatch:

```sh
rom-weaver emulator install --force
```

The offline `--archive` form replaces an existing runtime without `--force`.

Installing never deletes your own files. If the runtime folder contains an unexpected file, the command names it and stops; move that file or pass another `--runtime-dir`. (Troubleshooting: if `manifest.json` is missing or damaged, delete or move the folder and reinstall; on Windows, updating from releases up to v0.30.0 automatically cleans up old `bin/config/<core>/<core>.opt` files.)

Check the installed runtime:

```sh
rom-weaver emulator info
```

## Run a smoke test

Run 600 frames and save the final frame:

```sh
rom-weaver test game.nes --frames 600 --screenshot frame.png
```

The CLI picks the emulator plugin (core) automatically when only one installed core handles that file extension. Pick a core with `--core` when an extension like `.bin` is shared by several consoles:

```sh
rom-weaver test game.bin --core genesis_plus_gx --screenshot frame.png
```

Run `rom-weaver emulator info` to list installed core IDs, supported systems, file extensions, and required console BIOS files (firmware).

The command refuses to overwrite an existing screenshot. If you omit `--screenshot`, it still captures and hashes a final frame, then deletes the temporary image.

The packaged emulator has networking disabled. If you point `--runtime-dir` at a different emulator executable, `rom-weaver` does not place that custom executable in an operating-system network sandbox.

Use `--timeout` to change the 30-second wall-clock limit:

```sh
rom-weaver test game.nes --frames 1200 --timeout 60 --screenshot frame.png
```

The input can be an archive. The CLI extracts the complete archive, then selects the input. Use `--select` when the archive contains more than one candidate:

```sh
rom-weaver test games.zip --select 'Games/Mario.nes' --screenshot mario.png
```

For CUE, GDI, and M3U inputs, keep relative track and playlist files beside the selected file. The CLI copies those companions into its private workspace. References must stay inside the source directory.

Some systems need console BIOS files (firmware). `rom-weaver emulator info` lists the always-required files, and some disc formats need extra files too. Point `--system-dir` at your firmware folder:

```sh
rom-weaver test game.nds --core melonds --system-dir firmware
```

The CLI copies regular files from this directory into the private workspace. It rejects links, more than 4,096 entries, more than 512 MiB, and paths deeper than 16 directories.

For automation, add `--json`. A successful result reports `status: "smoke-tested"`, the requested frame count, elapsed time, the runtime revisions, and the screenshot SHA-256. It does not report an observed frame count.

```sh
rom-weaver --json test game.nes --frames 600 --screenshot frame.png
```

Plain `--dry-run` prints the planned message, input ROM (`ROM:`), and screenshot path (`Screenshot:` when `--screenshot` is passed). It downloads and writes nothing, starts no emulator, and does not check the runtime, though it still fails if the input is missing or the screenshot already exists. Add `--json` to see the full plan, including `runtime_dir`, `core`, and `requested_frames`.

See the [`test` and `emulator` reference](../reference/cli.md#native-rom-testing) for every option and result field, and [Native CLI testing cores](../reference/emulator-support.md#native-cli-testing-cores) for every shipped core and file extension.

## Attach an MSU-1 audio pack

For a Super Nintendo ROM, the CLI automatically attaches an MSU-1 audio pack (CD-quality replacement soundtrack files) that sits beside the ROM with the same base name. Beside `Game.sfc`, it looks for `Game.msu` and its `Game-N.pcm` tracks, or `Game.msu1` if `Game.msu` is absent. Track files without `Game.msu`, or packs under a different name, are not attached.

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
