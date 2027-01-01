# Extract CHD, RVZ, Z3DS, and ROM archives online

Unzip ZIP, 7z, and RAR archives. Extract CHD and RVZ discs, or Z3DS, ZCCI, ZCXI, ZCIA, and Z3DSX files. Everything runs in your browser without uploads.

<!-- START doctoc -->
## Table of contents

- [Extract an archive](#extract-an-archive)
- [Download the files](#download-the-files)
- [Merge or split a disc's BIN files](#merge-or-split-a-discs-bin-files)
- [Convert CHD to ISO or BIN/CUE](#convert-chd-to-iso-or-bincue)
- [See also](#see-also)

<!-- END doctoc -->

## Extract an archive

1. Open [Extract](https://rom-weaver.com/extract-files), or if you are reading this guide on rom-weaver, select **Choose an archive or disc image** (or drop a file onto this page to open Extract with it).
2. Add one archive or disc image under **Archive**.
3. Wait for extraction to finish. rom-weaver also extracts archives found inside the file.

Extract opens one archive per run. If you add several files at once, it extracts the first and names the others it skipped; add them in another run.

For a Wii disc in the [NFS format](../reference/formats.md#container-and-compression-formats), add `hif_000000.nfs`, the remaining `hif_*.nfs` parts, and `htk.bin` together in one file selection or drop, then wait for the ISO to appear in **Files**.

If a Wii `.wbfs` game is split into multiple files, select the `.wbfs` file together with all `.wbf1`, `.wbf2`, ... parts in the same file selection or drop. If a part is missing, Extract reports that the file is shorter than expected. A WBFS drive image that holds several games fails with "Only single WBFS discs are supported".

To stop a long extraction, cancel it from the progress bar. Select **Extract again** to restart it.

## Download the files

1. In **Files**, all extracted files start checked by default. Uncheck any you do not want, or leave everything checked.
2. Select **Download 1 file**, or **Download N files as ZIP** for several files.
3. For one file, save the download.
4. For a ZIP, wait while it is written. The browser then saves it.
5. If the ZIP did not save, select **Download `<name>.zip`**. This can happen in an installed iOS web app.

A file whose name Windows or an SD card would refuse gets a [clean name](../reference/cli.md#file-names). For example, `Zelda: Majora's Mask` becomes `Zelda - Majora's Mask`. The file names inside a `.cue`, `.gdi`, or `.m3u` change to match. To write another character or keep the original names, turn on **Advanced** in Settings and use **File names**.

The extracted files stay in this browser until you add another file or leave the page.

The [container table](../reference/formats.md#container-and-compression-formats) lists the formats that can be read.

## Merge or split a disc's BIN files

1. Open [Extract](https://rom-weaver.com/extract-files).
2. Add a `.cue` or `.gdi` file together with every `.bin` or track file it names. You can also add one CD `.chd` or PlayStation `.pbp` file.
3. Extract may ask **What do you want to do with this disc?** and note that this page can't use these files. Loose `.cue`/`.bin` discs normally open in Convert, so it is safe to choose **Stay on Extract files** (**Open it here anyway.**) to merge or split them here.
4. Wait for the track list and **Files** to appear. With **Split BIN by track** off, the disc extracts as one `.bin` and one `.cue` file.
5. For one `.bin` per track, open **Options** in **Files** and turn on **Split BIN by track**. Extract writes the files again.
6. [Download the files](#download-the-files), and keep the `.cue` (or `.gdi`) file in the same folder as its `.bin` files.

A disc with one track has no **Split BIN by track** switch. If the track list marks a file as missing, add the `.cue` or `.gdi` file again together with that file.

A split GDI stays a GDI. A merged one becomes a CUE, which some Dreamcast emulators may not load.

## Convert CHD to ISO or BIN/CUE

Follow [Convert CHD to ISO, BIN/CUE, or GDI](extract-chd-browser.md) for CHD decompression.

## See also

- Change container format: [How to compress ROMs to CHD, PBP, RVZ or Z3DS](convert-roms-browser.md) or the [CLI archive guide](work-with-archives.md).
- Decompress GameCube or Wii discs: [Convert RVZ to ISO](convert-rvz-to-iso-browser.md).
- Decompress Nintendo 3DS files: [Extract Z3DS, ZCCI, ZCXI, ZCIA, and Z3DSX](extract-z3ds-browser.md). A `.cia` package is not an archive; convert it to a cartridge image with [CIA to CCI](convert-cia-to-cci-browser.md).
