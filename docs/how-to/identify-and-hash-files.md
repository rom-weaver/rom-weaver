# Identify and hash ROMs from the CLI

Match a ROM to an exact dump name with `rom-weaver identify`, inspect file types with `probe`, and calculate hashes with `checksum`.

<!-- START doctoc -->
## Table of contents

- [Identify a ROM title](#identify-a-rom-title)
- [Identify from a checksum](#identify-from-a-checksum)
- [Install the default identify data](#install-the-default-identify-data)
- [Install an optional group](#install-an-optional-group)
- [Force a system](#force-a-system)
- [Find a game by name](#find-a-game-by-name)
- [Check a folder of ROMs](#check-a-folder-of-roms)
- [Make a RetroArch playlist](#make-a-retroarch-playlist)
- [Inspect a file](#inspect-a-file)
- [Hash a file](#hash-a-file)
- [Hash the ROM inside an archive](#hash-the-rom-inside-an-archive)
- [Compare a RetroAchievements hash](#compare-a-retroachievements-hash)
- [Hash part of a file](#hash-part-of-a-file)
- [Read from a pipeline](#read-from-a-pipeline)
- [Get machine-readable output](#get-machine-readable-output)
- [Related](#related)

<!-- END doctoc -->

## Identify a ROM title

```bash
rom-weaver identify --input game.nes
```

The command checks the packaged Libretro data and OpenGood fallback data. It also checks common header, trim, and byte-order variants.

Point it at an archive to identify the ROM inside:

```bash
rom-weaver identify --input games.zip
```

Use `--select` when the archive holds more than one candidate.

Use a locally built pack instead of the built-in data:

```bash
rom-weaver identify --input game.iso --database playstation.pack
```

Repeat `--database` to search more packs. `--database` accepts RWFP1 packs.

## Identify from a checksum

When you have a checksum but not the file, pass it with `--hash`:

```bash
rom-weaver identify --hash ABCD1234
```

The length sets the algorithm: CRC32, MD5, SHA-1, or SHA-256. If you also know the file's exact size, add `--size BYTES` to narrow the matches.

## Install the default identify data

Release binaries have the local database built in, optional groups included, so there is nothing to install. A source build such as `cargo install` has none. Install the database that matches the CLI release:

```bash
rom-weaver setup
```

Then identify as usual; the command finds the installed pack on its own:

```bash
rom-weaver identify --input game.bin
```

Check what is installed with `rom-weaver database list`. A `"condition": "database_required"` result means the detected platform's pack is missing, or none is available. `identify` never downloads a pack itself. Install the database with `rom-weaver setup`, or point `--database-dir` at an existing one.

## Install an optional group

Choose `optional-arcade`, `optional-computers`, `optional-engines`, `optional-mobile`, or `optional-extended`.

The `optional-computers` group contains the supported computer systems.

Release binaries already include these groups. With a source build, install one group:

```bash
rom-weaver database install-group optional-computers
```

Use `--from ARCHIVE` to import a downloaded group archive without network access.

## Force a system

Search one system's pack only, by canonical name or alias:

```bash
rom-weaver identify --input dump.bin --system psx
```

Use it when detection picks the wrong platform, or when a headerless dump detects nothing. `rom-weaver database list` prints the accepted names.

## Find a game by name

Search one system's pack for a title, without having the file:

```bash
rom-weaver identify --system snes --name "super mario world"
```

`--name` needs a pack to search, so give `--system` or `--database` with it. Matching ignores case, punctuation, and accents, and every word in the query must match. The search also reads the alternate names and the dump tags of each record. Dump tags are GoodTools codes, so give the code or its label: `--name "zelda verified"` keeps only the records tagged `!`.

Show more than the first 50 results:

```bash
rom-weaver identify --system snes --name zelda --limit 200
```

## Check a folder of ROMs

See which files in a collection match a known dump:

```bash
rom-weaver audit roms/snes
```

Each file is listed as `matched`, `bad dump`, `ambiguous`, or `unknown`, with its dump name. Folders inside it are included.

Preview the dump names as new file names, then apply them:

```bash
rom-weaver audit roms/snes --rename --dry-run
rom-weaver audit roms/snes --rename
```

Only `matched` files are renamed. If a name is already taken, the command lists the files involved and renames nothing. Move the extra copies away, then run it again.

Save files keep their names, so rename them to match if your emulator finds saves by the ROM's name. The [`audit` reference](../reference/cli.md#audit) covers discs, archives, and the JSON result.

## Make a RetroArch playlist

Write an `.lpl` playlist that lists each file under the name Identify finds:

```bash
rom-weaver playlist roms/snes/*.sfc -o "Nintendo - Super Nintendo Entertainment System.lpl" --path-prefix /storage/roms/snes
```

Add `--path-prefix` with the folder on the RetroArch device. Without it, each entry points at the file on this computer. The output file name is the database name by default. The [`.lpl` playlist flags](../reference/cli.md#retroarch-playlists) cover `--db-name` and the rest. Copy the playlist into RetroArch's playlists folder.

When Identify cannot name a file, the command lists it with the reason and writes nothing. Leave the file out, or add `--allow-unidentified` to list it under its file name.

## Inspect a file

```bash
rom-weaver probe --input game.iso
```

`probe` reports the detected format, platform, and copier header. For a cartridge ROM, it also shows the [header fields](../reference/cli.md#header-fields). These include title, region, save type, and checksum. The command also answers to `rom-weaver inspect`.

Point it at an archive and it looks inside:

```bash
rom-weaver probe --input games.zip
```

`--select` picks one member by exact name, folder, or glob. `--no-extract` treats the archive itself as the file to identify.

## Hash a file

```bash
rom-weaver checksum --input game.sfc --algo sha256
```

`--algo` is repeatable and comma-separable, so one read produces several hashes:

```bash
rom-weaver checksum --input game.sfc --algo crc32,md5,sha1
```

## Hash the ROM inside an archive

```bash
rom-weaver checksum --input game.zip --select 'game*.sfc' --algo crc32
```

This is the checksum a patch author usually means: the ROM's bytes, not the archive's.

## Compare a RetroAchievements hash

A RetroAchievements (RA) hash and an MD5 both have 32 hexadecimal characters, but they cover different bytes. The RA hash follows a rule for the detected platform, which can leave out a header. MD5 covers the whole file. Compare a hash from RetroAchievements with the RA hash, and compare a hash from a dump database with the MD5.

Print both values for one file:

```bash
rom-weaver checksum hello-world.nes --algo ra --digest
rom-weaver checksum hello-world.nes --algo md5 --digest
```

For `hello-world.nes`, the practice ROM from [the first CLI tutorial](../tutorials/cli-first-weave.md#practice-patch-creation-and-weaves), the RA hash is `1382ef83648c8d89a6ce7d2260657824`. The MD5 is `df0e55e0f744b2d9734ef90e4454aa8f`. They differ because the RA hash leaves out the 16-byte Nintendo Entertainment System (NES) header. An MD5 that differs from a RetroAchievements hash therefore does not show that the ROM differs.

`rom-weaver identify --hash` treats every 32-character value as an MD5. Look up the MD5 with it, not the RA hash. The [checksum support reference](../reference/formats.md#checksum-support) explains when a file has no RA hash, such as for a byte range or a streamed disc image.

## Hash part of a file

Use `--start` and `--length` to hash a byte range. For example, hash 1,024 bytes after a 512-byte copier header:

```bash
rom-weaver checksum game.smc --start 512 --length 1024 --algo sha256
```

Use the same range when comparing with an expected checksum. A range checksum does not describe the whole file.

## Read from a pipeline

`identify`, `probe`, and `checksum` accept `-` as the input. Thus, they can read stdin:

```bash
curl -sL https://example.com/game.gba | rom-weaver checksum --input - --algo sha256
xz -dc game.iso.xz | rom-weaver probe --input - --json
```

## Get machine-readable output

Add `--json` to a command for one complete JSON result document:

```bash
rom-weaver probe --input game.sfc --json | jq
```

JSON mode turns off interactive selection, so scripts never block on a prompt. Use `--jsonl` when a script needs progress and terminal events as JSON lines.

## Related

- [CLI reference](../reference/cli.md): every flag, exit code, and the JSON contract.
- [Checksum support](../reference/formats.md#checksum-support): the algorithms `--algo` accepts.
- [Fix a checksum error](fix-checksum-errors.md): what to do when a hash does not match.
