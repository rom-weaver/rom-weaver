# How to edit Zelda saves online

Edit a Legend of Zelda save with rom-weaver's [Save Editor](https://rom-weaver.com/rom-save-editor). Supported games include Oracle of Ages, Oracle of Seasons, and A Link to the Past.

Download an edited copy with its checksums repaired. Files stay on your device.

<!-- START doctoc -->
## Table of contents

- [Which games work?](#which-games-work)
- [What do you need?](#what-do-you-need)
- [Edit the save](#edit-the-save)
- [Start a new A Link to the Past file](#start-a-new-a-link-to-the-past-file)
- [Test the edited save](#test-the-edited-save)
- [Related](#related)

<!-- END doctoc -->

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

## What do you need?

- The game's battery save from your emulator, such as a `.sav`, `.srm`, `.sra`, `.fla`, or `.gci` file. An emulator save state does not work.
- For Twilight Princess on Wii, the decrypted `zeldaTp.dat`. The console-encrypted `data.bin` does not open.
- For the Nintendo 64 games, the libretro Mupen64Plus-Next combined `.srm` also opens.
- Ocarina of Time needs the canonical big-endian byte order. The Minish Cap needs the EEPROM with its eight-byte words reversed. For those two games, the editor rejects other byte orders.

## Edit the save

To open a save from the built-in Emulator, see [Other ways to open a save](edit-game-saves.md#other-ways-to-open-a-save). It also covers picking the game before you add the file.

1. Open [Save Editor](https://rom-weaver.com/rom-save-editor).
2. Add the save file. These games open without a game choice:
   - The Legend of Zelda
   - Zelda II
   - A Link to the Past
   - Majora's Mask
   - Ocarina of Time and Majora's Mask on GameCube
   - Four Swords Adventures
   - The Wind Waker
   - Twilight Princess on GameCube
   - Spirit Tracks
   - A Link Between Worlds

   When a save holds several used files, pick the one to edit.
3. For the other games, select **Choose game profile**. Pick the game and the slot you saved in, such as **The Legend of Zelda: Oracle of Ages — Slot 1**. Then select **Open profile**.
4. Check the integrity result. If checks block editing, restore a known-good backup.
5. Change the fields, then select **Preview changes**.
6. Select **Write edited copy**. If the file did not save, select **Download edited copy**.

Your original file stays unchanged. An empty slot cannot be edited; open the slot that holds your file.

## Start a new A Link to the Past file

[Create game saves in the browser](create-game-saves-browser.md) makes a fresh A Link to the Past save. It needs no template.

## Test the edited save

Load the copy in your emulator, or select **Choose ROM and test** to play it in the browser. [Test the edited copy](edit-game-saves.md#test-the-edited-copy) covers both.

## Related

- [How to use the online game save editor](edit-game-saves.md): recognition, safety checks, and backups for every supported game.
- [Games by platform](../reference/save-editor.md#games-by-platform): every supported game and its profiles.
- [Edit a game save from the CLI](cli-save.md): the same edits from a terminal.
