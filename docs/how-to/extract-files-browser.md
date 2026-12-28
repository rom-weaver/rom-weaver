# Extract CHD, RVZ, Z3DS, and ROM archives online

Unzip or unpack ROM archives such as ZIP, 7z and RAR, CHD and RVZ disc images, or Z3DS, ZCCI, ZCXI, ZCIA, and Z3DSX files in your browser. Download files without uploads.

To change the container instead, follow [How to compress ROMs to CHD, RVZ or Z3DS](convert-roms-browser.md). For terminal procedures, see the [CLI archive guide](work-with-archives.md).

To decompress a GameCube or Wii disc, follow [Convert RVZ to ISO](convert-rvz-to-iso-browser.md).

To decompress Nintendo 3DS files, follow [Extract Z3DS, ZCCI, ZCXI, ZCIA, and Z3DSX](extract-z3ds-browser.md). A `.cia` package is not an archive. To turn it into a cartridge image, use Convert as described in [CIA to CCI](convert-cia-to-cci-browser.md).

<!-- START doctoc -->
## Table of contents

- [Extract an archive](#extract-an-archive)
- [Download the files](#download-the-files)
- [Merge or split a disc's BIN files](#merge-or-split-a-discs-bin-files)
- [Convert CHD to ISO or BIN/CUE](#convert-chd-to-iso-or-bincue)

<!-- END doctoc -->

## Extract an archive

1. Open [Extract](https://rom-weaver.com/extract-files).
2. Add one archive or disc image to **Archive**, or choose it with **Choose an archive or disc image** on this page, or drop it here to open Extract with it.
3. Wait for extraction to finish. rom-weaver also extracts archives found inside the file.

Extract opens one archive per run. If you add several files at once, it extracts the first and names the others it skipped; add them in another run.

For a Wii disc in the [NFS format](../reference/formats.md#container-and-compression-formats), add `hif_000000.nfs`, the remaining `hif_*.nfs` parts, and `htk.bin` together in the same file selection or drop. Wait for the ISO to appear in **Files**.

For a WBFS disc split for FAT32, add the `.wbfs` file and every `.wbf1`, `.wbf2`, ... part together in the same file selection or drop.

If a part is missing, Extract reports that the `.wbfs` file is shorter than its WBFS header says. A WBFS drive image that holds several games fails with "Only single WBFS discs are supported".

To stop a long extraction, cancel it from the progress bar. Select **Extract again** to restart it.

## Download the files

1. In **Files**, select the files you need.
2. Select **Download 1 file**, or **Download N files as ZIP** for several files.
3. For one file, save the download.
4. For a ZIP, wait while it is written. The browser then saves it.
5. If the ZIP did not save, select **Download `<name>.zip`**. This can happen in an installed iOS web app.

The extracted files stay in this browser until you add another file or leave the page.

The [container table](../reference/formats.md#container-and-compression-formats) lists the formats that can be read.

## Merge or split a disc's BIN files

1. Open [Extract](https://rom-weaver.com/extract-files).
2. Add a `.cue` or `.gdi` file together with every file it names, or add one CD `.chd` or PS1 `.pbp` file.
3. Extract may ask **What do you want to do with this disc?**. It may say this page can't use these files. Choose **Stay on Extract files** (**Open it here anyway.**) to merge or split them here.
4. Wait for the disc card, which lists the tracks, and for **Files** to fill. With the switch off, the disc comes out as one BIN and a CUE.
5. For one BIN per track, open **Options** in **Files** and turn on **Split BIN by track**. Extract writes the files again.
6. [Download the files](#download-the-files), and keep the sheet with its BIN files.

A disc with one track has no switch. If the card marks a file as missing, add the sheet again with that file.

A split GDI stays a GDI. A merged one becomes a CUE, which some Dreamcast emulators may not load.

## Convert CHD to ISO or BIN/CUE

Follow [Convert CHD to ISO, BIN/CUE, or GDI](extract-chd-browser.md) for CHD decompression.
