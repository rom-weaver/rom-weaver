# Extract, convert, and compress archives

Extract files, convert an archive, or create a ZIP or 7z from the terminal. To patch a ROM inside an archive, pass the archive directly to [patch apply](cli-apply.md).

For the browser, use [Extract files](extract-files-browser.md) or [Compress](convert-roms-browser.md).

<!-- START doctoc -->
## Table of contents

- [Extract an archive](#extract-an-archive)
- [Convert one archive format to another](#convert-one-archive-format-to-another)
- [Use an archive pipeline](#use-an-archive-pipeline)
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
- [Look up what is supported](#look-up-what-is-supported)

<!-- END doctoc -->

## Extract an archive

```sh
rom-weaver extract --input patches.7z --output extracted-patches
```

Gzip, Bzip2, XZ, Zstandard, and LZ4 inputs each contain one compressed stream. rom-weaver writes the decoded file inside the output directory. If that file is an archive, nested extraction continues unless you pass `--no-nested-extract`.

## Convert one archive format to another

```sh
rom-weaver convert patches.rar --output patches.7z
```

The new archive holds every file the old one did, under the same paths. To convert into a disc or ROM format instead, see [Convert a ROM or disc image](#convert-a-rom-or-disc-image).

## Use an archive pipeline

Write one extracted member to stdout:

```sh
rom-weaver extract games.zip --select game.nes -o - > game.nes
```

Use a new destination: the shell opens `game.nes` before extraction starts. Never redirect onto the input archive.

In Bash, enable pipeline failure reporting, then convert a single-file archive without managing an intermediate file:

```sh
set -o pipefail
rom-weaver extract game.zip -o - | rom-weaver compress - -f 7z -o game.7z
```

The new archive names the piped file `stdin.bin`. To keep the ROM filename, supply `--stdin-name`:

```sh
rom-weaver compress - --stdin-name game.nes -o game.7z < game.nes
```

To send compressed bytes to another tool, give an explicit format:

```sh
rom-weaver compress game.nes -f zip -o - | rom-weaver checksum - --digest -a sha1
```

`checksum` opens the ZIP automatically, so this checks the ROM bytes. Add `--no-extract` to checksum the ZIP bytes. See the [binary pipeline reference](../reference/cli.md#binary-pipelines) for temporary disk use and output restrictions.

## Create a ZIP or 7z

```sh
rom-weaver compress --input my-release --output my-release.zip
```

ZIP accepts `store`, `deflate`, or `zstd`; 7z uses LZMA2. Pass `--codec` to choose, or leave it out for the default.

Those two are the only general-purpose archive formats rom-weaver can create. ZIPX, RAR, TAR and its variants, Gzip, Bzip2, XZ, Zstandard, and LZ4 can be opened but not written, so converting *into* one of them is not possible.

## Convert a ROM or disc image

Name the file you have and the file you want. The output extension sets the format:

```sh
rom-weaver convert game.cso --output game.chd
```

The input can be compressed, or inside an archive. rom-weaver unpacks it to a temporary directory, writes the new format, and leaves the input as it was. More examples:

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

A conversion that makes no sense stops and lists the formats the file can become. The [convert reference](../reference/cli.md#convert) has every output and what it accepts. To change a patch's format, see [Convert a patch to another format](cli-create.md#convert-a-patch-to-another-format).

## Compress a ROM or disc image instead

An archive is not the same thing as a compressed disc image. If your goal is a smaller file your emulator or console loader still boots directly, you probably want CHD, RVZ, WBFS, Z3DS, CSO, ZSO, or a trim rather than a ZIP:

### Create a CHD from a CUE/BIN set

Pass the `.cue` sheet, not the `.bin` tracks. rom-weaver reads the track files named by the sheet and writes one CHD:

```sh
rom-weaver compress --input disc.cue --output disc.chd
```

Keep the CUE and BIN files together until the command finishes. The output CHD contains the disc tracks, so it replaces the set only when the emulator you use supports CHD.

### Create a CSO or ZSO from an ISO

Use CSO for PSP games in PPSSPP, and ZSO for PlayStation 2 games in Open PS2 Loader:

```sh
rom-weaver compress --input psp-game.iso --output psp-game.cso
rom-weaver compress --input ps2-game.iso --output ps2-game.zso
```

If the disc is a CUE and BIN with one data track, use `convert` with the `.cue` instead. To get the ISO back, extract the file:

```sh
rom-weaver extract --input psp-game.cso --output psp-files
```

[CSO and ZSO output](../reference/formats.md#cso-and-zso-output) lists the block sizes, levels, and limits.

### Create a WBFS from a Wii disc

Write a `.wbfs` file for Wii USB loaders such as USB Loader GX:

```sh
rom-weaver compress --input wii-game.iso --output RSBE01.wbfs
```

To convert directly from an RVZ, WIA, GCZ, or zipped Wii disc instead, use `convert`:

```sh
rom-weaver convert wii-game.rvz --output RSBE01.wbfs
```

Outputs larger than 4 GiB minus 32 KiB split into `.wbfs`, `.wbf1`, ... for FAT32. Keep all parts together in the same folder. To get the ISO back, extract the `.wbfs`:

```sh
rom-weaver extract --input RSBE01.wbfs --output wii-files
```

### Extract a CHD

Extract the CHD to a new directory:

```sh
rom-weaver extract --input disc.chd --output disc-files
```

The disc inside the CHD decides which files you get. The names come from the CHD filename:

| Disc | Files in `disc-files` |
| --- | --- |
| DVD | `disc.iso` |
| CD | `disc.cue` and one `disc.bin` that holds every track |
| Dreamcast GD-ROM | `disc.gdi` and one `disc (Track N).bin` per track |

For a CD, this matches Extract in the browser with **Split BIN by track** off. To get one BIN per track, add `--split-bin`:

```sh
rom-weaver extract --input disc.chd --split-bin --output disc-tracks
```

This writes `disc.cue`, `disc (Track 1).bin`, `disc (Track 2).bin`, and so on. On a DVD or GD-ROM CHD, `--split-bin` makes extraction fail.

Keep the CUE or GDI sheet in the same folder as its BIN files, and open the sheet in your emulator.

To check either command, extract the [practice disc](../samples/compressed-disc/practice-disc.chd). It is a CD with one track, so you get one BIN of 32,768 bytes with SHA-1 `ba1af47af57aed5590c30358f4b7dc247cf26e94`.

### Merge or split a CUE or GDI disc

Pass the sheet to `extract`, with its BIN files in the same folder. This writes one BIN and a CUE:

```sh
rom-weaver extract --input disc.cue --output merged
```

To write one BIN per track instead, add `--split-bin`:

```sh
rom-weaver extract --input disc.cue --split-bin --output tracks
```

The files take the sheet's name, and your source files stay as they are. A `.gdi` input gives a CUE when merged and stays a GDI when split. Some Dreamcast emulators may only load a GDI with one file per track.

A CUE that keeps several tracks in one BIN needs `INDEX 00` lines to mark the gaps before audio tracks. Without them, each gap stays at the end of the track before it, so the split files may not match Redump checksums.

### Extract a PlayStation PBP

A PS1 `.pbp` extracts to a CUE and one BIN:

```sh
rom-weaver extract --input game.pbp --output game-disc
```

Add `--split-bin` to get one BIN per track, named `game (Track 1).bin` and so on. A PBP with several discs gives one set per disc, named `game.disc01`, `game.disc02`, and so on.

### Create a PlayStation PBP

Compress one PlayStation 1 CUE/BIN disc to a PBP:

```sh
rom-weaver compress --input disc.cue --format pbp --output game.pbp
```

For a multi-disc game, pass each disc's CUE sheet in disc order:

```sh
rom-weaver compress --input disc1.cue --input disc2.cue --format pbp --output game.pbp
```

Each input must be a raw MODE2/2352 PlayStation 1 disc. A `.cue` needs a MODE2/2352 track 1 and only AUDIO tracks after it. A `.cue` also needs every referenced track file. A raw `.bin` must also be identified as PlayStation 1. PBP holds one to five discs.

### Check a CHD

Check that a CHD still matches the checksums stored in its header. This writes no file:

```sh
rom-weaver verify --input disc.chd
```

A differential CHD also needs its parent: add `--parent parent.chd`. See [`verify`](../reference/cli.md#verify) for what a failure reports.

### Extract an ISO from RVZ

Convert the RVZ to an ISO:

```sh
rom-weaver convert game.rvz --output game.iso
```

Use RVZ for Dolphin-compatible GameCube and Wii libraries; use the ISO when another tool requires an uncompressed disc image.

### Convert a 3DS CIA to CCI

Convert a decrypted `.cia` package to a `.cci` cartridge image:

```sh
rom-weaver convert game.cia --output game.cci
```

Encrypted packages, updates, and downloadable content fail with an error that names the reason. The [format reference](../reference/formats.md#cia-to-cci) lists the limits.

See [Choosing a compression format](../explanation/compression-formats.md) for which container fits which platform and when trimming beats compressing.

## Look up what is supported

[Supported formats](../reference/formats.md#container-and-compression-formats) is the authoritative table: every container, its aliases and extensions, whether rom-weaver can probe, extract, or create it, and the `--codec` values each output accepts. It covers the specialized disc and ROM containers this page leaves out.
