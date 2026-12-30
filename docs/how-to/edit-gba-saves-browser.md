# How to edit Game Boy Advance (GBA) saves online

Edit a Game Boy Advance save in your browser and download a copy with its checksums repaired. Files stay on your device.

It works with 38 games, including Pokémon, Fire Emblem, Golden Sun, Metroid, and Mega Man Battle Network. [See which games work](#which-games-work).

You need the game's own save file, usually `.sav` from mGBA, VisualBoyAdvance, or another emulator. An emulator save state does not work.

<!-- START doctoc -->
## Table of contents

- [Edit the save](#edit-the-save)
- [Read an unsupported result](#read-an-unsupported-result)
- [Test the edited save](#test-the-edited-save)
- [What do you need?](#what-do-you-need)
- [Which games work?](#which-games-work)
- [Related](#related)

<!-- END doctoc -->

## Edit the save

1. Open [Save Editor](https://rom-weaver.com/rom-save-editor) and add the save file. Played it in the Emulator here? [Open it from there](edit-game-saves.md#other-ways-to-open-a-save).
2. If it asks, select **Choose game profile**, pick the game and file slot, then select **Open profile**. Ruby and Sapphire share a layout and ask which game, as do FireRed and LeafGreen.
3. Check the integrity result. If it blocks editing, go back to a good backup.
4. Use **Find a property** to find a field, and change it.
5. Select **Preview changes**, then **Write edited copy**. If the file did not save, select **Download edited copy**.

Your original file stays unchanged.

## Read an unsupported result

An unsupported result still lists the likely physical format, such as Flash 128 KiB. That guess comes from the file size and does not make the save editable. [Physical save formats](../reference/save-editor.md#physical-save-formats) lists the sizes.

## Test the edited save

Load the copy in your emulator. Or select **Choose ROM and test** to play it in the browser. [Test the edited copy](edit-game-saves.md#test-the-edited-copy) covers both.

## What do you need?

- The game's battery save, usually a `.sav` file from mGBA, VisualBoyAdvance, or another emulator. An emulator save state does not work.
- A GameShark SP `.sps`, `.xps`, or `.gsv` export also opens; the edited copy keeps that wrapper.

## Which games work?

The editor opens 38 Game Boy Advance games, including:

- Pokémon Ruby, Sapphire, Emerald, FireRed, and LeafGreen: [Edit Pokémon saves](edit-pokemon-saves-browser.md).
- Fire Emblem: The Blazing Blade and The Sacred Stones, Golden Sun, Golden Sun: The Lost Age, and Advance Wars.
- Final Fantasy Tactics Advance and Tactics Ogre: The Knight of Lodis.
- Pokémon Mystery Dungeon: Red Rescue Team.
- Pokémon Pinball: Ruby & Sapphire.
- Metroid Fusion, Metroid: Zero Mission, and Kirby & The Amazing Mirror.
- Mega Man Battle Network 1 to 6.
- Castlevania: Aria of Sorrow, Circle of the Moon, and Harmony of Dissonance.
- Sonic Advance 1 to 3, Wario Land 4, WarioWare, Inc.: Minigame Mania, and The Legend of Zelda: The Minish Cap.

[Games by platform](../reference/save-editor.md#game-boy-advance) lists all 38. Each game exposes only its listed fields. Golden Sun lists gold and its step count. The [schema catalog](../../data/save-schemas/README.md) lists the fields for each game.

A save that matches a supported size is not editable unless its game is listed.

These games open without a game choice; the others ask you to choose:

- Final Fantasy Tactics Advance and Tactics Ogre: The Knight of Lodis
- Fire Emblem: The Sacred Stones
- Kirby & The Amazing Mirror
- Mega Man Battle Network 1 to 6
- Metroid Fusion and Metroid: Zero Mission
- Pokémon Emerald, Pokémon Mystery Dungeon: Red Rescue Team, and Pokémon Pinball: Ruby & Sapphire

## Related

- [How to use the online game save editor](edit-game-saves.md): recognition, safety checks, and backups for every supported game.
- [Save Editor support](../reference/save-editor.md): containers, recognition, and integrity rules.
- [Edit a game save from the CLI](cli-save.md): the same edits from a terminal.
