# Trim a ROM from the CLI

Trimming removes unused filler bytes (padding) at the end of a cartridge ROM (such as GBA, DS, or 3DS) to shrink the file size. Use `rom-weaver trim` to preview the space savings, write a trimmed copy, or pad a trimmed file back out again.

<!-- START doctoc -->
## Table of contents

- [See what would change](#see-what-would-change)
- [Write a trimmed copy](#write-a-trimmed-copy)
- [Choose the output format](#choose-the-output-format)
- [Make the trim reversible](#make-the-trim-reversible)
- [Put the padding back](#put-the-padding-back)
- [Trim files inside an archive](#trim-files-inside-an-archive)
- [Look up what is supported](#look-up-what-is-supported)

<!-- END doctoc -->

## See what would change

`-n`/`--dry-run` shows how much space would be saved without writing a file:

```bash
rom-weaver trim --input game.nds --dry-run
```

## Write a trimmed copy

```bash
rom-weaver trim --input game.nds --output game-trimmed.nds
```

`--extension` names the copy from the input instead. It cannot be combined with `--output` or `--in-place`:

```bash
rom-weaver trim --input game.nds --extension trimmed.nds
```

This writes `game.trimmed.nds`. In an extension, `{ext}` stands for the original file extension, so `--extension trim.{ext}` keeps each file's own type.

To trim a whole folder, pass the folder path:

```bash
rom-weaver trim --input roms
```

You can run this again after adding new ROMs. Copies from earlier runs are kept, and only missing ones are written. Add `--force` to rewrite every copy. [Trim a folder](../reference/cli.md#trim-a-folder) lists the exact rules.

GameCube and Wii discs cannot be trimmed—use `rom-weaver compress` to shrink them to RVZ instead (`rom-weaver compress --input game.iso --output game.rvz`). Folder runs skip unsupported files, including GameCube/Wii discs and standard disc ISOs such as PS2. See [Trim](../reference/cli.md#trim) and [exit codes](../reference/cli.md#exit-codes) for exact rules.

## Choose the output format

The output filename decides the format. For example, ending with `.zip` puts the trimmed `game.nds` inside a ZIP archive:

```bash
rom-weaver trim --input game.nds --output game.zip
```

Use `.zip` or `.7z` for any input, `.z3ds` for a 3DS ROM, or `.xiso` for an Xbox disc. Any other filename, such as `game-trimmed.nds`, writes the trimmed ROM directly. [Trim](../reference/cli.md#trim) lists every output option.

An existing output file is kept unless you pass `--force`. `--dry-run` checks the same rules without writing anything.

`--in-place` overwrites the original file. Use it instead of passing the original file or a shortcut/link to it as `--output`. Keep a backup copy first, because a trimmed ROM may not match what a patch expects.

Add `-v` to print every file written. Warnings and errors always appear.

## Make the trim reversible

For NDS-family, GBA, and 3DS ROMs, add `--revert-marker` so `--revert` can restore the original size later. Xbox disc (XISO) trimming does not support this option:

```bash
rom-weaver trim --input game.gba --output game-trimmed.gba --revert-marker
```

`--revert-marker` saves a small tag at the end of the file recording the original size and filler byte so `--revert` can pad it back later. Keep a backup of the original if you need a guaranteed exact copy, especially for NDS files where the trimmed area might contain non-uniform bytes. `--revert-marker` cannot be combined with `--revert`.

## Put the padding back

```bash
rom-weaver trim --input game-trimmed.gba --output game.gba --revert
```

`--revert` works for NDS, GBA, and 3DS (not XISO). Without a tag from `--revert-marker`, the restored padding is guessed and may not match the original file byte for byte.

## Trim files inside an archive

`trim` opens archives automatically and trims supported ROMs inside:

```bash
rom-weaver trim --input games.zip
```

`rom-weaver` inspects archives automatically and only extracts and trims supported ROMs (skipping GameCube/Wii discs and other unsupported files).

Each trimmed ROM is written beside the archive using its original filename and the trim extension. `--output` requires an archive with only one supported ROM, and conflicting output names are rejected before anything is written.

Add `--no-filter` to also check files inside the archive whose extensions do not look like ROMs (such as `.dat` files); GameCube and Wii discs are still skipped.

`--in-place` rebuilds the archive with the trimmed ROM while keeping its other files. The original archive is replaced only after the new one finishes, or left untouched if the ROM is already trimmed.

## Look up what is supported

[Trim support](../reference/formats.md#trim-support) lists every supported format and flag alias. For whether to trim at all, see [Choosing a compression format](../explanation/compression-formats.md).
