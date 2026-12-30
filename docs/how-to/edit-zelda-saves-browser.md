# How to edit Zelda saves online

Edit a Legend of Zelda save in your browser and download a copy with its checksums (the verification codes games check for corruption) repaired. Files stay on your device.

It works with most of the main games, from The Legend of Zelda to A Link Between Worlds, including Ocarina of Time and Majora's Mask. [See which games work](#which-games-work).

You need the game's normal in-game save file, such as `.sav`, `.srm`, `.sra`, `.fla`, or `.gci`. An emulator quick-save state does not work.

<!-- START doctoc -->
## Table of contents

- [Edit the save](#edit-the-save)
- [Test the edited save](#test-the-edited-save)
- [Start a new A Link to the Past file](#start-a-new-a-link-to-the-past-file)
- [What do you need?](#what-do-you-need)
- [Which games work?](#which-games-work)
- [Related](#related)

<!-- END doctoc -->

## Edit the save

1. Open [Save Editor](https://rom-weaver.com/rom-save-editor) and add your save file. Played it in the Emulator here? [Open it from there](edit-game-saves.md#other-ways-to-open-a-save).
2. If the save holds multiple save files and the editor lists them, pick the slot you want to edit. If the editor asks which game it is, select **Choose game profile**, pick the game and slot from the **Game profile** dropdown (such as **The Legend of Zelda: Oracle of Ages — Slot 1**), then select **Open profile**.
3. Check the save status badge (such as **Save data checks out** or **Valid with warnings**) and any warnings. If it blocks editing, go back to a working backup.
4. Change the fields you want. Select **Preview changes**, then **Write edited copy**. This creates the file and starts the download where your browser allows it. If it did not download automatically, select **Download edited copy**.

Your original file stays unchanged. An empty slot cannot be edited; open the slot that holds your saved game.

## Test the edited save

Load the edited copy in your emulator. Or select **Choose ROM and test** to play it in the browser. [Test the edited copy](edit-game-saves.md#test-the-edited-copy) covers both.

## Start a new A Link to the Past file

[Create game saves in the browser](create-game-saves-browser.md) makes a fresh A Link to the Past save without needing your own file first.

## What do you need?

- Your game's normal in-game save file from your emulator, such as `.sav`, `.srm`, `.sra`, `.fla`, or `.gci`. An emulator quick-save state does not work.
- For Twilight Princess on Wii, the decrypted `zeldaTp.dat` file (exported with a Wii save manager). Console-encrypted `data.bin` files copied straight from an SD card do not open.
- For Nintendo 64 games, RetroArch's Mupen64Plus-Next combined `.srm` save also opens.
- Ocarina of Time requires standard emulator byte order rather than a byte-swapped flashcart save (use [Convert game saves](convert-game-saves-browser.md) if yours is byte-swapped). The Minish Cap requires a plain 8 KiB GBA save in standard emulator layout (with each 8-byte chunk reversed). For these two games, the editor rejects saves in other byte orders.

## Which games work?

| Game | Platform | Save file | Edits |
| --- | --- | --- | --- |
| The Legend of Zelda | Nintendo Entertainment System, USA | Standard 8 KiB NES save (SRAM) | Name, hearts, rupees, keys, bombs, equipment, items, triforce pieces, compasses, maps, death count, and quest |
| Zelda II: The Adventure of Link | Nintendo Entertainment System, USA | Standard 8 KiB NES save (SRAM) | Name, levels, spells, techniques, containers, items, and keys |
| A Link to the Past | Super Nintendo | Standard 8 KiB SNES save (SRAM) | Name, rupees, bombs, arrows, health, equipment, inventory, bottles, magic, dungeon items, and progress |
| Link's Awakening | Game Boy, Game Boy Color | Standard 8 KiB or 32 KiB Game Boy save (SRAM) | Health, rupees, deaths, resources, key items, and instruments |
| Oracle of Ages | Game Boy Color | Standard 8 KiB Game Boy Color save (SRAM) | Core values, equipment levels, key items, essences, seeds, dungeon items, and warp flags |
| Oracle of Seasons | Game Boy Color | Standard 8 KiB Game Boy Color save (SRAM) | Core values, equipment levels, key items, essences, seeds, dungeon items, and warp flags |
| The Minish Cap | Game Boy Advance | 8 KiB GBA save (EEPROM) | Mysterious Shell quantities |
| Spirit Tracks | Nintendo DS | 1 MiB DS save | Name, rupees, arrows, bombs, potions, and treasures |
| A Link Between Worlds | Nintendo 3DS | Decrypted `Save_N.bin` | Rupees, health, monster parts, and Lost Maiamai |
| Ocarina of Time | Nintendo 64 | 32 KiB N64 save (SRAM) | Death count and rupees |
| Majora's Mask | Nintendo 64 | 128 KiB N64 save (FlashRAM, Europe and USA) | Rupees, health, magic, equipment, items, masks, bottles, songs, owl statues, and the Bombers' Notebook |
| Ocarina of Time, Ocarina of Time Master Quest | GameCube | `.gci` (GameCube save file) | Death count and rupees |
| Majora's Mask | GameCube, Collector's Edition | `.gci` (GameCube save file) | The same fields as the Nintendo 64 version |
| Four Swords Adventures | GameCube | `.gci` (GameCube save file) | Levels cleared and stored fairies in each file |
| The Wind Waker | GameCube | `.gci` (GameCube save file) | Death count in each used slot |
| Twilight Princess | GameCube | `.gci` (GameCube save file) | Death count and slingshot seeds in each used slot |
| Twilight Princess | Wii | Decrypted `zeldaTp.dat` | Death count in each used slot |

The Oracle games do not let you edit item slots, seed counts, names, or location. [Save Editor support](../reference/save-editor.md#unsupported-data) lists the limits for each game.

These games detect the game automatically (multi-file games like Majora's Mask and GameCube Ocarina of Time still ask which save slot to edit when more than one exists):

- The Legend of Zelda, Zelda II, and A Link to the Past
- Majora's Mask, on Nintendo 64 and GameCube
- Ocarina of Time on GameCube
- Four Swords Adventures, The Wind Waker, and Twilight Princess on GameCube
- Spirit Tracks and A Link Between Worlds

The others ask you to choose.

## Related

- [How to use the online game save editor](edit-game-saves.md): recognition, safety checks, and backups for every supported game.
- [Games by platform](../reference/save-editor.md#games-by-platform): every supported game and its profiles.
- [Edit a game save from the CLI](cli-save.md): the same edits from a terminal.
