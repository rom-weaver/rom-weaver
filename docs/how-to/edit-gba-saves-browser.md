# How to edit Game Boy Advance (GBA) saves online

Edit a Game Boy Advance save in your browser and download a copy with its built-in save checks updated so the game accepts your edits. Files stay on your device.

It works with 38 games, including Pokémon, Fire Emblem, Golden Sun, Metroid, and Mega Man Battle Network. [See which games work](#which-games-work).

You need the game's own in-game save file, usually a `.sav` file from mGBA, VisualBoyAdvance, or another emulator. An emulator save state does not work.

<!-- START doctoc -->
## Table of contents

- [Edit the save](#edit-the-save)
- [If the game is not recognized](#if-the-game-is-not-recognized)
- [Test the edited save](#test-the-edited-save)
- [What do you need?](#what-do-you-need)
- [Which games work?](#which-games-work)
- [Related](#related)

<!-- END doctoc -->

## Edit the save

1. Open [Save Editor](https://rom-weaver.com/rom-save-editor) and add your save file. Played it in the Emulator here? [Open it from there](edit-game-saves.md#other-ways-to-open-a-save).
2. If the editor shows **Choose the game format**, select the button for your game (such as Pokémon Ruby or Sapphire, or FireRed or LeafGreen). If it says **The game could not be identified**, select **Choose game profile**, pick your game from the **Choose a profile** list, and select **Open profile**. Only Golden Sun and Golden Sun: The Lost Age ask you to pick a file slot.
3. Check the status badge on the file card (such as **Save data checks out** or **Valid with warnings**). If it says **Save data is damaged**, go back to a good backup.
4. Use **Find a property** to find a field, and change it.
5. Optionally select **Preview changes** to check your edit count, then select **Write edited copy**. Your browser downloads the `-edited` copy automatically where allowed, and the button changes to **Download edited copy** if you need to save it again.

Back up your original save, then rename or import the edited file in your emulator. Your original file stays unchanged.

<a id="read-an-unsupported-result"></a>

## If the game is not recognized

If the editor says **The game could not be identified**, it still shows a **Potential format** guess (such as Flash 128 KiB, the cartridge save chip type). That guess comes from file size alone and does not make the save editable. [Physical save formats](../reference/save-editor.md#physical-save-formats) lists the sizes.

## Test the edited save

Load the copy in your emulator. Or select **Choose ROM and test** to play it in the browser. [Test the edited copy](edit-game-saves.md#test-the-edited-copy) covers both.

## What do you need?

- The game's in-game save file, usually a `.sav` file from mGBA, VisualBoyAdvance, or another emulator. An emulator save state does not work.
- A GameShark SP `.sps`, `.xps`, or `.gsv` export also opens; the edited copy keeps that same `.sps`, `.xps`, or `.gsv` format.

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

[Games by platform](../reference/save-editor.md#game-boy-advance) lists all 38 games. Each game edits only its listed fields. Golden Sun lists gold and its step count. The [supported fields list](../../data/save-schemas/README.md) shows the fields for each game.

A save that matches a supported size is not editable unless its game is listed.

Games open in one of three ways:

- **Opens automatically (15 games):** Final Fantasy Tactics Advance, Fire Emblem: The Sacred Stones, Kirby & The Amazing Mirror, Mega Man Battle Network 1 to 6, Metroid Fusion, Metroid: Zero Mission, Pokémon Emerald, Pokémon Mystery Dungeon: Red Rescue Team, Pokémon Pinball: Ruby & Sapphire, and Tactics Ogre: The Knight of Lodis.
- **Asks between two versions (4 games):** Pokémon Ruby or Sapphire, and Pokémon FireRed or LeafGreen.
- **Requires Choose game profile (19 games):** all other listed GBA games.

## Related

- [How to use the online game save editor](edit-game-saves.md): recognition, safety checks, and backups for every supported game.
- [Save Editor support](../reference/save-editor.md): formats, recognition, and safety rules.
- [Edit a game save from the CLI](cli-save.md): the same edits from a terminal.
