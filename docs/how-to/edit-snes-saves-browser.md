# How to edit Super Nintendo saves online

Edit a Super Nintendo battery save with rom-weaver's [Save Editor](https://rom-weaver.com/rom-save-editor). Open raw `.srm` or `.sav` files and download a copy with repaired checksums.

Your original save stays unchanged, and the editor works entirely in your browser.

<!-- START doctoc -->
## Table of contents

- [Which games work?](#which-games-work)
- [What do you need?](#what-do-you-need)
- [Edit the save](#edit-the-save)
- [Create a fresh Super Mario World or Zelda save](#create-a-fresh-super-mario-world-or-zelda-save)
- [Integrity and backups](#integrity-and-backups)
- [Troubleshooting](#troubleshooting)
- [Test the edited save](#test-the-edited-save)
- [Related](#related)

<!-- END doctoc -->

## Which games work?

The editor opens 22 Super Nintendo titles. Their saves use these sizes:

| Save size | Games |
| --- | --- |
| 2 KiB | Donkey Kong Country, Donkey Kong Country 2: Diddy's Kong Quest, Donkey Kong Country 3: Dixie Kong's Double Trouble!, F-Zero, Super Mario Kart, and Super Mario World |
| 8 KiB | ActRaiser, Chrono Trigger, EarthBound, Final Fantasy IV / Final Fantasy II (SNES), Final Fantasy V, Final Fantasy VI, Lufia & The Fortress of Doom, Mystic Quest Legend, Secret of Evermore, Secret of Mana, Seiken Densetsu 3 / Trials of Mana (SNES), Super Metroid, Super Punch-Out!!, and The Legend of Zelda: A Link to the Past |
| 32 KiB | Super Mario RPG: Legend of the Seven Stars, and Super Mario World 2: Yoshi's Island (which also accepts a 64 KiB padded save) |

Automatic recognition works for Final Fantasy IV / Final Fantasy II, Final Fantasy V, Lufia & The Fortress of Doom, Seiken Densetsu 3 / Trials of Mana, Super Mario World 2: Yoshi's Island, Super Mario World, and The Legend of Zelda: A Link to the Past.

Final Fantasy IV covers the Japanese version and the USA version, titled Final Fantasy II; the USA version is untested. The Final Fantasy IV, Final Fantasy V, Lufia, Seiken Densetsu 3, and Yoshi's Island profiles hold every slot of a save. A new level does not change the other values.

Every other SNES title needs manual profile selection with **Choose game profile**: ActRaiser, Chrono Trigger, the three Donkey Kong Country games, EarthBound, F-Zero, Final Fantasy VI, Mystic Quest Legend, Secret of Evermore, Secret of Mana, Super Mario Kart, Super Mario RPG, Super Metroid, and Super Punch-Out!!. A save that matches a supported size is not editable unless its game is listed.

[Games by platform](../reference/save-editor.md#super-nintendo) lists every game and profile. The [schema catalog](../../data/save-schemas/README.md) lists each field and omission.

## What do you need?

- The game's battery save, usually a `.srm` or `.sav` file from your emulator. An emulator save state does not work.
- A save made by the matching game and region. A file of the right size from another game or region does not open.
- For a game with several slots, the slot you saved in. Chrono Trigger, Final Fantasy VI, and other multi-slot games offer one profile per slot.

## Edit the save

To open a save from the built-in Emulator, or to pick the game before you add the file, see [Other ways to open a save](edit-game-saves.md#other-ways-to-open-a-save).

1. Open [Save Editor](https://rom-weaver.com/rom-save-editor).
2. Add the `.srm` or `.sav` file. Super Mario World, A Link to the Past, and the other automatically recognized games open without a game choice; if a save holds several used files, pick the one to edit.
3. For every other game, select **Choose game profile**, pick the game and slot, then select **Open profile**.
4. Check the integrity result. If checks block editing, restore a known-good backup.
5. Use **Find a property** to find a field, change it, then select **Preview changes**.
6. Select **Write edited copy**. If the file did not save, select **Download edited copy**.

Your original file stays unchanged. The editor writes a separate copy with the checksums repaired and unedited data preserved.

## Create a fresh Super Mario World or Zelda save

[Create game saves in the browser](create-game-saves-browser.md) generates fresh saves for Super Mario World and The Legend of Zelda: A Link to the Past without a template:

1. Open [Save Editor](https://rom-weaver.com/rom-save-editor) and choose the **Find & browse** tab.
2. Select the game card or its **File 1** button. Super Mario World opens one file at Yoshi's House with the original initial movement flags, a matching backup, and two empty slots.
3. A new Zelda: A Link to the Past save has one file named `LINK`, three hearts, no acquired equipment, a valid backup, and two empty slots.

The game card and **File 1** button write the same bytes for Super Mario World. For Zelda they write the same two profiles too, but the game card shows named equipment, inventory, and progress choices while **File 1** shows raw numeric codes and raw name glyphs. Every other SNES game, and the other files of these two games, need a game-made template.

## Integrity and backups

Super Mario World checks the file checksum and its backup. An edit rewrites both copies of each edited file and preserves unedited files; one valid copy can repair its damaged twin.

A Link to the Past checks three primary files and their duplicate copies. The profiles require a valid primary file. They accept a stale backup and replace it from the repaired primary after an edit, but they do not recover a damaged primary from its backup.

Each game validates the checksums and copies it covers. A damaged or invalid slot blocks editing. Editable fields and omissions are listed in the [schema catalog](../../data/save-schemas/README.md).

## Troubleshooting

| What you see | What to do |
| --- | --- |
| **The game could not be identified.** | Select **Choose game profile** and pick the title and slot if it is listed. An unsupported game or a hack save stays unsupported. |
| The game is listed, but its profile will not open | Check that the save is the game's own save, has the expected size, and comes from the supported region. A profile for another slot or game rejects the file. |
| Integrity checks fail | Restore a known-good backup. The editor does not repair damaged sections; for A Link to the Past, a damaged primary file cannot be recovered from its backup here. |
| A Super Mario World or Zelda edit refuses a value | Some values must stay within the game's stored limits. Read the message and use an allowed value. |
| A fresh save is not offered for the game | Among Super Nintendo games, fresh generation exists only for Super Mario World and A Link to the Past. Use a save made by the game as your starting file in the Save Editor; [Create game saves in the browser](create-game-saves-browser.md) lists all fresh saves. |
| A ROM hack save does not open | The editor lists retail games only. A hack save opens only if it passes the retail game's checks, and passing them does not prove the hack uses the same data locations. |

## Test the edited save

Load the copy in your emulator, or select **Choose ROM and test** to play it in the browser Emulator. [Test the edited copy](edit-game-saves.md#test-the-edited-copy) covers both. Keep your original save until the edited copy loads and its changed values appear in the game.

## Related

- [How to use the online game save editor](edit-game-saves.md): recognition, safety checks, and backups for every supported game.
- [Edit Mario saves](edit-mario-saves-browser.md) and [edit Zelda saves](edit-zelda-saves-browser.md): Super Mario World, Super Mario RPG, and A Link to the Past.
- [Create game saves in the browser](create-game-saves-browser.md): fresh Super Mario World and A Link to the Past saves.
- [Convert game saves](convert-game-saves-browser.md): change a save's format or size for another emulator.
- [Save Editor support](../reference/save-editor.md#super-nintendo): all 22 titles, profiles, and recognition rules.
- [Edit a game save from the CLI](cli-save.md): the same edits from a terminal.
