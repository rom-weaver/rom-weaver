# Convert game saves in the browser

Change a save's file format or size so that another emulator or a flashcart can load it. Conversion works for any game on the supported systems, including games that the Save Editor cannot edit.

Use the game's own save, not an emulator save state. Conversion never changes the files you add.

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
3. Under **Convert to**, choose the **Save format** that the other emulator or flashcart uses. To take a save out of a `.dsv`, `.sps`, or other wrapper, choose **Raw save**.
4. Change the output name if you need to, then select **Convert**. The download starts where the browser allows it. Select the button again to save the file again.

The [conversion reference](../reference/save-editor.md#save-conversion) lists every format and what each one accepts.

## Move a DS save between DeSmuME and a flashcart

1. Add the DeSmuME `.dsv` and choose **Raw save**. The download is the `.sav` that a flashcart or another emulator reads.
2. To go back, add the `.sav` and choose **DeSmuME (.dsv)**.

If DeSmuME has no save chip of that size, set **Save size** to the size of the game's save chip.

## Convert Nintendo 64 saves

1. Add all the save files of one game together: `.eep`, `.sra`, `.fla`, and `.mpk`. **Mupen64Plus combined save (.srm)** is already selected.
2. If the files come from a flashcart or a cartridge dump, turn on **Swap byte order between flashcart and emulator**.
3. Select **Convert**.

To go back, add the `.srm`. **Separate Nintendo 64 files** is already selected, and the files download as a ZIP. For a flashcart, turn on both **Swap byte order between flashcart and emulator** and **Write one file per Controller Pak**.

A DexDrive `.n64` file has the extension of a ROM, so the page moves it to **ROMs and files**. Select **Saves** before you add it.

## Make a GameShark SP save

1. Add the raw save and choose **GameShark SP save (.sps)**.
2. Under **Game Boy Advance ROM**, choose the ROM the save belongs to. The save file names its game, and emulators check that name.
3. Select **Convert**.

For **GameShark SP snapshot (.gsv)**, choose an existing `.gsv` of the same game instead of a ROM.

## Split or fill a memory card

1. Add the card. For a PlayStation card, choose **PlayStation single saves (.mcs)** or **PS3 PlayStation saves (.psv)**. For a PlayStation 2 card, choose **PlayStation 2 single saves (.psu)**. For a GameCube card, choose **GameCube saves (.gci)**.
2. Select **Convert**. Several saves download as one ZIP.

To put a PlayStation 2 export (such as `.max`, `.cbs`, or `.psu`) onto a card, add it. **PlayStation 2 memory card (.ps2)** is already selected. Under **Existing save in this format (optional)**, choose the card to add it to. Without one, the save goes onto a new card.

## Make a RetroArch save

1. Add the save and choose **RetroArch save, by system**.
2. Choose the **System**. For a Genesis game, also choose the ROM so that the save's byte layout is checked.
3. Select **Convert**.

You can skip this step for the [ROM Emulator](test-roms-in-browser.md#load-a-save-from-another-emulator), which converts a dropped save.

## Change a save's size

1. Add the save and choose **Raw save**.
2. Set **Save size** to the size the flashcart expects.
3. Select **Convert**. A larger size is padded. A smaller size only removes unused space.

If the bytes past the new size hold data, the conversion stops. Check that you picked the right size. Turn on **Cut data that doesn't fit** only to drop data that you know is extra, such as a clock record that an emulator adds.

## Check the converted save

Keep the original save. Load the converted file in the target emulator or flashcart and check your progress before you replace anything.

For terminal commands, use [Convert game saves with the CLI](convert-game-saves-cli.md).
