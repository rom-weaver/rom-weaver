# Convert ROMs and disc images in the browser

Convert compatible ROMs and disc images to Compressed Hunks of Data (CHD), Dolphin disc format (RVZ), or Z3DS.

Extract those formats and archives into raw files. Each conversion runs locally in your browser without uploads.

The same page converts game saves: select **Saves** above the drop zone, then follow [Convert game saves](convert-game-saves-browser.md).

Use [Compress](convert-roms-browser.md) to select archive entries or bundle files into ZIP or 7z. Use [Extract](extract-files-browser.md) to choose which extracted files to download.

<!-- START doctoc -->
## Table of contents

- [Add a file](#add-a-file)
- [Choose the output](#choose-the-output)
- [Download the result](#download-the-result)

<!-- END doctoc -->

## Add a file

1. Open [Convert](https://rom-weaver.com/convert-files).
2. Under **ROMs and files**, add a ROM, a disc image, or a compressed file. For BIN/CUE or GDI, add the sheet and every track together.

A Wii disc in the [NFS format](../reference/formats.md#container-and-compression-formats) is a set of files. Add its `hif_*.nfs` parts and `htk.bin` together.

For split Wii Backup File System (WBFS) discs on FAT32, add the `.wbfs` file. Include every numbered part (`.wbf1`, `.wbf2`, …).

## Choose the output

1. In **Output**, pick a format. A raw file lists the formats it can be compressed to. A compressed file or archive lists **Raw / extracted**. A `.cia` file starts on [**CCI**](convert-cia-to-cci-browser.md).
2. Change the output filename if you want.
3. For a compressed format, open **Options** to change the codec or level.
4. Select **Convert**.

To change a patch's format, such as IPS to BPS, choose **Open in Create** and [convert the patch](convert-patch-format-browser.md) with its original ROM. Convert itself only packs a patch into ZIP or 7z.

A multi-track disc written as BIN/CUE, ZIP, or 7z has a **Split BIN by track** switch in **Options**. Leave it off for one BIN, or turn it on for one BIN per track. CHD output has no switch.

Convert does not chain steps. To convert CHD to RVZ, extract the ISO first. Then convert the ISO to RVZ.

## Download the result

1. The result downloads when it is ready.
2. A conversion that produces several files, such as a BIN/CUE disc, downloads as one ZIP.
3. For another copy, select **Download again**.
4. If the result did not save, select the **Download** button. This can happen in an installed iOS web app.

Changing the input or output options clears the result. Leaving the page also clears it.
