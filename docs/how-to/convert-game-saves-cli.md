# Convert game saves with the CLI

Use `save convert` to write a save in the file format or size that another emulator or a flashcart expects. It works for any game on the supported systems and never changes the source file.

The [conversion reference](../reference/save-editor.md#save-conversion) lists every format and what each one accepts.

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

Write the raw save that a flashcart or another emulator reads:

```bash
rom-weaver save convert game.dsv --format raw -o game.sav
```

Convert it back:

```bash
rom-weaver save convert game.sav --format dsv -o game.dsv
```

To get the original `.dsv` back byte for byte, take its footer from the original file:

```bash
rom-weaver save convert game.sav --format dsv --template original.dsv -o restored.dsv
```

## Join and split Nintendo 64 saves

Join one game's separate files into the save that the Mupen64Plus-Next core of RetroArch reads:

```bash
rom-weaver save convert game.eep game.mpk --format n64-srm -o game.srm
```

Split it again into a folder:

```bash
rom-weaver save convert game.srm --format n64-files -o saves/
```

Flashcarts store SRAM and FlashRAM in the other byte order and use one file per Controller Pak. Add `--swap-words` in both directions, and `--split-paks` when you split:

```bash
rom-weaver save convert game.sra --format n64-srm --swap-words -o game.srm
rom-weaver save convert game.srm --format n64-files --swap-words --split-paks -o flashcart/
```

## Convert a GameShark SP save

Take the raw save out of an `.sps`:

```bash
rom-weaver save convert game.sps --format raw -o game.sav
```

A new `.sps` names its game, so it needs the ROM:

```bash
rom-weaver save convert game.sav --format sps --rom game.gba -o game.sps
```

## Convert PlayStation saves and memory cards

Split a card into one file for each save. The output folder is created if it does not exist:

```bash
rom-weaver save convert card.mcr --format mcs -o saves/
rom-weaver save convert Mcd001.ps2 --format psu -o saves/
```

Add a PlayStation 2 export to a card you already use. The source card stays unchanged:

```bash
rom-weaver save convert game.max --format ps2 --template Mcd001.ps2 -o Mcd002.ps2
```

Without `--template`, the save goes onto a new, formatted card.

## Convert GameCube saves

Write each save of a raw memory card as a `.gci`:

```bash
rom-weaver save convert MemoryCardA.USA.raw --format gci -o saves/
```

A GameShark `.gcs` or a MaxDrive `.sav` becomes one `.gci`:

```bash
rom-weaver save convert game.gcs --format gci -o game.gci
```

## Make a RetroArch save

Name the system, and `save convert` writes the file its RetroArch core reads:

```bash
rom-weaver save convert game.duc --format retroarch --system nds -o game.sav
```

For a Genesis game, add the ROM so that the save's byte layout is checked:

```bash
rom-weaver save convert game.sav --format retroarch --system genesis --rom game.md -o game.srm
```

## Write an edited save in another format

`save set` keeps the source's format. Convert the edited copy afterward:

```bash
rom-weaver save set game.dsv trainer.money=5000 -o edited.dsv
rom-weaver save convert edited.dsv --format raw -o edited.sav
```

## Pad or trim a save

Set the size that the flashcart expects. Padding uses `ff` bytes unless `--fill` names another byte:

```bash
rom-weaver save convert game.sav --format raw --size 128K -o padded.sav
```

A smaller size only removes unused space. If the bytes past the new size hold data, the command stops with `save_convert_data_loss`. Check the size first. Add `--truncate` only to drop data that you know is extra, such as a clock record that an emulator adds.

## Check the converted save

Preview the output files without writing them:

```bash
rom-weaver save convert game.srm --format n64-files -o preview/ --dry-run
```

Keep the original save. Load the converted file in the target emulator or flashcart and check your progress before you replace anything.

For browser steps, use [Convert game saves in the browser](convert-game-saves-browser.md).
