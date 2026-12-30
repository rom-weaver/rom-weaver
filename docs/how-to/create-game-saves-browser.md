# Create game saves in the browser

Create a fresh save, edit its properties, and download a copy. Fresh saves are available for some profiles; see the [save editor reference](../reference/save-editor.md).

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

**Find & browse** also lists every other supported game. The editor asks you to drop your own save for those games. It does the same for other files of the games above.

1. Open [Save Editor](https://rom-weaver.com/rom-save-editor).
2. Select the **Find & browse** tab above the drop zone. Type in **Search games** or pick a system to narrow the list.
3. Select the game's card or its **File 1** button. The editor opens the new save. For Zelda, **File 1** gives raw numeric codes.
4. Change the properties you need. **Find a property** filters the fields. Fields outside the filter keep their pending edits.
5. Select **Preview changes**, then **Write edited copy**. **Write edited copy** writes the file and starts the download where the browser allows it. The button then reads **Download edited copy**; select it to save the file again. Without edits, write the default save directly. Change the output name or extension in step **3**. Under **Options**, set **Compression** to **ZIP** or **7z** to write the save in an archive.
6. Select **Choose ROM and test**. In the Emulator, add the ROM for that game. It starts the ROM with the save.

A new Zelda save has one file named `LINK`, three hearts, and two empty slots. Change **File 1 player name** to rename it.

A new Super Mario World save has one file at Yoshi's House and two empty slots.

The card and its **File 1** button write the same bytes. For Zelda, the card offers named choices such as equipment. **File 1** offers raw numeric codes instead. For Super Mario World both open the same properties. [The reference](../reference/save-editor.md#save-generation) has the details.

## Start from an existing save

Follow [Edit a game save](edit-game-saves.md) for recognition, previews, downloads, and testing with a matching ROM. The input stays unchanged.

The [support reference](../reference/save-editor.md) lists the games, editable fields, and generation limits. For terminal commands, use [Create saves with the CLI](create-game-saves-cli.md).
