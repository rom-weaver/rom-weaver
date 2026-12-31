# Make an M3U playlist from the CLI

Build an `.m3u` playlist for a multi-disc game with `rom-weaver playlist`, so an emulator such as RetroArch can swap discs cleanly.

Without a terminal, see [Make an M3U playlist for multi-disc games](make-playlist-browser.md). For a RetroArch `.lpl` playlist of a system's games, see [Make a RetroArch playlist](identify-and-hash-files.md#make-a-retroarch-playlist).

<!-- START doctoc -->
## Table of contents

- [Write a playlist](#write-a-playlist)
- [Control the order](#control-the-order)
- [Put the game in a frontend's folder](#put-the-game-in-a-frontends-folder)
- [Bundle the discs in a ZIP](#bundle-the-discs-in-a-zip)
- [Rename the discs](#rename-the-discs)
- [Compress the discs](#compress-the-discs)
- [Write bare file names](#write-bare-file-names)

<!-- END doctoc -->

## Write a playlist

Repeat `--input` (or `-i`) for each disc, in any order:

```bash
rom-weaver playlist \
  -i 'Game (Disc 2).cue' -i 'Game (Disc 1).cue' \
  -o Game.m3u
```

The command sorts the discs by the number in names such as `Disc 1`, `(Disc 2)`, and `.disc02`, then writes one line per disc relative to the playlist. If a disc uses a `.cue` or `.gdi` sheet (a text file listing the disc's tracks), pass only that sheet file—its `.bin` track files are handled with it and will not be listed as separate discs.

Leave out `-o` to write the playlist beside the first disc. It takes the disc's name without the disc number, such as `Game.m3u`.

The command stops when the output already exists; add `--force` to replace it.

Most emulators name save files after the `.m3u` playlist. If you started playing from a single disc file directly, rename that save file to match the playlist name.

## Control the order

`--no-sort` lists the discs in the exact order you passed them:

```bash
rom-weaver playlist --no-sort -i disc-b.chd -i disc-a.chd -o Game.m3u
```

Files without a disc number are placed after numbered discs, in alphabetical name order.

## Put the game in a frontend's folder

Pass a folder as `--output`, and pick the `--layout` your frontend expects:

```bash
rom-weaver playlist \
  -i 'Game (Disc 1).cue' -i 'Game (Disc 2).cue' \
  -o roms/psx/ --layout folder
```

This creates missing folders, writes the playlist, and copies the discs and their track files into `roms/psx/Game/`. Use `folder` for MinUI and muOS, `m3u-folder` for ES-DE and RetroDECK, and the default `flat` for RetroArch and Batocera. The [CLI reference](../reference/cli.md#playlist) shows where each layout puts the files.

By default, a folder output copies the files. Add `--mode move` to move them instead, or `--mode hardlink` to share them on the same drive without using extra disk space. `--mode` only applies to folder outputs (and `--rename` in place, which moves files); a `.zip` output or `--compress` always copies files and rejects `--mode move` or `--mode hardlink`. The command stops before changing anything if any target file already exists.

## Bundle the discs in a ZIP

An `--output` ending in `.zip` packs the playlist, the discs, and the track files their sheets name, side by side:

```bash
rom-weaver playlist -i 'Game (Disc 1).cue' -i 'Game (Disc 2).cue' -o Game.zip
```

Unzip it into one folder and open the `.m3u`. Add `--codec store` to skip compression, which saves time for discs that are already compressed (such as `.chd` files).

When every disc has tracks with the same names, such as `track01.bin` beside each `.gdi`, add `--layout disc-folders`. This gives each disc its own folder inside the ZIP so discs with identical track filenames do not overwrite each other.

## Rename the discs

`--rename` names the discs `<game> (Disc N)` and updates each `.cue` file to point to the renamed tracks:

```bash
rom-weaver playlist --rename --name 'Final Fantasy VII' \
  -i ff7.disc01.cue -i ff7.disc02.cue -i ff7.disc03.cue \
  -o roms/psx/
```

A disc keeps the number already in its name, so `Disc 2` stays `Disc 2`. Discs without a number take the lowest free numbers. The playlist then lists discs by number, unless you pass `--no-sort`. The command stops if two discs have the same number.

The discs become `Final Fantasy VII (Disc 1).cue` and so on, with matching renamed track files. Without `--name`, the game name comes from the first disc's name. A `.zip` output leaves the original files alone. Without `-o`, `--rename` renames the discs where they are. To rename without a playlist, see [`rename`](../reference/cli.md#rename).

## Compress the discs

`--compress` compresses each disc while leaving the originals untouched. GameCube and Wii discs become RVZ; other discs become CHD. The playlist lists the compressed files:

```bash
rom-weaver playlist --compress --codec store \
  -i 'Game (Disc 1).cue' -i 'Game (Disc 2).cue' \
  -o Game.zip
```

The ZIP holds `Game.m3u`, `Game (Disc 1).chd`, and `Game (Disc 2).chd`, without needing separate `.bin` track files. Each file matches what `rom-weaver compress` writes with its default options.

`--codec store` keeps the ZIP from compressing the discs again. A disc that is already a `.chd` or `.rvz` is copied as it is. `--compress` works with a folder or `.zip` output.

## Write bare file names

`--flat` writes only each disc's file name (with no folder path), for a playlist saved in the same folder as the discs:

```bash
rom-weaver playlist --flat -i discs/a.chd -i discs/b.chd -o Game.m3u
```

Batocera hides a playlist's discs from its game list only when each line is a bare file name.

For every flag, see the [CLI reference](../reference/cli.md#playlist). To start from a multi-disc PlayStation 1 `.pbp` file, [extract it](work-with-archives.md#extract-an-archive) first.
