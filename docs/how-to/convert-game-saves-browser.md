# Convert game saves in the browser

Change a save's format or size for another emulator or flashcart. Works for any game on supported systems, even if the Save Editor cannot edit its fields.

Use the game's normal in-game save file (such as `.sav` or `.srm` saved inside the game), not an emulator quick-save state. Conversion never changes the files you add.

<!-- START doctoc -->
## Table of contents

- [Convert a save](#convert-a-save)
- [Move a DS save between DeSmuME and a flashcart](#move-a-ds-save-between-desmume-and-a-flashcart)
- [Convert Nintendo 64 saves](#convert-nintendo-64-saves)
- [Make a GameShark SP save](#make-a-gameshark-sp-save)
- [Split or fill a memory card](#split-or-fill-a-memory-card)
- [Make a RetroArch save](#make-a-retroarch-save)
- [Change a save's size](#change-a-saves-size)
- [Check the converted save](#check-the-converted-save)

<!-- END doctoc -->

## Convert a save

1. Open [Convert save](https://rom-weaver.com/convert-save). It is the [Convert](https://rom-weaver.com/convert-files) page with **Saves** selected.
2. Drop the save, or select **Add files**. You can also drop a save on the home page and select **Convert the save**.
3. Under **Convert to**, choose the **Save format** your target emulator or flashcart uses. To pull a plain save out of a `.dsv`, `.sps`, or other emulator or cheat-device save file, choose **Raw save**.
4. Change the output name if needed, then select **Convert**. The download starts where your browser allows it. Select the button again to save another copy.

The [conversion reference](../reference/save-editor.md#save-conversion) lists every format and what each one accepts.

## Move a DS save between DeSmuME and a flashcart

1. Add the DeSmuME `.dsv` file and choose **Raw save**. The download is a plain `.sav` file that a flashcart or another emulator reads.
2. To convert back, add the `.sav` file and choose **DeSmuME (.dsv)**.

DeSmuME only accepts the exact save file sizes used by real DS cartridges (such as `256 KiB` or `512 KiB`). If DeSmuME rejects your file when **Keep the current size** is selected, set **Save size** to the size that game originally uses.

## Convert Nintendo 64 saves

1. Add all the save files of one game together: `.eep`, `.sra`, `.fla`, and `.mpk`. **Mupen64Plus combined save (.srm)** is already selected.
2. If the files come from a flashcart or cartridge dumper (which can store bytes in a different order than emulators), turn on **Swap byte order between flashcart and emulator**.
3. Select **Convert**.

To convert back, add the `.srm` file. **Separate Nintendo 64 files** is selected automatically, and the files download together in a ZIP. For a flashcart, turn on **Swap byte order between flashcart and emulator**. Also turn on **Write one file per Controller Pak** to split each N64 controller memory card (Controller Pak) into its own file.

An old transfer-device save such as a DexDrive `.n64` file shares its extension with N64 ROMs, so the page switches to **ROMs and files**. Select **Saves** above the drop area before adding it.

## Make a GameShark SP save

1. Add the plain `.sav` file and choose **GameShark SP save (.sps)**.
2. Under **Game Boy Advance ROM**, choose the ROM the save belongs to. The save file stores the game's title, and emulators check it.
3. Select **Convert**.

For **GameShark SP snapshot (.gsv)**, choose an existing `.gsv` file of the same game under **Existing save in this format** instead of a ROM.

## Split or fill a memory card

1. Add the memory card file. For PlayStation, choose **PlayStation single saves (.mcs)** or **PS3 PlayStation saves (.psv)**. For PlayStation 2, choose **PlayStation 2 single saves (.psu)**. For GameCube, choose **GameCube saves (.gci)**.
2. Select **Convert**. Multiple saves download together as one ZIP.

To put a PlayStation 2 export (such as `.max`, `.cbs`, or `.psu`) onto a memory card, add it. **PlayStation 2 memory card (.ps2)** is already selected. Under **Existing save in this format (optional)**, choose the card to add it to. Without one, the save goes onto a new card.

## Make a RetroArch save

1. Add the save and choose **RetroArch save, by system**.
2. Choose the **System**. For **Genesis, Mega Drive, and 32X**, also choose your ROM under **Genesis, Mega Drive, or 32X ROM (optional)** so the save layout is checked.
3. Select **Convert**.

You can skip this step for rom-weaver's [Emulator](emulator-saves-browser.md#load-a-save-from-another-emulator), which automatically converts compatible saves when you load them.

## Change a save's size

1. Add the save and choose **Raw save**.
2. Set **Save size** to the size the flashcart or emulator expects.
3. Select **Convert**. Making a save larger adds blank space at the end. Making it smaller removes only unused empty space.

If real save data sits at the end of the file, conversion stops so nothing is lost. Check that you picked the right size. Only turn on **Cut data that doesn't fit** if you know the extra data at the end is harmless, such as extra clock data added by an emulator.

## Check the converted save

Keep the original save. Load the converted file in your target emulator or flashcart. Check your progress before replacing anything.

For terminal commands, use [Convert game saves with the CLI](convert-game-saves-cli.md).
