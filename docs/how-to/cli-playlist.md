# Make an M3U playlist from the CLI

Build an `.m3u` playlist for a multi-disc game with `rom-weaver playlist`, so an emulator such as RetroArch can change discs.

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

Repeat `--input` for each disc, in any order:

```bash
rom-weaver playlist \
  -i 'Game (Disc 2).cue' -i 'Game (Disc 1).cue' \
  -o Game.m3u
```

The command orders the discs by the number in names such as `Disc 1`, `(Disc 2)`, and `.disc02`, then writes one line per disc. Each line is the disc's path relative to the playlist. Track files that a given `.cue` or `.gdi` names are not listed as discs of their own.

Leave out `-o` to write the playlist beside the first disc. It takes the disc's name without the disc number, such as `Game.m3u`.

It stops when the output already exists; add `--force` to replace it.

Most emulators name save files after the playlist. Saves made while playing one disc directly keep that disc's name, so rename them to match the playlist.

## Control the order

`--no-sort` lists the discs exactly as given:

```bash
rom-weaver playlist --no-sort -i disc-b.chd -i disc-a.chd -o Game.m3u
```

Names without a disc number follow the numbered ones, in name order.

## Put the game in a frontend's folder

Give a folder as `--output`, and pick the `--layout` your frontend expects:

```bash
rom-weaver playlist \
  -i 'Game (Disc 1).cue' -i 'Game (Disc 2).cue' \
  -o roms/psx/ --layout folder
```

This writes the playlist and copies the discs and their track files into `roms/psx/Game/`; add `--mode move` to move them instead. It also makes any missing folder. Use `folder` for MinUI and muOS, `m3u-folder` for ES-DE and RetroDECK, and the default `flat` for RetroArch and Batocera. The [CLI reference](../reference/cli.md#playlist) shows where each layout puts the files.

`--mode hardlink` gives each file a second name without copying its data. `--mode` needs a folder output, a ZIP output (which only copies), or `--rename`. The command stops before changing anything when a file it would write already exists.

## Bundle the discs in a ZIP

An `--output` ending in `.zip` holds the playlist, the discs, and the track files their sheets name, side by side:

```bash
rom-weaver playlist -i 'Game (Disc 1).cue' -i 'Game (Disc 2).cue' -o Game.zip
```

Unzip it into one folder and open the `.m3u`. Add `--codec store` to skip compression. It saves time for discs that are already compressed, such as `.chd` files.

When every disc has tracks with the same names, such as `track01.bin` beside each `.gdi`, add `--layout disc-folders`. Each disc then gets its own folder in the ZIP.

## Rename the discs

`--rename` names the discs `<game> (Disc N)`, and their track files to match:

```bash
rom-weaver playlist --rename --name 'Final Fantasy VII' \
  -i ff7.disc01.cue -i ff7.disc02.cue -i ff7.disc03.cue \
  -o roms/psx/
```

A disc keeps the number in its name, so `Disc 2` stays `Disc 2`. Discs without a number take the lowest free numbers. The playlist then lists discs by number, unless you pass `--no-sort`. The command stops when two discs have the same number.

The discs become `Final Fantasy VII (Disc 1).cue` and so on. Each `.cue` names its renamed track files. Without `--name`, the game name comes from the first disc's name. A `.zip` output leaves the original files alone. Without `-o`, `--rename` renames the discs where they are. To rename without a playlist, see [`rename`](../reference/cli.md#rename).

## Compress the discs

`--compress` compresses each disc and leaves the originals. GameCube and Wii discs become RVZ; other discs become CHD. The playlist lists the compressed files:

```bash
rom-weaver playlist --compress --codec store \
  -i 'Game (Disc 1).cue' -i 'Game (Disc 2).cue' \
  -o Game.zip
```

The ZIP holds `Game.m3u`, `Game (Disc 1).chd`, and `Game (Disc 2).chd`, without the track files. Each file is the one `rom-weaver compress` writes for that disc with its default options.

`--codec store` keeps the ZIP from compressing the discs again. A disc that is already a `.chd` or `.rvz` is copied as it is. `--compress` works with a folder or `.zip` output.

## Write bare file names

`--flat` writes each disc's file name alone, for a playlist you will save in the same folder as the discs:

```bash
rom-weaver playlist --flat -i discs/a.chd -i discs/b.chd -o Game.m3u
```

Batocera hides a playlist's discs from its game list only when each line is a bare file name.

For every flag, see [CLI reference](../reference/cli.md#playlist). To start from a multi-disc PBP, [extract it](work-with-archives.md#extract-an-archive) first.
