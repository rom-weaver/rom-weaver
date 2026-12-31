# Create game saves in the browser

Create a fresh save, edit its properties, and download a copy. Fresh saves are available for five games; see the [save editor reference](../reference/save-editor.md).

For Pokémon, [edit a save made by the game](edit-pokemon-saves-browser.md).

<!-- START doctoc -->
## Table of contents

- [Create a fresh save](#create-a-fresh-save)
- [Start from an existing save](#start-from-an-existing-save)

<!-- END doctoc -->

## Create a fresh save

The editor can make a new save for five games:

- Super Mario World
- The Legend of Zelda: A Link to the Past
- Super Mario 64 (Mario A)
- Mario Kart 64
- GoldenEye 007 (File 1)

**Find & browse** also lists every other supported game. For those games—and for other slots of the five games above—the editor asks you to drop your own save.

1. Open [Save Editor](https://rom-weaver.com/rom-save-editor).
2. Select the **Find & browse** tab above the drop zone. Type in **Search games** or pick a system to narrow the list.
3. Select the game's card. For *The Legend of Zelda: A Link to the Past*, select the game's card for named choices like equipment; only select **File 1** if you want raw numeric codes.
4. Change the properties you need. Use **Find a property** to filter the list; hidden fields still keep your pending edits.
5. Optional: Under **3 Write**, change the output filename or extension, or open **Options** and set **Compression** to **ZIP** or **7z** to download the save inside an archive.
6. Select **Preview changes** (if you made edits), then select **Write edited copy**. This creates the file and starts the download where your browser allows it. The button then reads **Download edited copy** if you need to save another copy.
7. Select **Choose ROM and test** (or **Play with this save** if a matching ROM is already open in the Emulator). In the Emulator, add the ROM for that game to play with your new save.

A new Zelda save starts with one file named `LINK`, three hearts, and two empty slots. If you opened the Zelda game card, change **File 1 player name** to rename it. If you opened **File 1**, it shows **Name glyph 1 code** through **Name glyph 6 code** instead.

A new Super Mario World save starts with one file at Yoshi's House and two empty slots.

For both Super Mario World and Zelda, the game card and **File 1** write the exact same bytes. For Super Mario World, both show the same fields. See [Save generation](../reference/save-editor.md#save-generation) for details.

## Start from an existing save

Follow [Edit a game save](edit-game-saves.md) to open your own save, preview edits, download a copy, and test it with a matching ROM. Your original file stays unchanged.

The [support reference](../reference/save-editor.md) lists all supported games, editable fields, and limits. For terminal commands, use [Create saves with the CLI](create-game-saves-cli.md).
