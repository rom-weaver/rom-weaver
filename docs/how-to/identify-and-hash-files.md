# Identify and hash ROMs from the CLI

Find out which game a ROM file is (even if it was renamed), check its format and header details, or calculate its checksum (digital fingerprint).

<!-- START doctoc -->
## Table of contents

- [Identify a ROM title](#identify-a-rom-title)
- [Identify from a checksum](#identify-from-a-checksum)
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
- [Install the identify database (source builds only)](#install-the-identify-database-source-builds-only)
- [Install an optional system group (source builds only)](#install-an-optional-system-group-source-builds-only)
- [Related](#related)

<!-- END doctoc -->

## Identify a ROM title

```bash
rom-weaver identify --input game.nes
```

The command looks up the ROM against its built-in game database. It also checks common variants, such as ROMs with copier headers (extra bytes added by older backup devices), trimmed padding, or swapped N64 byte orders.

Point it at an archive to identify the ROM inside:

```bash
rom-weaver identify --input games.zip
```

Use `--select` when the archive holds more than one game.

Use a local database pack file (`.pack`) instead of the built-in data:

```bash
rom-weaver identify --input game.iso --database playstation.pack
```

Repeat `--database` to search more than one `.pack` file.

## Identify from a checksum

When you have a checksum (digital fingerprint) but not the file, pass it with `--hash`:

```bash
rom-weaver identify --hash ABCD1234
```

The length tells `rom-weaver` which hash type it is: CRC32, MD5, SHA-1, or SHA-256. If you also know the file's exact size in bytes, add `--size BYTES` to narrow the matches.

## Force a system

Search one system's database only, by system name or short alias:

```bash
rom-weaver identify --input dump.bin --system psx
```

Use this when auto-detection picks the wrong platform, or when a headerless file detects nothing. Run `rom-weaver database list` to print accepted system names.

## Find a game by name

Search one system's database for a title without needing the ROM file:

```bash
rom-weaver identify --system snes --name "super mario world"
```

`--name` needs a database to search, so pass `--system`, `--database`, or `--title-index`. Matching ignores case, punctuation, and accents, and every word in your search must match. You can also include alternate titles or dump tags such as `verified` (which matches `[!]` verified good dumps) or region names:

```bash
rom-weaver identify --system snes --name "zelda verified"
```

Show more than the default 50 results with `--limit`:

```bash
rom-weaver identify --system snes --name zelda --limit 200
```

## Check a folder of ROMs

See which files in a collection match a known dump:

```bash
rom-weaver audit roms/snes
```

Each file is listed as `matched`, `bad dump`, `ambiguous`, or `unknown`. Files that match a dump also show its name or names. Folders inside it are included.

Preview the dump names as new file names, then apply them:

```bash
rom-weaver audit roms/snes --rename --dry-run
rom-weaver audit roms/snes --rename
```

Only `matched` files are renamed. If a name is already taken, the command lists the files involved and renames nothing. Move the extra copies away, then run it again.

Save files keep their names. If your emulator finds saves by the ROM's name, rename them to match. The [`audit` reference](../reference/cli.md#audit) covers discs, archives, and the JSON result.

## Make a RetroArch playlist

Write an `.lpl` playlist that lists each ROM under its recognized game title (you can pass files directly as positional arguments or with `-i`):

```bash
rom-weaver playlist roms/snes/*.sfc -o "Nintendo - Super Nintendo Entertainment System.lpl" --path-prefix /storage/roms/snes
```

Use `--path-prefix` when copying the playlist to another device (such as a handheld or Steam Deck) so each entry uses the ROM folder path on that device; without it, each entry points to the file on this computer. RetroArch reads the playlist's system name from the `.lpl` filename you pass to `-o` (and sets `db_name` inside the file to match unless you override it with `--db-name`). The [`.lpl` playlist flags](../reference/cli.md#retroarch-playlists) cover `--db-name` and the rest. Copy the finished `.lpl` file into RetroArch's playlists folder.

If Identify cannot recognize a file, the command lists it with the reason and writes nothing. Leave that file out, or add `--allow-unidentified` to list it under its file name.

## Inspect a file

```bash
rom-weaver probe --input game.iso
```

`probe` reports the detected format, platform, and copier header (extra metadata bytes older backup devices added to cartridge dumps). For a cartridge ROM, it also shows [header fields](../reference/cli.md#header-fields) such as title, region, save type, and internal checksum. You can also run this command as `rom-weaver inspect`.

Point it at an archive and it looks inside:

```bash
rom-weaver probe --input games.zip
```

Use `--select` to pick one file by exact name, folder, or glob pattern. Add `--no-extract` to inspect the archive file itself.

## Hash a file

```bash
rom-weaver checksum --input game.sfc --algo sha256
```

`--algo` can be repeated or comma-separated, so one read calculates several hashes at once:

```bash
rom-weaver checksum --input game.sfc --algo crc32,md5,sha1
```

## Hash the ROM inside an archive

```bash
rom-weaver checksum --input game.zip --select 'game*.sfc' --algo crc32
```

This hashes the ROM's own bytes inside the archive rather than the `.zip` wrapper, which is the checksum patch authors usually list.

## Compare a RetroAchievements hash

A RetroAchievements (RA) hash and an MD5 hash are both 32 characters long, but they hash different bytes. The RA hash follows each console's RetroAchievements rule (which often skips the ROM header), while MD5 hashes the entire file. Compare a hash from RetroAchievements against the RA hash, and compare a hash from a dump database against MD5.

Add `--digest` to print only the hash string (useful for copying or scripts), then print both values:

```bash
rom-weaver checksum --input hello-world.nes --algo ra --digest
rom-weaver checksum --input hello-world.nes --algo md5 --digest
```

For `hello-world.nes` from [the first CLI tutorial](../tutorials/cli-first-weave.md#practice-patch-creation-and-weaves), the RA hash is `1382ef83648c8d89a6ce7d2260657824`, while the MD5 is `df0e55e0f744b2d9734ef90e4454aa8f`. They differ because the RA hash skips the 16-byte NES header. An MD5 mismatch against a RetroAchievements hash does not mean your ROM is wrong.

`rom-weaver identify --hash` treats any 32-character value as an MD5, so use MD5 there rather than the RA hash. The [checksum support reference](../reference/formats.md#checksum-support) explains when a file has no RA hash (such as a byte range or streamed disc image).

## Hash part of a file

Use `--start` and `--length` to hash a specific byte range. For example, hash 1,024 bytes starting after a 512-byte copier header:

```bash
rom-weaver checksum --input game.smc --start 512 --length 1024 --algo sha256
```

Use the same range when comparing against an expected checksum, because a range checksum does not match the whole file.

## Read from a pipeline

`identify`, `probe`, and `checksum` accept `-` as `--input` so they can read piped data from stdin:

```bash
curl -sL https://example.com/game.gba | rom-weaver checksum --input - --algo sha256
xz -dc game.iso.xz | rom-weaver probe --input - --json
```

## Get machine-readable output

Add `--json` to any command to get one JSON result document:

```bash
rom-weaver probe --input game.sfc --json | jq
```

JSON mode disables interactive prompts so scripts never stall. Use `--jsonl` when a script needs live progress events as JSON lines.

## Install the identify database (source builds only)

Prebuilt release binaries already include the full identify database and all optional system groups, so there is nothing to install. Only source builds (such as `cargo install`) start without the database. Install the matching database with:

```bash
rom-weaver setup
```

Then run `identify` as usual; it finds the installed pack automatically:

```bash
rom-weaver identify --input game.bin
```

Check what is installed with `rom-weaver database list`. If Identify reports that a database is required for that system, the pack for that platform is missing—`identify` never downloads packs on its own. Run `rom-weaver setup`, or point `--database-dir` at an existing database folder.

## Install an optional system group (source builds only)

Prebuilt release binaries already include every optional group. With a source build, you can install `optional-arcade`, `optional-computers`, `optional-engines`, `optional-mobile`, or `optional-extended` (`optional-computers` adds supported home computer systems):

```bash
rom-weaver database install optional-computers
```

Use `--from ARCHIVE` to import a downloaded group archive without internet access.

## Related

- [CLI reference](../reference/cli.md): every flag, exit code, and the JSON contract.
- [Checksum support](../reference/formats.md#checksum-support): the algorithms `--algo` accepts.
- [Fix a checksum error](fix-checksum-errors.md): what to do when a hash does not match.
