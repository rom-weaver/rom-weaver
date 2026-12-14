# Convert ROMs and disc images in the browser

Convert a raw ROM or disc image to CHD, RVZ, or Z3DS, or turn a CHD, RVZ, Z3DS, or archive back into raw files. Convert runs one step per run, in your browser, without uploads.

To pick files inside an archive or build a ZIP or 7z of several files, follow [Compress files in the browser](convert-roms-browser.md). To choose which extracted files to download, follow [Extract files in the browser](extract-files-browser.md).

<!-- START doctoc -->
## Table of contents

- [Add a file](#add-a-file)
- [Choose the output](#choose-the-output)
- [Download the result](#download-the-result)

<!-- END doctoc -->

## Add a file

1. Open [Convert](https://rom-weaver.com/convert-files).
2. Add a ROM, a disc image, or a compressed file. For BIN/CUE or GDI, add the sheet and every track together.

For an NFS disc, add the `hif_*.nfs` parts and `htk.bin` together. For a WBFS disc split for FAT32, add the `.wbfs` file and every `.wbf1`, `.wbf2`, ... part together.

## Choose the output

1. In **Output**, pick a format. A raw file lists the formats it can be compressed to. A compressed file or archive lists **Raw / extracted**.
2. Change the output filename if you want.
3. For a compressed format, open **Options** to change the codec or level.
4. Select **Convert**.

A multi-track CD CHD asks whether to extract one merged BIN or one BIN per track.

Convert does not chain steps. To turn a CHD into an RVZ, convert it to raw files first, then convert the ISO.

## Download the result

1. Select **Download** when the output is ready.
2. A conversion that produces several files, such as a BIN/CUE disc, downloads as one ZIP.
3. If the ZIP did not save, select **Download** again. This can happen in an installed iOS web app.

The output stays in this browser until you change the input or the output options, or leave the page.
