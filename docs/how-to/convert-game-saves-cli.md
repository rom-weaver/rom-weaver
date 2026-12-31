# Convert game saves with the CLI

Use `save convert` to write a save in another format or size. It matches what another emulator or flashcart expects, and never changes the source file.

The [conversion reference](../reference/save-editor.md#save-conversion) lists every format and what each one accepts. For browser steps, use [Convert game saves in the browser](convert-game-saves-browser.md).

<!-- START doctoc -->
## Table of contents

- [Convert a DeSmuME save](#convert-a-desmume-save)
- [Join and split Nintendo 64 saves](#join-and-split-nintendo-64-saves)
- [Convert a GameShark SP save](#convert-a-gameshark-sp-save)
- [Convert PlayStation saves and memory cards](#convert-playstation-saves-and-memory-cards)
- [Convert GameCube saves](#convert-gamecube-saves)
- [Make a RetroArch save](#make-a-retroarch-save)
- [Write an edited save in another format](#write-an-edited-save-in-another-format)
- [Pad or trim a save](#pad-or-trim-a-save)
- [Check the converted save](#check-the-converted-save)

<!-- END doctoc -->

## Convert a DeSmuME save

Convert a DeSmuME `.dsv` save to a plain "raw" cartridge save (`.sav`) without DeSmuME's extra metadata tail, so a flashcart or another emulator can read it:

```bash
rom-weaver save convert game.dsv --format raw -o game.sav
```

Convert a raw `.sav` back to DeSmuME `.dsv`:

```bash
rom-weaver save convert game.sav --format dsv -o game.dsv
```

To restore the exact original `.dsv` byte for byte, copy the extra DeSmuME metadata tail from your original file with `--template`:

```bash
rom-weaver save convert game.sav --format dsv --template original.dsv -o restored.dsv
```

## Join and split Nintendo 64 saves

Join a game's separate cartridge save (`.eep`, `.sra`, or `.fla`) and Controller Pak memory card (`.mpk`) into one `.srm` file for RetroArch's Mupen64Plus-Next core:

```bash
rom-weaver save convert game.eep game.mpk --format n64-srm -o game.srm
```

Split a RetroArch `.srm` back into separate files inside a folder:

```bash
rom-weaver save convert game.srm --format n64-files -o saves/
```

Flashcarts (such as EverDrive) store SRAM (`.sra`) and FlashRAM (`.fla`) in a different byte order than emulators like Mupen64Plus or Project64, and use one file per Controller Pak. Add `--swap-words` in both directions to fix the byte order, and add `--split-paks` when splitting:

```bash
rom-weaver save convert game.sra --format n64-srm --swap-words -o game.srm
rom-weaver save convert game.srm --format n64-files --swap-words --split-paks -o flashcart/
```

## Convert a GameShark SP save

Extract the plain raw save out of a GameShark SP export (`.sps`) for Game Boy Advance:

```bash
rom-weaver save convert game.sps --format raw -o game.sav
```

A new `.sps` file stores the game's title in its header, so pass the matching GBA ROM with `--rom`:

```bash
rom-weaver save convert game.sav --format sps --rom game.gba -o game.sps
```

## Convert PlayStation saves and memory cards

Split a PlayStation 1 (`.mcr`, used by emulators like DuckStation) or PlayStation 2 (`.ps2`, used by PCSX2) memory card into one file per save (`.mcs` for PS1, `.psu` for PS2). Missing output folders are created automatically:

```bash
rom-weaver save convert card.mcr --format mcs -o saves/
rom-weaver save convert Mcd001.ps2 --format psu -o saves/
```

Add a PlayStation 2 single-save export (`.max` or `.psu`) to an existing `.ps2` memory card without changing the source card:

```bash
rom-weaver save convert game.max --format ps2 --template Mcd001.ps2 -o Mcd002.ps2
```

Without `--template`, the save is placed on a brand-new formatted memory card.

## Convert GameCube saves

Export each save on a Dolphin raw GameCube memory card (`.raw`) as its own `.gci` file:

```bash
rom-weaver save convert MemoryCardA.USA.raw --format gci -o saves/
```

Convert a GameShark `.gcs` or MaxDrive `.sav` single-game export into a `.gci` file for Dolphin:

```bash
rom-weaver save convert game.gcs --format gci -o game.gci
```

## Make a RetroArch save

Specify `--system`, and `save convert` writes the save file format that RetroArch's core expects:

```bash
rom-weaver save convert game.duc --format retroarch --system nds -o game.sav
```

For a Sega Genesis game, pass `--rom` so `rom-weaver` can match the ROM's save byte layout:

```bash
rom-weaver save convert game.sav --format retroarch --system genesis --rom game.md -o game.srm
```

## Write an edited save in another format

`save set` keeps the source file's format. Convert the edited copy afterward when you need a different format:

```bash
rom-weaver save set game.dsv trainer.money=5000 -o edited.dsv
rom-weaver save convert edited.dsv --format raw -o edited.sav
```

## Pad or trim a save

Resize a save to the exact size your flashcart expects. Growing a save pads it with empty `0xFF` filler bytes unless `--fill` sets a different byte:

```bash
rom-weaver save convert game.sav --format raw --size 128K -o padded.sav
```

Shrinking a save normally removes only unused space. The command refuses to shrink the file if that would cut off saved data. Check the size first, and add `--truncate` only to drop data you know is extra, such as an emulator's real-time clock (RTC) footer.

## Check the converted save

Preview the output files without writing anything:

```bash
rom-weaver save convert game.srm --format n64-files -o preview/ --dry-run
```

Keep the original save. Load the converted file in your target emulator or flashcart and check your progress before replacing anything.
