# How to edit Nintendo 64 saves online

Edit a Nintendo 64 cartridge save or Controller Pak note with rom-weaver's [Save Editor](https://rom-weaver.com/rom-save-editor). Download an edited copy with its checksums repaired.

The editor runs in your browser and leaves your original save unchanged.

<!-- START doctoc -->
## Table of contents

- [Which games work?](#which-games-work)
- [Save files and sizes](#save-files-and-sizes)
- [What do you need?](#what-do-you-need)
- [Edit the save](#edit-the-save)
- [Create a fresh save](#create-a-fresh-save)
- [Byte order and combined saves](#byte-order-and-combined-saves)
- [Troubleshooting](#troubleshooting)
- [Test the edited save](#test-the-edited-save)
- [Related](#related)

<!-- END doctoc -->

## Which games work?

The editor opens 31 Nintendo 64 titles, including:

- The Legend of Zelda: Ocarina of Time and Majora's Mask
- Super Mario 64, Paper Mario, and Mario Kart 64
- Banjo-Kazooie and Banjo-Tooie
- GoldenEye 007 and Perfect Dark
- Donkey Kong 64
- Ogre Battle 64: Person of Lordly Caliber
- Lylat Wars / Star Fox 64
- Super Smash Bros
- Mario Party and Mario Party 2
- Bomberman 64, Castlevania, Diddy Kong Racing, F-Zero X, Gex 64, Kirby 64, Pokémon Snap, Rayman 2, Yoshi's Story, and others

[Games by platform](../reference/save-editor.md#nintendo-64) lists every supported title, its profiles, and whether it opens automatically. Each game exposes only its listed fields; the [schema catalog](../../data/save-schemas/README.md) has the exact scope.

## Save files and sizes

Nintendo 64 saves use several storage types:

- EEPROM cartridge saves: `.eep` files, usually 512 bytes or 2 KiB. Early games such as Super Mario 64 and GoldenEye 007 use 512 bytes, or a copy padded to 2 KiB.
- SRAM cartridge saves: `.sra` files, usually 32 KiB. Ocarina of Time and Super Smash Bros use 32 KiB.
- FlashRAM cartridge saves: `.fla` files, usually 128 KiB. Majora's Mask, Paper Mario, and Pokémon Snap use 128 KiB.
- Controller Pak saves: `.mpk` files. A single pak is 32 KiB. A Mupen64Plus `.mpk` set is 128 KiB and holds four 32 KiB paks. A DexDrive `.n64` file has a 4,160-byte header and holds one pak or four.
- Combined Mupen64Plus saves: a `.srm` file of 296,960 bytes holding EEPROM (0x800), four Controller Paks, SRAM (0x8000), and FlashRAM (0x20000).

The editor edits only the game's own window in a combined save or its own note in a Controller Pak. Every other byte stays unchanged.

## What do you need?

- The game's battery save, such as `.eep`, `.sra`, or `.fla`, or a Controller Pak `.mpk` or DexDrive `.n64` file.
- For a game with a Controller Pak profile, a pak that contains that game's note. A pak without the note, or with more notes than the game's slots allow, is rejected.
- A libretro Mupen64Plus-Next `.srm` also opens. Export a battery save instead of an emulator save state; save states are not supported.

## Edit the save

To open a save from the built-in Emulator, or to pick the game before you add the file, see [Other ways to open a save](edit-game-saves.md#other-ways-to-open-a-save).

1. Open [Save Editor](https://rom-weaver.com/rom-save-editor).
2. Add the save file. Majora's Mask, Blast Corps, Castlevania, Gex 64, Kirby 64, Ogre Battle 64, Perfect Dark, Rayman 2, and several other titles open automatically. Super Mario 64, Paper Mario, Ocarina of Time, Banjo-Kazooie, Banjo-Tooie, GoldenEye 007, Donkey Kong 64, Mario Kart 64, and others ask you to choose a profile.
3. When recognition asks, select **Choose game profile**, pick the game and slot or storage profile, then select **Open profile**.
4. Check the integrity result and any warnings. Invalid checksums block editing.
5. Use **Find a property** to find a field, change it, then select **Preview changes**.
6. Select **Write edited copy**. If the file did not save, select **Download edited copy**.

Where a game stores a checksum, the editor verifies it on load and repairs it in the edited copy. Your original save stays unchanged.

## Create a fresh save

[Create game saves in the browser](create-game-saves-browser.md) generates fresh saves for these Nintendo 64 games:

- Super Mario 64 (Mario A)
- Mario Kart 64
- GoldenEye 007 (File 1)

Every other Nintendo 64 profile needs a save made by the game as its template. In [Save Editor](https://rom-weaver.com/rom-save-editor), open **Find & browse** and select the game card or its **File 1** button, edit the values, and download the result.

## Byte order and combined saves

Nintendo 64 EEPROM and Controller Pak saves open only in the console's big-endian byte order. The editor reads some 32 KiB SRAM files and Majora's Mask's 128 KiB FlashRAM in either 32-bit word order, and an edit keeps the file's order. Ocarina of Time needs canonical big-endian 32 KiB SRAM. Super Mario 64, Paper Mario, and both Mario Party games reject byte-swapped files.

A combined Mupen64Plus `.srm` stores its SRAM and FlashRAM in either byte order. If a game does not find its save after conversion, change the byte order or split the combined file with [Convert save](https://rom-weaver.com/convert-save):

1. Add all separate save files of one game together, or add the combined `.srm`.
2. For separate files, choose **Mupen64Plus combined save (.srm)**. For a combined file, choose **Separate Nintendo 64 files**.
3. Turn on **Swap byte order between flashcart and emulator** when the files come from a flashcart or a cartridge dump. For a flashcart, also turn on **Write one file per Controller Pak**.
4. Select **Convert**.

[Convert Nintendo 64 saves](convert-game-saves-browser.md#convert-nintendo-64-saves) walks through the same conversion.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| **The game could not be identified.** | Select **Choose game profile** and pick the game, slot, and storage. A save that is still unsupported stays unsupported. |
| A byte-swapped save is rejected | Use the canonical big-endian order required by that game. Convert can swap word order; Ocarina of Time, Super Mario 64, Paper Mario, and the Mario Party games need canonical order. |
| A Controller Pak is rejected | The pak has no note for that game, has several matching notes, or has more notes than the game's slots. Use the pak that holds the game's save. |
| A DexDrive `.n64` file opens the ROM flow | `.n64` is also a Nintendo 64 ROM extension. Select **Saves** before adding it in Convert, or use the Save Editor's save drop zone directly. In the Emulator, rename the DexDrive file to `.mpk` first. |
| A combined `.srm` does not show the game's progress | Check the byte order and that the game's device window is present. Split or swap it with [Convert save](#byte-order-and-combined-saves). |
| Integrity checks fail | Restore a known-good backup. The editor does not repair damaged sections. |

## Test the edited save

Load the copy in your emulator, or select **Choose ROM and test** to play it in the browser Emulator. [Test the edited copy](edit-game-saves.md#test-the-edited-copy) covers both. For a DexDrive `.n64`, rename it to `.mpk` before dropping it on the Emulator.

## Related

- [How to use the online game save editor](edit-game-saves.md): recognition, safety checks, and backups for every supported game.
- [Edit Zelda saves](edit-zelda-saves-browser.md) and [edit Mario saves](edit-mario-saves-browser.md): Ocarina of Time, Majora's Mask, Super Mario 64, Paper Mario, and Mario Kart 64.
- [Convert game saves](convert-game-saves-browser.md): join, split, or swap byte order for Nintendo 64 saves.
- [Create game saves in the browser](create-game-saves-browser.md): fresh Nintendo 64 saves.
- [Save Editor support](../reference/save-editor.md#nintendo-64): all 31 titles, profiles, and integrity rules.
- [Edit a game save from the CLI](cli-save.md): the same edits from a terminal.
