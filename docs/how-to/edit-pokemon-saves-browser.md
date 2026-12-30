# How to edit Pokémon saves online

Edit a Pokémon save in your browser and download a copy with its checksums (the verification codes games check for corruption) repaired. Your original file stays unchanged.

It works with the main games from Red and Blue to Omega Ruby and Alpha Sapphire. Generations I to III and V edit trainers, money, and badges. Generation IV edits trainer IDs, gender, money, and badges (not trainer name). Generation VI edits money, Battle Points, and Poké Miles only. [See which games work](#which-games-work).

You need the game's normal in-game save file, usually `.sav` or `.srm`. An emulator quick-save state does not work.

<!-- START doctoc -->
## Table of contents

- [Edit the save](#edit-the-save)
- [Test the edited save](#test-the-edited-save)
- [Can I edit a ROM hack save?](#can-i-edit-a-rom-hack-save)
- [What do you need?](#what-do-you-need)
- [Which games work?](#which-games-work)
- [Related](#related)

<!-- END doctoc -->

## Edit the save

1. Open [Save Editor](https://rom-weaver.com/rom-save-editor) and add your save file. Played it in the Emulator here? [Open it from there](edit-game-saves.md#other-ways-to-open-a-save).
2. Choose the game if the editor asks. Red and Blue share one layout. So do Gold and Silver, Ruby and Sapphire, and FireRed and LeafGreen.
3. Check the save status badge (such as **Save data checks out** or **Valid with warnings**) and any warnings. If it blocks editing or shows **Save data is damaged**, restore a working backup.
4. Use **Find a property** to search for a field, such as money or a badge, and change it.
5. Select **Preview changes**, then **Write edited copy**. This creates the file and starts the download where your browser allows it. If it did not download automatically, select **Download edited copy**.

The editor updates the save's checksums automatically so the game still accepts it. Files stay on your device.

## Test the edited save

Load the edited copy in your emulator. Or select **Choose ROM and test** to play it in the browser. [Test the edited copy](edit-game-saves.md#test-the-edited-copy) covers both.

## Can I edit a ROM hack save?

The editor lists official retail games only. A ROM hack save opens only if it passes the retail game's checks. Even if it opens, the hack may store data in different places. Always test the edited copy before relying on it.

## What do you need?

- Your game's normal in-game save file (usually a `.sav` or `.srm` file from your emulator). An emulator quick-save state does not work.
- For Nintendo DS games, either a plain 512 KiB `.sav` file or a DeSmuME `.dsv` file.
- For Game Boy Advance games, a GameShark SP cheat-device save (`.sps`, `.xps`, or `.gsv`) also opens. The edited copy keeps that format.
- For Nintendo 3DS games, the decrypted `main` save file exported with a 3DS save manager such as Checkpoint (not copied straight from the 3DS SD card). X and Y files use 415,232 bytes; Omega Ruby and Alpha Sapphire files use 483,328 bytes.

## Which games work?

- Game Boy: Red, Blue, and Yellow.
- Game Boy Color: Gold, Silver, and Crystal.
- Game Boy Advance: Ruby, Sapphire, Emerald, FireRed, and LeafGreen.
- Nintendo DS: Diamond, Pearl, Platinum, HeartGold, SoulSilver, Black, White, Black 2, and White 2.
- Nintendo 3DS: X, Y, Omega Ruby, and Alpha Sapphire.

These profiles are built for English retail versions of the games. You cannot change party Pokémon or PC box Pokémon. Check [Editable fields](../reference/save-editor.md#editable-fields) to see what each generation lets you edit, such as items or Pokédex flags. Generation IV has no Pokédex or inventory fields, and Generation V has no Pokédex fields.

The Mystery Dungeon games, Pokémon Trading Card Game, and Pokémon Snap have their own profiles. So do the GameCube games Pokémon Colosseum, Pokémon XD, and Pokémon Box. See [Games by platform](../reference/save-editor.md#games-by-platform).

## Related

- [How to use the online game save editor](edit-game-saves.md): recognition, safety checks, and backups for every supported game.
- [Save Editor support](../reference/save-editor.md): fields, recognition, and safety rules for each generation.
- [Edit a game save from the CLI](cli-save.md): the same edits from a terminal.
