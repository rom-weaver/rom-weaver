# How to edit Nintendo DS saves online

Change a Nintendo DS save in your browser and download a checked copy. Its built-in save checks are updated so the game accepts your edits, and your original file stays unchanged.

It works with 36 games, including Pokémon, Dragon Quest, Final Fantasy, Castlevania, and Mario Kart DS. [See which games work](#which-games-work).

You need the game's own in-game save file: `.sav`, `.dsv`, `.duc`, or `.dss`. An emulator save state does not work.

<!-- START doctoc -->
## Table of contents

- [Edit the save](#edit-the-save)
- [Troubleshooting](#troubleshooting)
- [Convert and test saves](#convert-and-test-saves)
- [What do you need?](#what-do-you-need)
- [Which games work?](#which-games-work)
- [Save sizes and containers](#save-sizes-and-containers)
- [Related](#related)

<!-- END doctoc -->

## Edit the save

1. Open [Save Editor](https://rom-weaver.com/rom-save-editor) and add your save file. Played it in the Emulator here? [Open it from there](edit-game-saves.md#other-ways-to-open-a-save).
2. If the editor shows **Choose the game format**, select the button for your game (such as Dragon Quest Monsters: Joker when both English and Japanese match). If it asks for a profile, select **Choose game profile**, pick your game and region from the **Choose a profile** list, and select **Open profile** (the three Castlevania games, Solatorobo, and Sonic Rush always ask).
3. Check the status badge on the file card (such as **Save data checks out** or **Valid with warnings**) and any warnings. If it says **Save data is damaged**, go back to a good backup.
4. Use **Find a property** to find a field, and change it.
5. Optionally select **Preview changes** to check your edit count, then select **Write edited copy**. Your browser downloads the `-edited` copy automatically where allowed, and the button changes to **Download edited copy** if you need to save it again.

The editor updates the built-in save checks for the sections you change. Keep your original save as a backup before loading the edited copy in your emulator.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| An Action Replay `.dst` file | `.dst` files are not supported. Use a standard `.sav`, a DeSmuME `.dsv`, or an Action Replay `.duc` or `.dss` file. |
| **The game could not be identified.** | Pick a listed game with **Choose game profile** if you know it, or check that the save comes from a supported title and region. An unsupported game stays unsupported. |
| A warning about extra DeSmuME file info | The DeSmuME info at the end of the file lists a different size than the file itself. Check that you added the complete `.dsv` file; the editor warns but still opens it. |
| Dragon Quest IV, Dragon Quest Monsters: Joker, or a regional save did not open automatically | These games have separate regional or matched versions. Select **Choose game profile** for Dragon Quest IV, or pick the matching button under **Choose the game format** when Dragon Quest Monsters: Joker shows both English and Japanese. |
| **The game could not be identified.** lists an unexpected **Potential format** size | That guess comes from the file size alone and does not make the save editable. Check the [supported DS games and sizes](../reference/save-editor.md#nintendo-ds). |
| Status badge says **Save data is damaged** | Restore a known-good backup. The editor does not repair damaged sections. |

## Convert and test saves

To move a save between DeSmuME and a flashcart or emulator, use [Convert save](https://rom-weaver.com/convert-save):

1. Add your `.sav` and set **Save format** (under **Convert to**) to **DeSmuME (.dsv)**, or add a `.dsv` (**Raw save** is already selected).
2. If your `.sav` is 128 KiB (a size DeSmuME has no save chip type for) or needs a different chip size, set **Save size** to the game's save chip size (for example 256 KiB).
3. Select **Convert**. Your download starts automatically, and you can select **Convert** again if you need to save it again.

[Convert game saves](convert-game-saves-browser.md#move-a-ds-save-between-desmume-and-a-flashcart) covers the remaining options and size rules.

After editing, test the copy with **Choose ROM and test** or your own emulator. [Test the edited copy](edit-game-saves.md#test-the-edited-copy) covers both.

## What do you need?

- The game's own in-game save file (usually `.sav`). Export it from your emulator; an emulator save state does not work.
- For a `.dsv`, the complete `.dsv` file saved by DeSmuME. For an Action Replay save, the `.duc` or `.dss` file.
- A save from the game's own region and revision. A matching file size alone does not prove a save is supported.

## Which games work?

The editor opens 36 Nintendo DS titles, including:

- Pokémon Diamond, Pearl, Platinum, HeartGold, SoulSilver, Black, White, Black 2, and White 2
- Animal Crossing: Wild World
- Chrono Trigger
- Dragon Quest IV: Chapters of the Chosen, Dragon Quest V: Hand of the Heavenly Bride, and Dragon Quest IX: Sentinels of the Starry Skies
- Dragon Quest Monsters: Joker and Dragon Quest Monsters: Joker 2 Professional
- Castlevania: Dawn of Sorrow, Castlevania: Portrait of Ruin, and Castlevania: Order of Ecclesia
- Etrian Odyssey and Etrian Odyssey II: Heroes of Lagaard
- Final Fantasy III, Final Fantasy IV, and Final Fantasy Tactics A2: Grimoire of the Rift
- Mario & Luigi: Bowser's Inside Story, Mario Kart DS, New Super Mario Bros., and Super Mario 64 DS
- Pokémon Mystery Dungeon: Blue Rescue Team, Explorers of Sky, and Explorers of Time / Darkness
- The Legend of Zelda: Spirit Tracks
- Solatorobo: Red the Hunter, Sonic Rush, Tomodachi Collection, and WWE SmackDown vs. Raw 2010

[Games by platform](../reference/save-editor.md#nintendo-ds) lists all 36 titles and the fields each one exposes. The [supported fields list](../../data/save-schemas/README.md) shows every profile and field limit.

Animal Crossing: Wild World and Blue Rescue Team cover the USA and Europe versions. Japanese Final Fantasy IV and Animal Crossing: Wild World saves use other layouts and are not recognized.

Dragon Quest IV has one profile for USA and Europe and one for Japan. Dragon Quest Monsters: Joker has two profiles, told apart by monster names. Both buttons appear when both match.

Dragon Quest Monsters: Joker 2 Professional and Tomodachi Collection were sold only in Japan. The Japanese versions of the other games are untested, except Dragon Quest V.

## Save sizes and containers

The Save Editor opens standard `.sav` files, DeSmuME `.dsv` files, Action Replay DS `.duc` and `.dss` files, and no$gba `.sav` files (compressed no$gba saves are written uncompressed). The edited copy keeps the same format. Action Replay `.dst` files are not supported.

See [Nintendo DS support](../reference/save-editor.md#nintendo-ds) for the exact save chip sizes each game accepts. Pokémon Diamond, Pearl, Platinum, HeartGold, SoulSilver, Black, White, Black 2, and White 2 use standard 512 KiB `.sav` files.

## Related

- [How to use the online game save editor](edit-game-saves.md): recognition, safety checks, and backups for every supported game.
- [Convert game saves](convert-game-saves-browser.md): switch between `.dsv`, raw saves, and other formats.
- [Edit Pokémon saves](edit-pokemon-saves-browser.md): Generation IV and V details.
- [Save Editor support](../reference/save-editor.md#nintendo-ds): every supported title, size, and region.
- [Edit a game save from the CLI](cli-save.md): the same edits from a terminal.
