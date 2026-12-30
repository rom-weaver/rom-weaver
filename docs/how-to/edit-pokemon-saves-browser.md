# How to edit Pokémon saves online

Edit a Pokémon save in your browser and download a copy with its checksums repaired. Your original stays unchanged.

It works with the main games from Red and Blue to Omega Ruby and Alpha Sapphire. Generations I to V edit trainers, money, and badges. Generation VI edits money, Battle Points, and Poké Miles only. [See which games work](#which-games-work).

You need the game's own save file, usually `.sav` or `.srm`. An emulator save state does not work.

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

1. Open [Save Editor](https://rom-weaver.com/rom-save-editor) and add the save file. Played it in the Emulator here? [Open it from there](edit-game-saves.md#other-ways-to-open-a-save).
2. Choose the game if the editor asks. Red and Blue share one layout. So do Gold and Silver, Ruby and Sapphire, and FireRed and LeafGreen.
3. Check the integrity result. If it blocks editing, go back to a good backup.
4. Use **Find a property** to find a field, such as money or a badge, and change it.
5. Select **Preview changes**, then **Write edited copy**. If the file did not save, select **Download edited copy**.

The editor repairs the save's checksums. Files stay on your device.

## Test the edited save

Load the copy in your emulator. Or select **Choose ROM and test** to play it in the browser. [Test the edited copy](edit-game-saves.md#test-the-edited-copy) covers both.

## Can I edit a ROM hack save?

The editor lists retail games only. A hack save opens only if it passes the retail game's checks. Passing them does not prove the hack uses the same data locations. Test the edited copy before you rely on it.

## What do you need?

- The game's battery save, usually a `.sav` or `.srm` file from your emulator. An emulator save state does not work.
- For Nintendo DS games, the raw 512 KiB save or a DeSmuME `.dsv`.
- For Game Boy Advance games, a GameShark SP export (`.sps`, `.xps`, or `.gsv`) also opens. The edited copy keeps that wrapper.
- For Nintendo 3DS games, the decrypted `main` save file. X and Y use 415,232 bytes. Omega Ruby and Alpha Sapphire use 483,328 bytes.

## Which games work?

- Game Boy: Red, Blue, and Yellow.
- Game Boy Color: Gold, Silver, and Crystal.
- Game Boy Advance: Ruby, Sapphire, Emerald, FireRed, and LeafGreen.
- Nintendo DS: Diamond, Pearl, Platinum, HeartGold, SoulSilver, Black, White, Black 2, and White 2.
- Nintendo 3DS: X, Y, Omega Ruby, and Alpha Sapphire.

For these games, the editor reads the English retail layouts. It cannot change their party Pokémon or box contents. [Editable fields](../reference/save-editor.md#editable-fields) lists what each generation exposes; items and Pokédex flags depend on it. Generation IV has no Pokédex or inventory fields.

The Mystery Dungeon games, Pokémon Trading Card Game, and Pokémon Snap have their own profiles. So do the GameCube games Pokémon Colosseum, Pokémon XD, and Pokémon Box. See [Games by platform](../reference/save-editor.md#games-by-platform).

## Related

- [How to use the online game save editor](edit-game-saves.md): recognition, safety checks, and backups for every supported game.
- [Save Editor support](../reference/save-editor.md): fields, recognition, and integrity rules for each generation.
- [Edit a game save from the CLI](cli-save.md): the same edits from a terminal.
