# How to edit Super Nintendo saves online

Edit a Super Nintendo in-game save file in your browser and download a copy with its built-in save checks updated so the game accepts your edits. Your original file stays unchanged.

It works with 22 games, including Super Mario World, A Link to the Past, Chrono Trigger, and EarthBound. [See which games work](#which-games-work).

You need the game's own save file, usually `.srm` or `.sav`. An emulator save state does not work.

<!-- START doctoc -->
## Table of contents

- [Edit the save](#edit-the-save)
- [Troubleshooting](#troubleshooting)
- [Test the edited save](#test-the-edited-save)
- [Create a fresh Super Mario World or Zelda save](#create-a-fresh-super-mario-world-or-zelda-save)
- [What do you need?](#what-do-you-need)
- [Which games work?](#which-games-work)
- [Integrity and backups](#integrity-and-backups)
- [Related](#related)

<!-- END doctoc -->

## Edit the save

1. Open [Save Editor](https://rom-weaver.com/rom-save-editor) and add your `.srm` or `.sav` file. Played it in the Emulator here? [Open it from there](edit-game-saves.md#other-ways-to-open-a-save).
2. If the editor asks for the game, select **Choose game profile**, pick the game and slot from the **Choose a profile** list, then select **Open profile**. If the opened save has several slots, switch between them using the **File 1**, **File 2**, or **Slot** tabs above the fields.
3. Check the status badge on the file card (such as **Save data checks out** or **Valid with warnings**). If it says **Save data is damaged**, go back to a good backup.
4. Use **Find a property** to find a field, and change it.
5. Optionally select **Preview changes** to check your edit count, then select **Write edited copy**. Your browser downloads the `-edited` copy automatically where allowed, and the button changes to **Download edited copy** if you need to save it again.

The edited copy keeps unedited data unchanged.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| **The game could not be identified.** | Select **Choose game profile**, pick your game and slot from the **Choose a profile** list, and select **Open profile**. Unsupported games and ROM hacks stay unsupported. |
| The game is listed, but its profile will not open | Make sure you chose a slot you actually saved in, that the save belongs to that game and region, and that its size matches. A profile for another slot or game rejects the file. |
| Status badge says **Save data is damaged** | Restore a known-good backup. The editor does not repair damaged sections. |
| A Super Mario World or Zelda edit refuses a value | Some values must stay within the game's allowed limits. Read the message and enter an allowed value. |
| A fresh save is not offered for the game | Creating a new save from scratch works only for Super Mario World and A Link to the Past on Super Nintendo. For other games, start from a save made by the game; [Create game saves in the browser](create-game-saves-browser.md) lists every game with fresh saves. |
| A ROM hack save does not open | The editor supports official unpatched games only. A ROM hack save opens only if it passes the official game's checks, and even then the hack may store data in different places in the save file. |

## Test the edited save

Load the copy in your emulator, or select **Choose ROM and test** to play it in the browser Emulator. [Test the edited copy](edit-game-saves.md#test-the-edited-copy) covers both. Keep your original save until the edited copy loads and its changed values appear in the game.

## Create a fresh Super Mario World or Zelda save

You can create a brand-new Super Mario World or A Link to the Past save without an existing file:

1. Open [Save Editor](https://rom-weaver.com/rom-save-editor) and choose the **Find & browse** tab.
2. Select the **Super Mario World** or **The Legend of Zelda: A Link to the Past** card (or its **File 1** button).
3. Edit the fields you want, or leave the starting values as they are.
4. Optionally select **Preview changes**, then select **Write edited copy** to download your `-edited` file and test it in your emulator or with **Choose ROM and test**.

A new Super Mario World save starts with one file at Yoshi's House and two empty slots. A new Zelda: A Link to the Past save starts with one file named `LINK`, three hearts, no equipment, and two empty slots.

For both games, the game card and the **File 1** button create the same starting save, though for Zelda **File 1** shows numeric codes instead of item names. Every other SNES game (and the other slots of these two games) needs a save made by the game. See [Create game saves in the browser](create-game-saves-browser.md) for all fresh saves.

## What do you need?

- The game's in-game save file, usually a `.srm` or `.sav` file from your emulator. An emulator save state does not work.
- A save made by the matching game and region. A file of the right size from another game or region does not open.
- For a game with several slots, the slot you saved in. Chrono Trigger, Final Fantasy VI, and other multi-slot games offer one profile per slot.

## Which games work?

The editor opens 22 Super Nintendo titles. Their saves use these sizes:

| Save size | Games |
| --- | --- |
| 2 KiB | Donkey Kong Country, Donkey Kong Country 2: Diddy's Kong Quest, Donkey Kong Country 3: Dixie Kong's Double Trouble!, F-Zero, Super Mario Kart, and Super Mario World |
| 8 KiB | ActRaiser, Chrono Trigger, EarthBound, Final Fantasy IV / Final Fantasy II (SNES), Final Fantasy V, Final Fantasy VI, Lufia & The Fortress of Doom, Mystic Quest Legend, Secret of Evermore, Secret of Mana, Seiken Densetsu 3 / Trials of Mana (SNES), Super Metroid, Super Punch-Out!!, and The Legend of Zelda: A Link to the Past |
| 32 KiB | Super Mario RPG: Legend of the Seven Stars, and Super Mario World 2: Yoshi's Island (which also accepts a 64 KiB padded save) |

Automatic recognition works for Final Fantasy IV / Final Fantasy II, Final Fantasy V, Lufia & The Fortress of Doom, Seiken Densetsu 3 / Trials of Mana, Super Mario World 2: Yoshi's Island, Super Mario World, and The Legend of Zelda: A Link to the Past.

Final Fantasy IV covers the Japanese version and the USA version, titled Final Fantasy II; the USA version is untested. The Final Fantasy IV, Final Fantasy V, Lufia, Seiken Densetsu 3, and Yoshi's Island profiles hold every slot of a save in one profile. For Final Fantasy IV, Final Fantasy V, Lufia, and Seiken Densetsu 3, raising a character's level does not automatically recalculate their HP, MP, or stats.

Every other SNES title needs manual profile selection with **Choose game profile**: ActRaiser, Chrono Trigger, the three Donkey Kong Country games, EarthBound, F-Zero, Final Fantasy VI, Mystic Quest Legend, Secret of Evermore, Secret of Mana, Super Mario Kart, Super Mario RPG, Super Metroid, and Super Punch-Out!!. A save that matches a supported size is not editable unless its game is listed.

[Games by platform](../reference/save-editor.md#super-nintendo) lists every game and profile. The [supported fields list](../../data/save-schemas/README.md) shows each field and limit.

## Integrity and backups

Each game checks its built-in save checks and backup copies, and refuses to edit a file with no valid copy. See [Integrity rules](../reference/save-editor.md#integrity-rules) for how each game handles backups.

## Related

- [How to use the online game save editor](edit-game-saves.md): recognition, safety checks, and backups for every supported game.
- [Edit Mario saves](edit-mario-saves-browser.md) and [edit Zelda saves](edit-zelda-saves-browser.md): Super Mario World, Super Mario RPG, and A Link to the Past.
- [Create game saves in the browser](create-game-saves-browser.md): fresh Super Mario World and A Link to the Past saves.
- [Convert game saves](convert-game-saves-browser.md): change a save's format or size for another emulator.
- [Save Editor support](../reference/save-editor.md#super-nintendo): all 22 titles, profiles, and recognition rules.
- [Edit a game save from the CLI](cli-save.md): the same edits from a terminal.
