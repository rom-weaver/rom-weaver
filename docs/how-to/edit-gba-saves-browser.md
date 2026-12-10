# How to edit GBA saves online

Edit a Game Boy Advance save file with rom-weaver's [Save Editor](https://rom-weaver.com/rom-save-editor). It works on supported games, repairs their checksums, and downloads an edited copy. Files stay on your device.

<!-- START doctoc -->
## Table of contents

- [Which games work?](#which-games-work)
- [What do you need?](#what-do-you-need)
- [Edit the save](#edit-the-save)
- [Read an unsupported result](#read-an-unsupported-result)
- [Test the edited save](#test-the-edited-save)
- [Related](#related)

<!-- END doctoc -->

## Which games work?

The editor opens 24 Game Boy Advance games, including:

- Pokémon Ruby, Sapphire, Emerald, FireRed, and LeafGreen: [Edit Pokémon saves](edit-pokemon-saves-browser.md).
- Fire Emblem: The Blazing Blade, Golden Sun, Golden Sun: The Lost Age, and Advance Wars.
- Castlevania: Aria of Sorrow, Circle of the Moon, and Harmony of Dissonance.
- Sonic Advance 1 to 3, Wario Land 4, WarioWare, Inc.: Minigame Mania, and The Legend of Zelda: The Minish Cap.

[Games by platform](../reference/save-editor.md#game-boy-advance) lists all 24. Each game exposes only its listed fields, such as gold and the step count in Golden Sun. The [schema catalog](../../data/save-schemas/README.md) lists the fields for each game.

A GBA save that matches a supported size is not editable unless its game is in that list.

## What do you need?

- The game's battery save, usually a `.sav` file from mGBA, VisualBoyAdvance, or another emulator. An emulator save state does not work.
- A GameShark SP `.sps`, `.xps`, or `.gsv` export also opens; the edited copy keeps that wrapper.

## Edit the save

1. Open [Save Editor](https://rom-weaver.com/rom-save-editor).
2. Add the save file. Pokémon Emerald opens without a game choice. Ruby and Sapphire share a layout and ask which game, as do FireRed and LeafGreen.
3. For other games, select **Choose game profile**, pick the game and file slot, then select **Open profile**.
4. Check the integrity result. If checks block editing, restore a known-good backup.
5. Use **Find a property** to find a field, change it, then select **Preview changes**.
6. Select **Write edited copy**, then **Download edited copy**.

Your original file stays unchanged.

## Read an unsupported result

An unsupported result still lists the save's likely physical format, such as Flash 128 KiB or EEPROM 8 KiB. That guess comes from the file size and does not make the save editable. [Physical save formats](../reference/save-editor.md#physical-save-formats) lists the sizes.

## Test the edited save

Load the copy in your emulator, or select **Choose ROM and test** to play it in the browser. [Test the edited copy](edit-gen3-saves.md#test-the-edited-copy) covers both.

## Related

- [Edit a game save in the browser](edit-gen3-saves.md): recognition, safety checks, and backups for every supported game.
- [Save Editor support](../reference/save-editor.md): containers, recognition, and integrity rules.
- [Edit a game save from the CLI](cli-save.md): the same edits from a terminal.
