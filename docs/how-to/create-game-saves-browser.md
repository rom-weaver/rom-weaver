# Create game saves in the browser

Create a Super Mario World or Zelda save, edit its properties, and download a copy. For Pokémon, [edit a save made by the game](edit-gen3-saves.md).

<!-- START doctoc -->
## Table of contents

- [Create a fresh save](#create-a-fresh-save)
- [Start from an existing save](#start-from-an-existing-save)

<!-- END doctoc -->

## Create a fresh save

1. [Enable beta tools](browser-settings.md#enable-beta-tools), then open [Save Editor](https://rom-weaver.com/rom-save-editor).
2. Select the **Find & browse** tab above the drop zone. Type in **Search games** or pick a system to narrow the list.
3. Select the game's card. The editor opens the new file. If the card has a **File 1 only** button, select it instead to edit File 1 alone. For Zelda this gives raw numeric codes.
4. Change the properties you need. **Find a property** filters the fields. Fields outside the filter keep their pending edits.
5. Select **Preview changes**, then **Write edited copy**. **Write edited copy** writes the file and starts the download where the browser allows it. When it does not, the button changes to **Download edited copy**. Select it to save the file. Without edits, write the default save directly. Change the output name or extension in step **0x03**. Under **Options**, set **Compression** to **ZIP** or **7z** to write the save in an archive.
6. Select **Choose ROM and test**. On Test, add the ROM for that game. The editor opens the ROM with the save.

A new Zelda save has one file named `LINK`, three hearts, and two empty slots. Change **File 1 player name** to rename it.

A new Super Mario World save has one file at Yoshi's House and two empty slots.

The card and its **File 1 only** button write the same bytes. The choice matters for Zelda: the card offers named choices such as equipment, and **File 1 only** offers raw numeric codes instead. For Super Mario World both open the same properties. [The reference](../reference/save-editor.md#save-generation) has the details.

## Start from an existing save

Follow [Edit a game save](edit-gen3-saves.md) for recognition, previews, downloads, and testing with a matching ROM. The input stays unchanged.

The [support reference](../reference/save-editor.md) lists the games, editable fields, and generation limits. For terminal commands, use [Create saves with the CLI](create-game-saves-cli.md).
