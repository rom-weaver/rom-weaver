# How to edit Mario saves online

Edit a Mario save in your browser and download a copy with its checksums (the verification codes games check for corruption) repaired. Files stay on your device.

It works with Super Mario World, Super Mario 64, Mario Kart, Paper Mario, Mario Party, and more. [See which games work](#which-games-work).

You need the game's normal in-game save file, such as `.srm`, `.sav`, `.eep`, `.fla`, or `.gci`. An emulator quick-save state does not work.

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

1. Open [Save Editor](https://rom-weaver.com/rom-save-editor) and add your save file. Played it in the Emulator here? [Open it from there](edit-game-saves.md#other-ways-to-open-a-save).
2. If it asks, select **Choose game profile**, pick the game and file from the **Game profile** dropdown (such as **Super Mario 64 (EEPROM, Mario A)**), then select **Open profile**.
3. Check the save status badge (such as **Save data checks out** or **Valid with warnings**) and any warnings. If it blocks editing, go back to a working backup.
4. Change the fields you want. Select **Preview changes**, then **Write edited copy**. This creates the file and starts the download where your browser allows it. If it did not download automatically, select **Download edited copy**.

Your original file stays unchanged. Other files in the save stay as they were.

## Test the edited save

Load the edited copy in your emulator. Or select **Choose ROM and test** to play it in the browser. [Test the edited copy](edit-game-saves.md#test-the-edited-copy) covers both.

## Start a new Super Mario World file

[Create game saves in the browser](create-game-saves-browser.md) creates a fresh Super Mario World save at Yoshi's House without needing your own file first.

## Can I edit a ROM hack save?

The editor lists official retail games only. A Super Mario World or Super Mario 64 hack save opens only if it passes the retail game's checks. Even if it opens, the hack may store data in different places. Always test the edited copy before relying on it.

## What do you need?

- Your game's normal in-game save file from your emulator, such as `.srm`, `.sav`, `.eep`, `.fla`, or `.gci`. An emulator quick-save state does not work.
- For Super Mario Galaxy and Super Mario Galaxy 2 on Wii, the decrypted `GameData.bin` file (exported with a Wii save manager). Console-encrypted `data.bin` files copied straight from an SD card do not open.
- For Nintendo 64 games, RetroArch's Mupen64Plus-Next combined `.srm` save also opens. Super Mario 64, Paper Mario, and both Mario Party games require standard emulator byte order rather than a flashcart-swapped save. If your save is byte-swapped, use [Convert game saves](convert-game-saves-browser.md) first.

## Which games work?

| Game | Platform | Save file | Edits |
| --- | --- | --- | --- |
| Super Mario World | Super Nintendo | Standard 2 KiB SNES save (SRAM) | Level and event flags, submaps, player positions, Switch Palaces, and exit count for each file |
| Super Mario World 2: Yoshi's Island | Super Nintendo | Standard 32 KiB or 64 KiB SNES save (SRAM) | Lives, and the high score of each open stage, in all three files |
| Super Mario Kart | Super Nintendo | Standard 2 KiB SNES save (SRAM) | Grand Prix trophies and time trial records |
| Super Mario RPG | Super Nintendo | Standard 32 KiB SNES save (SRAM) | Coins, Frog Coins, Flower Points, Star Pieces, party lineup, Beetle Mania score, and menu unlocks in one slot (character stats, inventory, and equipment are not editable) |
| Super Mario 64 | Nintendo 64 | 512 B EEPROM, or padded to 2 KiB | One Mario file (A to D) |
| Mario Kart 64 | Nintendo 64 | 2 KiB EEPROM | Mario GP cup trophies, sound mode, and Time Trial records |
| Paper Mario | Nintendo 64 | 128 KiB FlashRAM | Coins, Star Pieces, and Star Points |
| Mario Party, Mario Party 2 | Nintendo 64 | 2 KiB EEPROM | Progression, board records, and minigame records |
| Paper Mario: The Thousand-Year Door | GameCube | `.gci` (GameCube save file) | Coins, level, Star Points, Star Pieces, Shine Sprites, Piantas, and shop points in each used slot |
| Super Mario Sunshine | GameCube | `.gci` (GameCube save file) | Lives in each used slot |
| Super Mario Galaxy, Super Mario Galaxy 2 | Wii | Decrypted `GameData.bin` | Star Bits, deaths, and Hungry Luma counts in each used slot |
| Mario Kart: Double Dash!! | GameCube, Europe and USA | `.gci` system file | Unlocked karts and features, Grand Prix results, Time Trial records, and the record name |
| Mario Party 4 | GameCube, USA | `.gci` (GameCube save file) | Board records, total stars, unlocks, and rumble |
| Mario Party 5 | GameCube, USA | `.gci` (GameCube save file) | Board records, total stars, unlocks, and rumble in each file |
| Mario Party 6 | GameCube, USA | `.gci` (GameCube save file) | Star Bank stars, board play counts, and rumble in each file |
| Super Mario 64 DS | Nintendo DS | 8 KiB DS save | Unlocked characters, and the stars, coin record, and cannon of each main course |
| New Super Mario Bros. | Nintendo DS | 8 KiB DS save | Lives, coins, power-up, stored item, and Star Coins spent |
| Mario & Luigi: Bowser's Inside Story | Nintendo DS | 8 KiB DS save | Coins, item counts, and the stats, level, and experience of Mario, Luigi, and Bowser |
| Mario Kart DS | Nintendo DS | 256 KiB DS save | Nickname, unlocks, Grand Prix ranks, and mission ranks |
| Mario Kart 7 | Nintendo 3DS | Decrypted `system0.dat` to `system2.dat` | Coins, StreetPass tags, online wins and losses, and VR points |
| Wario Land: Super Mario Land 3 | Game Boy | Standard 8 KiB Game Boy save (SRAM) | Gold, lives, and hearts in three slots (shown as raw packed-BCD numbers) |

In *Wario Land: Super Mario Land 3*, gold, lives, and hearts are shown as raw packed-BCD bytes (each byte stores two decimal digits in hexadecimal, so `99` in-game appears as `153` in decimal).

See [Games by platform](../reference/save-editor.md#games-by-platform) for every supported game and profile, or the [Save Editor support reference](../reference/save-editor.md#editable-fields) for limits.

These games detect the game automatically:

- Super Nintendo: Super Mario World and Super Mario World 2: Yoshi's Island
- Nintendo DS and 3DS: Super Mario 64 DS, New Super Mario Bros., Mario & Luigi: Bowser's Inside Story, Mario Kart DS, and Mario Kart 7
- GameCube: Mario Kart: Double Dash!!, Mario Party 4, Mario Party 5, Mario Party 6, Paper Mario: The Thousand-Year Door, and Super Mario Sunshine
- Wii: Super Mario Galaxy and Super Mario Galaxy 2

The others ask you to choose.

## Related

- [How to use the online game save editor](edit-game-saves.md): recognition, safety checks, and backups for every supported game.
- [Games by platform](../reference/save-editor.md#games-by-platform): every supported game and its profiles.
- [Edit a game save from the CLI](cli-save.md): the same edits from a terminal.
