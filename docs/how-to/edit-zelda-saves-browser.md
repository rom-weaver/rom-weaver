# How to edit Zelda saves online

Edit a Legend of Zelda save in your browser and download a copy with its checksums repaired. Files stay on your device.

It works with most of the main games, from The Legend of Zelda to A Link Between Worlds, including Ocarina of Time and Majora's Mask. [See which games work](#which-games-work).

You need the game's own save file, such as `.sav`, `.srm`, `.sra`, `.fla`, or `.gci`. An emulator save state does not work.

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

1. Open [Save Editor](https://rom-weaver.com/rom-save-editor) and add the save file. Played it in the Emulator here? [Open it from there](edit-game-saves.md#other-ways-to-open-a-save).
2. If the save holds several used files, pick the one to edit. If it asks for the game, select **Choose game profile**, pick the game and the slot you saved in, such as **The Legend of Zelda: Oracle of Ages — Slot 1**, then select **Open profile**.
3. Check the integrity result. If it blocks editing, go back to a good backup.
4. Change the fields. Select **Preview changes**, then **Write edited copy**. If the file did not save, select **Download edited copy**.

Your original file stays unchanged. An empty slot cannot be edited; open the slot that holds your file.

## Test the edited save

Load the copy in your emulator. Or select **Choose ROM and test** to play it in the browser. [Test the edited copy](edit-game-saves.md#test-the-edited-copy) covers both.

## Start a new A Link to the Past file

[Create game saves in the browser](create-game-saves-browser.md) makes a fresh A Link to the Past save. It needs no template.

## What do you need?

- The game's battery save from your emulator, such as a `.sav`, `.srm`, `.sra`, `.fla`, or `.gci` file. An emulator save state does not work.
- For Twilight Princess on Wii, the decrypted `zeldaTp.dat`. The console-encrypted `data.bin` does not open.
- For the Nintendo 64 games, the libretro Mupen64Plus-Next combined `.srm` also opens.
- Ocarina of Time needs the canonical big-endian byte order. The Minish Cap needs the EEPROM with its eight-byte words reversed. For those two games, the editor rejects other byte orders.

## Which games work?

| Game | Platform | Save file | Edits |
| --- | --- | --- | --- |
| The Legend of Zelda | Nintendo Entertainment System, USA | 8 KiB SRAM | Name, hearts, rupees, keys, bombs, equipment, items, triforce pieces, compasses, maps, death count, and quest |
| Zelda II: The Adventure of Link | Nintendo Entertainment System, USA | 8 KiB SRAM | Name, levels, spells, techniques, containers, items, and keys |
| A Link to the Past | Super Nintendo | 8 KiB SRAM | Name, rupees, bombs, arrows, health, equipment, inventory, bottles, magic, dungeon items, and progress |
| Link's Awakening | Game Boy, Game Boy Color | 8 KiB or 32 KiB SRAM | Health, rupees, deaths, resources, key items, and instruments |
| Oracle of Ages | Game Boy Color | 8 KiB SRAM | Core values, equipment levels, key items, essences, seeds, dungeon items, and warp flags |
| Oracle of Seasons | Game Boy Color | 8 KiB SRAM | Core values, equipment levels, key items, essences, seeds, dungeon items, and warp flags |
| The Minish Cap | Game Boy Advance | 8 KiB EEPROM | Mysterious Shell quantities |
| Spirit Tracks | Nintendo DS | 1 MiB raw save | Name, rupees, arrows, bombs, potions, and treasures |
| A Link Between Worlds | Nintendo 3DS | Decrypted `Save_N.bin` | Rupees, health, monster parts, and Lost Maiamai |
| Ocarina of Time | Nintendo 64 | 32 KiB SRAM | Death count and rupees |
| Majora's Mask | Nintendo 64 | 128 KiB FlashRAM, Europe and USA | Rupees, health, magic, equipment, items, masks, bottles, songs, owl statues, and the Bombers' Notebook |
| Ocarina of Time, Ocarina of Time Master Quest | GameCube | `.gci` | Death count and rupees |
| Majora's Mask | GameCube, Collector's Edition | `.gci` | The same fields as the Nintendo 64 version |
| Four Swords Adventures | GameCube | `.gci` | Levels cleared and stored fairies in each file |
| The Wind Waker | GameCube | `.gci` | Death count in each used slot |
| Twilight Princess | GameCube | `.gci` | Death count and slingshot seeds in each used slot |
| Twilight Princess | Wii | Decrypted `zeldaTp.dat` | Death count in each used slot |

The Oracle games do not expose item slots, seed counts, names, or location. [Save Editor support](../reference/save-editor.md#unsupported-data) lists the limits for each game.

These games open without a game choice:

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
