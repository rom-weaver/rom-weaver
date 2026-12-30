# How to edit Nintendo 64 saves online

Edit a Nintendo 64 save or Controller Pak (the N64 controller memory card) in your browser and download a copy with its built-in save checks updated. Your original file stays unchanged.

It works with 31 games, including Ocarina of Time, Super Mario 64, Banjo-Kazooie, and GoldenEye 007. [See which games work](#which-games-work).

You need the game's own in-game save file, such as `.eep`, `.sra`, `.fla`, `.mpk`, or `.srm`. An emulator save state does not work.

<!-- START doctoc -->
## Table of contents

- [Edit the save](#edit-the-save)
- [Troubleshooting](#troubleshooting)
- [Test the edited save](#test-the-edited-save)
- [Create a fresh save](#create-a-fresh-save)
- [Byte order and combined saves](#byte-order-and-combined-saves)
- [What do you need?](#what-do-you-need)
- [Which games work?](#which-games-work)
- [Save files and sizes](#save-files-and-sizes)
- [Related](#related)

<!-- END doctoc -->

## Edit the save

1. Open [Save Editor](https://rom-weaver.com/rom-save-editor) and add your save file. Played it in the Emulator here? [Open it from there](edit-game-saves.md#other-ways-to-open-a-save).
2. If the editor shows **Choose the game format**, select the button for your game. If it asks for a profile, select **Choose game profile**, pick your game, slot, or storage type from the **Choose a profile** list, then select **Open profile**.
3. Check the status badge on the file card (such as **Save data checks out** or **Valid with warnings**) and any warnings. If it says **Save data is damaged**, go back to a good backup.
4. Use **Find a property** to find a field, and change it.
5. Optionally select **Preview changes** to check your edit count, then select **Write edited copy**. Your browser downloads the `-edited` copy automatically where allowed, and the button changes to **Download edited copy** if you need to save it again.

The editor checks stored save checks when opening the file and updates them in the edited copy.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| **The game could not be identified.** | Select **Choose game profile**, pick the game, slot, and storage type from the **Choose a profile** list, then select **Open profile**. Unsupported games stay unsupported. |
| A byte-swapped save is rejected | Some saves from flashcarts or cartridge dumps store their bytes in reversed order instead of standard emulator byte order. Use [Convert save](#byte-order-and-combined-saves) with **Swap byte order between flashcart and emulator** turned on; Ocarina of Time, Super Mario 64, Paper Mario, and the Mario Party games require standard emulator byte order. |
| A Controller Pak is rejected | The Controller Pak has no save entry for that game, has several matching save entries, or has more save entries than the game's slots allow. Use the Controller Pak file that holds the game's save. |
| A DexDrive `.n64` file switches Convert to **ROMs and files** | `.n64` is also a Nintendo 64 ROM extension. Select **Saves** before adding it in Convert, or drop it directly on the Save Editor page. In the Emulator, rename the DexDrive file to `.mpk` first. |
| A combined `.srm` does not show the game's progress | Check the byte order and make sure the file includes that game's save section inside the combined `.srm`. Split or swap byte order with [Convert save](#byte-order-and-combined-saves). |
| Status badge says **Save data is damaged** | Restore a known-good backup. The editor does not repair damaged sections. |

## Test the edited save

Load the copy in your emulator, or select **Choose ROM and test** to play it in the browser Emulator. [Test the edited copy](edit-game-saves.md#test-the-edited-copy) covers both. For a DexDrive `.n64`, rename it to `.mpk` before dropping it on the Emulator.

## Create a fresh save

[Create game saves in the browser](create-game-saves-browser.md) creates brand-new saves for three Nintendo 64 games:

- Super Mario 64 (Mario A)
- Mario Kart 64
- GoldenEye 007 (File 1)

Every other Nintendo 64 profile needs a save made by the game. In [Save Editor](https://rom-weaver.com/rom-save-editor), open **Find & browse**, select **Super Mario 64 (EEPROM, Mario A)** or **Mario Kart 64** (or select **File 1** under **GoldenEye 007 (EEPROM)**), edit the fields you want, and select **Write edited copy**.

## Byte order and combined saves

Nintendo 64 EEPROM and Controller Pak saves open only in standard emulator byte order. Some 32 KiB SRAM files and Majora's Mask FlashRAM saves open in either standard or reversed flashcart byte order, and edits keep that order. Ocarina of Time, Super Mario 64, Paper Mario, and both Mario Party games reject saves with reversed byte order.

A combined Mupen64Plus `.srm` stores its SRAM and FlashRAM in either byte order. Use [Convert save](https://rom-weaver.com/convert-save) to fix byte order or convert between separate files and a combined `.srm`:

1. Open [Convert save](https://rom-weaver.com/convert-save).
2. To swap byte order on a single `.sra` or `.fla` file, add the file and leave **Save format** set to **Raw save**.
3. To join separate save files into one combined save, add all separate save files of one game together (**Mupen64Plus combined save (.srm)** is already selected).
4. To split a combined `.srm` into separate files, add the `.srm` (**Separate Nintendo 64 files** is already selected).
5. Turn on **Swap byte order between flashcart and emulator** when converting files from a flashcart or cartridge dump. When splitting for a flashcart, also turn on **Write one file per Controller Pak**.
6. Select **Convert**. When splitting a combined `.srm`, unzip the downloaded ZIP to get the separate files.

[Convert Nintendo 64 saves](convert-game-saves-browser.md#convert-nintendo-64-saves) covers the same conversion.

## What do you need?

- The game's in-game save file, such as `.eep`, `.sra`, or `.fla`, or a Controller Pak `.mpk` or DexDrive `.n64` file.
- For a game with a Controller Pak profile, a pak that contains that game's save entry. A pak without the save entry, or with more save entries than the game's slots allow, is rejected.
- A libretro Mupen64Plus-Next `.srm` also opens. Export an in-game save instead of an emulator save state; save states are not supported.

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

[Games by platform](../reference/save-editor.md#nintendo-64) lists every supported title, its profiles, and whether it opens automatically. Each game edits only its listed fields; the [supported fields list](../../data/save-schemas/README.md) has the exact scope.

Majora's Mask, Blast Corps, Castlevania, Gex 64, Kirby 64, Ogre Battle 64, Perfect Dark, Rayman 2, and several other titles open automatically. Super Mario 64, Paper Mario, Ocarina of Time, Banjo-Kazooie, Banjo-Tooie, GoldenEye 007, Donkey Kong 64, Mario Kart 64, and others ask you to choose a profile.

## Save files and sizes

Nintendo 64 saves use several storage types:

- EEPROM cartridge saves: `.eep` files, usually 512 bytes or 2 KiB. Early games such as Super Mario 64 and GoldenEye 007 use 512 bytes, or a copy padded to 2 KiB.
- SRAM cartridge saves: `.sra` files, usually 32 KiB. Ocarina of Time and Super Smash Bros use 32 KiB.
- FlashRAM cartridge saves: `.fla` files, usually 128 KiB. Majora's Mask, Paper Mario, and Pokémon Snap use 128 KiB.
- Controller Pak saves: `.mpk` files (32 KiB for one pak, or 128 KiB for a Mupen64Plus set of four paks) or DexDrive `.n64` files.
- Combined Mupen64Plus saves: a `.srm` file of 296,960 bytes holding EEPROM (2 KiB), four Controller Paks, SRAM (32 KiB), and FlashRAM (128 KiB).

The editor changes only the game's own save section in a combined save or its own save entry in a Controller Pak. Every other byte stays unchanged. See [Physical save formats](../reference/save-editor.md#physical-save-formats) for exact details.

## Related

- [How to use the online game save editor](edit-game-saves.md): recognition, safety checks, and backups for every supported game.
- [Edit Zelda saves](edit-zelda-saves-browser.md) and [edit Mario saves](edit-mario-saves-browser.md): Ocarina of Time, Majora's Mask, Super Mario 64, Paper Mario, and Mario Kart 64.
- [Convert game saves](convert-game-saves-browser.md): join, split, or swap byte order for Nintendo 64 saves.
- [Create game saves in the browser](create-game-saves-browser.md): fresh Nintendo 64 saves.
- [Save Editor support](../reference/save-editor.md#nintendo-64): all 31 titles, profiles, and integrity rules.
- [Edit a game save from the CLI](cli-save.md): the same edits from a terminal.
