# How to edit Nintendo DS saves online

Edit a Nintendo DS save with rom-weaver's [Save Editor](https://rom-weaver.com/rom-save-editor). Open raw `.sav`, DeSmuME `.dsv`, or Action Replay files and download a checked copy.

The editor repairs game checksums and leaves your original file unchanged.

<!-- START doctoc -->
## Table of contents

- [Which games work?](#which-games-work)
- [Save sizes and containers](#save-sizes-and-containers)
- [What do you need?](#what-do-you-need)
- [Edit the save](#edit-the-save)
- [Convert and test saves](#convert-and-test-saves)
- [Troubleshooting](#troubleshooting)
- [Related](#related)

<!-- END doctoc -->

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

[Games by platform](../reference/save-editor.md#nintendo-ds) lists all 36 titles and the fields each one exposes. The [schema catalog](../../data/save-schemas/README.md) lists every profile and omission.

Animal Crossing: Wild World and Blue Rescue Team cover the USA and Europe versions. Japanese Final Fantasy IV and Animal Crossing: Wild World saves use other layouts and are not recognized. Dragon Quest IV has one profile for USA and Europe and one for Japan. Dragon Quest Monsters: Joker also has two profiles, told apart by monster names; when the names fit both, both are offered. Dragon Quest Monsters: Joker 2 Professional and Tomodachi Collection were sold only in Japan. The Japanese versions of the other games are untested, except Dragon Quest V.

## Save sizes and containers

The Save Editor opens raw `.sav` files, DeSmuME `.dsv` files, and Action Replay DS `.duc` and `.dss` files. A no$gba `.sav` with its 80-byte header also opens; a run-length packed save is written unpacked. The edited copy keeps other wrappers and their metadata. Action Replay `.dst` files are not supported.

Automatically recognized games except Pokémon Generation IV and V accept these save sizes, raw or in a container:

- 8 KiB: Bowser's Inside Story, New Super Mario Bros., SmackDown vs. Raw 2010, and Super Mario 64 DS.
- 64 KiB: Chrono Trigger, Etrian Odyssey, Final Fantasy III, Final Fantasy IV, and Joker 2 Professional.
- 64 KiB, or padded to 256 KiB: Dragon Quest IV and Dragon Quest V.
- 64 KiB or 512 KiB: Final Fantasy Tactics A2. Each size has its own profile.
- 64 KiB, or padded to 256 KiB or 512 KiB: Dragon Quest IX.
- 128 KiB, or padded to 256 KiB or 512 KiB: the Mystery Dungeon Explorers games.
- 256 KiB: Animal Crossing: Wild World, Dragon Quest Monsters: Joker, Etrian Odyssey II, and Mario Kart DS.
- 256 KiB, or padded to 512 KiB: Blue Rescue Team.
- 512 KiB: Tomodachi Collection.
- 1 MiB: Spirit Tracks.

Pokémon Diamond, Pearl, Platinum, HeartGold, SoulSilver, Black, White, Black 2, and White 2 use raw 512 KiB saves.

## What do you need?

- The game's battery save. Export it from your emulator; an emulator save state does not work.
- For a `.dsv`, the DeSmuME save file with its footer. For an Action Replay save, the `.duc` or `.dss` file.
- A save from the game's own region and revision. A matching size alone does not prove a save is supported.

## Edit the save

To open a save from the built-in Emulator, or to pick the game before you add the file, see [Other ways to open a save](edit-game-saves.md#other-ways-to-open-a-save).

1. Open [Save Editor](https://rom-weaver.com/rom-save-editor).
2. Add the save file. Most DS games open without a game choice. Castlevania: Dawn of Sorrow, Portrait of Ruin, Order of Ecclesia, Solatorobo, and Sonic Rush need a game choice.
3. If recognition asks, select **Choose game profile**, pick the game and profile, then select **Open profile**.
4. Check the integrity result and any warnings. Invalid checksums block editing.
5. Use **Find a property** to find a field, change it, then select **Preview changes**.
6. Select **Write edited copy**. If the file did not save, select **Download edited copy**.

Your original file stays unchanged. The editor recalculates the checksums of the data you change.

## Convert and test saves

To move a save between DeSmuME and a flashcart or emulator, use [Convert save](https://rom-weaver.com/convert-save):

1. Add a raw `.sav` and choose **DeSmuME (.dsv)**, or add a `.dsv` and choose **Raw save**.
2. If DeSmuME has no save chip of that size, set **Save size** to the game's save chip size.
3. Select **Convert** and download the result.

[Convert game saves](convert-game-saves-browser.md#move-a-ds-save-between-desmume-and-a-flashcart) covers the remaining options and size rules.

After editing, select **Choose ROM and test** to test the copy in the browser Emulator, or import it in your own emulator. [Test the edited copy](edit-game-saves.md#test-the-edited-copy) covers both.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| An Action Replay `.dst` file | `.dst` files are not supported. Use a raw `.sav`, a DeSmuME `.dsv`, or an Action Replay `.duc` or `.dss` file. |
| **The game could not be identified.** | Pick a listed game with **Choose game profile** if you know it, or check that the save comes from a supported title and region. An unsupported game stays unsupported. |
| A warning about a DeSmuME footer | The footer's padded size disagrees with the file. Check that you added the game's complete save; the editor warns but does not reject it. |
| Dragon Quest IV, Dragon Quest Monsters: Joker, or a regional save did not recognize automatically | These games have regional or paired profiles. Select **Choose game profile** and choose the matching region or profile. Joker offers both profiles when monster names fit both. |
| The game lists an unexpected size in an unsupported result | That guess comes from the file size and does not make the save editable. Check the [supported sizes](#save-sizes-and-containers). |
| Integrity checks fail | Restore a known-good backup. The editor does not repair damaged sections. |

## Related

- [How to use the online game save editor](edit-game-saves.md): recognition, safety checks, and backups for every supported game.
- [Convert game saves](convert-game-saves-browser.md): switch between `.dsv`, raw saves, and other formats.
- [Edit Pokémon saves](edit-pokemon-saves-browser.md): Generation IV and V details.
- [Save Editor support](../reference/save-editor.md#nintendo-ds): every supported title, size, and region.
- [Edit a game save from the CLI](cli-save.md): the same edits from a terminal.
