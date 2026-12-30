# How to edit Mario saves online

Edit a Mario save in your browser and download a copy with its checksums repaired. Files stay on your device.

It works with Super Mario World, Super Mario 64, Mario Kart, Paper Mario, Mario Party, and more. [See which games work](#which-games-work).

You need the game's own save file, such as `.srm`, `.sav`, `.eep`, `.fla`, or `.gci`. An emulator save state does not work.

<!-- START doctoc -->
## Table of contents

- [Edit the save](#edit-the-save)
- [Test the edited save](#test-the-edited-save)
- [Start a new Super Mario World file](#start-a-new-super-mario-world-file)
- [Can I edit a ROM hack save?](#can-i-edit-a-rom-hack-save)
- [What do you need?](#what-do-you-need)
- [Which games work?](#which-games-work)
- [Related](#related)

<!-- END doctoc -->

## Edit the save

1. Open [Save Editor](https://rom-weaver.com/rom-save-editor) and add the save file. Played it in the Emulator here? [Open it from there](edit-game-saves.md#other-ways-to-open-a-save).
2. If it asks, select **Choose game profile**. Pick the game and file, such as **Super Mario 64 (EEPROM, Mario A)**, then select **Open profile**.
3. Check the integrity result. If it blocks editing, go back to a good backup.
4. Change the fields. Select **Preview changes**, then **Write edited copy**. If the file did not save, select **Download edited copy**.

Your original file stays unchanged. Other files in the save stay as they were.

## Test the edited save

Load the copy in your emulator. Or select **Choose ROM and test** to play it in the browser. [Test the edited copy](edit-game-saves.md#test-the-edited-copy) covers both.

## Start a new Super Mario World file

[Create game saves in the browser](create-game-saves-browser.md) generates a fresh Super Mario World save at Yoshi's House without a template.

## Can I edit a ROM hack save?

The editor lists retail games only. A Super Mario World or Super Mario 64 hack save opens only if it passes the retail game's checks. Passing them does not prove the hack uses the same data locations. Test the edited copy before you rely on it.

## What do you need?

- The game's battery save from your emulator, such as `.srm`, `.sav`, `.eep`, `.fla`, or `.gci`. An emulator save state does not work.
- For the Galaxy games, the decrypted `GameData.bin`. The console-encrypted `data.bin` does not open.
- For the Nintendo 64 games, the libretro Mupen64Plus-Next combined `.srm` also opens. Super Mario 64, Paper Mario, and both Mario Party games need the canonical byte order. The editor rejects a byte-swapped save.

## Which games work?

| Game | Platform | Save file | Edits |
| --- | --- | --- | --- |
| Super Mario World | Super Nintendo | 2 KiB SRAM | Level and event flags, submaps, player positions, Switch Palaces, and exit count for each file |
| Super Mario World 2: Yoshi's Island | Super Nintendo | 32 KiB or 64 KiB SRAM | Lives, and the high score of each open stage, in all three files |
| Super Mario Kart | Super Nintendo | 2 KiB SRAM | Grand Prix trophies and time trial records |
| Super Mario RPG | Super Nintendo | 32 KiB SRAM | Scalar fields of one slot; party stats, inventory, and equipment are omitted |
| Super Mario 64 | Nintendo 64 | 512 B EEPROM, or padded to 2 KiB | One Mario file (A to D) |
| Mario Kart 64 | Nintendo 64 | 2 KiB EEPROM | Mario GP cup trophies, sound mode, and Time Trial records |
| Paper Mario | Nintendo 64 | 128 KiB FlashRAM | Coins, Star Pieces, and Star Points |
| Mario Party, Mario Party 2 | Nintendo 64 | 2 KiB EEPROM | Progression, board records, and minigame records |
| Paper Mario: The Thousand-Year Door | GameCube | `.gci` | Coins, level, Star Points, Star Pieces, Shine Sprites, Piantas, and shop points in each used slot |
| Super Mario Sunshine | GameCube | `.gci` | Lives in each used slot |
| Super Mario Galaxy, Super Mario Galaxy 2 | Wii | Decrypted `GameData.bin` | Star Bits, deaths, and Hungry Luma counts in each used slot |
| Mario Kart: Double Dash!! | GameCube, Europe and USA | `.gci` system file | Unlocked karts and features, Grand Prix results, Time Trial records, and the record name |
| Mario Party 4 | GameCube, USA | `.gci` | Board records, total stars, unlocks, and rumble |
| Mario Party 5 | GameCube, USA | `.gci` | Board records, total stars, unlocks, and rumble in each file |
| Mario Party 6 | GameCube, USA | `.gci` | Star Bank stars, board play counts, and rumble in each file |
| Super Mario 64 DS | Nintendo DS | 8 KiB raw save | Unlocked characters, and the stars, coin record, and cannon of each main course |
| New Super Mario Bros. | Nintendo DS | 8 KiB raw save | Lives, coins, power-up, stored item, and Star Coins spent |
| Mario & Luigi: Bowser's Inside Story | Nintendo DS | 8 KiB raw save | Coins, item counts, and the stats, level, and experience of Mario, Luigi, and Bowser |
| Mario Kart DS | Nintendo DS | 256 KiB raw save | Nickname, unlocks, Grand Prix ranks, and mission ranks |
| Mario Kart 7 | Nintendo 3DS | Decrypted `system0.dat` to `system2.dat` | Coins, StreetPass tags, online wins and losses, and VR points |
| Wario Land: Super Mario Land 3 | Game Boy | 8 KiB SRAM | Gold, lives, and hearts as raw stored values in three slots |

The [schema catalog](../../data/save-schemas/README.md) lists every field and omission for each game.

These games open without a game choice:

- Super Nintendo: Super Mario World and Super Mario World 2: Yoshi's Island
- Nintendo DS and 3DS: Super Mario 64 DS, New Super Mario Bros., Mario & Luigi: Bowser's Inside Story, Mario Kart DS, and Mario Kart 7
- GameCube: Mario Kart: Double Dash!!, Mario Party 4, Mario Party 5, Mario Party 6, Paper Mario: The Thousand-Year Door, and Super Mario Sunshine
- Wii: Super Mario Galaxy and Super Mario Galaxy 2

The others ask you to choose.

## Related

- [How to use the online game save editor](edit-game-saves.md): recognition, safety checks, and backups for every supported game.
- [Games by platform](../reference/save-editor.md#games-by-platform): every supported game and its profiles.
- [Edit a game save from the CLI](cli-save.md): the same edits from a terminal.
