# Extract, convert, and compress archives

Extract files, convert an archive, or create a ZIP or 7z from the terminal. To patch a ROM inside an archive, pass the archive directly to [patch apply](cli-apply.md).

For the browser, use [Extract files](extract-files-browser.md) or [Compress](convert-roms-browser.md).

<!-- START doctoc -->
## Table of contents

- [Extract an archive](#extract-an-archive)
- [Convert one archive format to another](#convert-one-archive-format-to-another)
- [Create a ZIP or 7z](#create-a-zip-or-7z)
- [Convert a ROM or disc image](#convert-a-rom-or-disc-image)
- [Compress a ROM or disc image instead](#compress-a-rom-or-disc-image-instead)
  - [Create a CHD from a CUE/BIN set](#create-a-chd-from-a-cuebin-set)
  - [Create a CSO or ZSO from an ISO](#create-a-cso-or-zso-from-an-iso)
  - [Create a WBFS from a Wii disc](#create-a-wbfs-from-a-wii-disc)
  - [Extract a CHD](#extract-a-chd)
  - [Merge or split a CUE or GDI disc](#merge-or-split-a-cue-or-gdi-disc)
  - [Extract a PlayStation PBP](#extract-a-playstation-pbp)
  - [Create a PlayStation PBP](#create-a-playstation-pbp)
  - [Check a CHD](#check-a-chd)
  - [Extract an ISO from RVZ](#extract-an-iso-from-rvz)
  - [Convert a 3DS CIA to CCI](#convert-a-3ds-cia-to-cci)
- [Use an archive pipeline](#use-an-archive-pipeline)
- [Look up what is supported](#look-up-what-is-supported)

<!-- END doctoc -->

## Extract an archive

```sh
rom-weaver extract --input patches.7z --output extracted-patches
```

Single-file compressed formats (`.gz`, `.bz2`, `.xz`, `.zst`, `.lz4`) unpack the file inside. If that file is itself an archive (like `.tar.gz`), `rom-weaver` unpacks it too unless you add `--no-nested-extract`.

## Convert one archive format to another

```sh
rom-weaver convert patches.rar --output patches.7z
```

The new archive keeps every file and folder from the old one. To convert into a disc or ROM format instead, see [Convert a ROM or disc image](#convert-a-rom-or-disc-image).

## Create a ZIP or 7z

```sh
rom-weaver compress --input my-release --output my-release.zip
```

ZIP accepts `store`, `deflate`, or `zstd`; 7z uses LZMA2. Pass `--codec` to choose, or leave it out for the default.

Those two are the only general-purpose archive formats `rom-weaver` can create. ZIPX, RAR, TAR and its variants, Gzip, Bzip2, XZ, Zstandard, and LZ4 can be opened but not written, so converting *into* them is not possible.

## Convert a ROM or disc image

Name the file you have and the file you want. The output extension sets the format:

```sh
rom-weaver convert game.cso --output game.chd
```

The input can be compressed or inside an archive. `rom-weaver` unpacks it to a temporary folder and writes the new format without changing the input. More examples:

```sh
rom-weaver convert game.wbfs --output game.rvz
rom-weaver convert game.rvz --output game.wbfs
rom-weaver convert game.chd --output game.cue
rom-weaver convert game.v64 --output game.z64
```

If an archive holds more than one ROM, pick one with `--select`:

```sh
rom-weaver convert collection.7z --select 'Game (USA).cue' --output game.chd
```

If a conversion is not supported for that file, the command stops and lists the formats it can become. The [convert reference](../reference/cli.md#convert) lists every output and what it accepts. To change a patch's format, see [Convert a patch to another format](cli-create.md#convert-a-patch-to-another-format).

## Compress a ROM or disc image instead

An archive is not the same as a compressed disc image. For a smaller file that an emulator or console loader can run directly, use one of these instead of a ZIP:

- CHD (CD/DVD consoles such as PS1, PS2, Dreamcast, Saturn, and Sega CD)
- RVZ or WBFS (GameCube and Wii)
- Z3DS (Nintendo 3DS)
- CSO (PSP) or ZSO (PlayStation 2)
- A trim (cartridge ROMs such as GBA, DS, and 3DS)

### Create a CHD from a CUE/BIN set

Pass the `.cue` sheet (a text file listing the disc's tracks), not the `.bin` tracks. `rom-weaver` reads the track files listed in the sheet and writes one CHD:

```sh
rom-weaver compress --input disc.cue --output disc.chd
```

Keep the `.cue` and `.bin` files in the same folder until the command finishes. The output CHD holds all disc tracks, so replace the original files only if your emulator supports CHD.

### Create a CSO or ZSO from an ISO

Use CSO for PSP games in PPSSPP. Use ZSO for PlayStation 2 games in Open PS2 Loader:

```sh
rom-weaver compress --input psp-game.iso --output psp-game.cso
rom-weaver compress --input ps2-game.iso --output ps2-game.zso
```

Only single-track `.iso` discs work with CSO or ZSO—multi-track CDs with audio tracks must use CHD instead (convert from the `.cue` sheet). To get the ISO back, extract the file:

```sh
rom-weaver extract --input psp-game.cso --output psp-files
```

[CSO and ZSO output](../reference/formats.md#cso-and-zso-output) lists block sizes, compression levels, and limits.

### Create a WBFS from a Wii disc

Write a `.wbfs` file for Wii USB loaders such as USB Loader GX:

```sh
rom-weaver compress --input wii-game.iso --output RSBE01.wbfs
```

To convert directly from an RVZ, WIA, GCZ, or zipped Wii disc instead, use `convert`:

```sh
rom-weaver convert wii-game.rvz --output RSBE01.wbfs
```

Outputs larger than 4 GiB minus 32 KiB automatically split into `.wbfs`, `.wbf1`, ... for FAT32 drives. Keep all parts together in the same folder. To get the ISO back, extract the `.wbfs`:

```sh
rom-weaver extract --input RSBE01.wbfs --output wii-files
```

### Extract a CHD

Extract a CHD to a new folder:

```sh
rom-weaver extract --input disc.chd --output disc-files
```

The disc inside the CHD decides which files you get, named after the CHD filename:

| Disc | Files in `disc-files` |
| --- | --- |
| DVD | `disc.iso` |
| CD | `disc.cue` and one `disc.bin` holding every track |
| Dreamcast GD-ROM | `disc.gdi` and one `disc (Track N).bin` per track |

For a CD, this writes a `.cue` and one merged `.bin` file by default. Add `--split-bin` to write one `.bin` file per track instead:

```sh
rom-weaver extract --input disc.chd --split-bin --output disc-tracks
```

This writes `disc.cue`, `disc (Track 1).bin`, `disc (Track 2).bin`, and so on. `--split-bin` works only on CD CHDs; see the [CLI reference](../reference/cli.md#reaching-inside-archives).

Keep the `.cue` or `.gdi` sheet in the same folder as its `.bin` files, and open the sheet in your emulator.

To test either command, extract the [practice disc](../samples/compressed-disc/practice-disc.chd). It is a single-track CD, so you get one `.bin` of 32,768 bytes with SHA-1 `ba1af47af57aed5590c30358f4b7dc247cf26e94`.

### Merge or split a CUE or GDI disc

Pass the `.cue` or `.gdi` sheet to `extract`, with its `.bin` files in the same folder, to merge the tracks into one `.bin` and a `.cue`:

```sh
rom-weaver extract --input disc.cue --output merged
```

Add `--split-bin` to write one `.bin` file per track instead:

```sh
rom-weaver extract --input disc.cue --split-bin --output tracks
```

The output files take the sheet's name, and your source files stay untouched. A `.gdi` input becomes a `.cue` when merged and stays a `.gdi` when split (some Dreamcast emulators only load `.gdi` discs with one file per track).

To split a multi-track CUE/BIN disc into separate track files that match Redump verification databases, the `.cue` file needs `INDEX 00` pre-gap markers (lines marking silent gaps before audio tracks). Without them, each gap stays at the end of the previous track and the split checksums may not match Redump.

### Extract a PlayStation PBP

A PlayStation 1 `.pbp` extracts to a `.cue` and one `.bin`:

```sh
rom-weaver extract --input game.pbp --output game-disc
```

Add `--split-bin` to get one `.bin` per track, named `game (Track 1).bin` and so on. A multi-disc PBP writes one set per disc: `game.disc01`, `game.disc02`, and so on.

### Create a PlayStation PBP

Compress one PlayStation 1 CUE/BIN disc to a `.pbp`:

```sh
rom-weaver compress --input disc.cue --format pbp --output game.pbp
```

For a multi-disc game, pass each disc's `.cue` sheet in disc order:

```sh
rom-weaver compress --input disc1.cue --input disc2.cue --format pbp --output game.pbp
```

Use standard PlayStation 1 `.cue`/`.bin` disc images (one data track followed only by audio tracks, with all referenced `.bin` files present). If your game is in `.chd` or `.pbp` format, convert it back to `.cue`/`.bin` first. A single `.bin` must be recognized as PlayStation 1. PBP holds one to five discs.

### Check a CHD

Check that a CHD still matches the checksums stored in its header without writing any files:

```sh
rom-weaver verify --input disc.chd
```

A differential CHD (one that only stores changes from a base disc) also needs its parent file: add `--parent parent.chd`. See [`verify`](../reference/cli.md#verify) for what a failure reports.

### Extract an ISO from RVZ

Convert an RVZ back to an uncompressed ISO:

```sh
rom-weaver convert game.rvz --output game.iso
```

Use RVZ for Dolphin-compatible GameCube and Wii libraries, and ISO when another tool needs an uncompressed disc image.

### Convert a 3DS CIA to CCI

Convert a decrypted `.cia` (an installable 3DS package) to a `.cci` cartridge image (often renamed `.3ds` so emulators run it directly):

```sh
rom-weaver convert game.cia --output game.cci
```

Encrypted packages, updates, and DLC fail with an error naming the reason. The [format reference](../reference/formats.md#cia-to-cci) lists the limits.

See [Choosing a compression format](../explanation/compression-formats.md) for which container fits which console and when trimming beats compressing.

## Use an archive pipeline

Write one extracted file to stdout:

```sh
rom-weaver extract games.zip --select game.nes -o - > game.nes
```

Use a new output filename—the shell opens `game.nes` before extraction starts, so never redirect onto the input archive.

In Bash, enable `pipefail` so errors stop the pipeline, then repack a single-file archive without creating a temporary file:

```sh
set -o pipefail
rom-weaver extract game.zip -o - | rom-weaver compress - -f 7z -o game.7z
```

The new archive names the piped file `stdin.bin`. Pass `--stdin-name` to keep the original ROM filename:

```sh
rom-weaver compress - --stdin-name game.nes -o game.7z < game.nes
```

To pipe compressed bytes to another command, specify the format with `-f`:

```sh
rom-weaver compress game.nes -f zip -o - | rom-weaver checksum - --digest -a sha1
```

`checksum` opens the ZIP automatically, so this hashes the ROM bytes inside. Add `--no-extract` to hash the ZIP file itself. See the [binary pipeline reference](../reference/cli.md#binary-pipelines) for temporary disk space and output rules.

## Look up what is supported

[Supported formats](../reference/formats.md#container-and-compression-formats) is the complete reference table: every container, its aliases and extensions, whether `rom-weaver` can probe, extract, or create it, and the `--codec` values each format accepts.
