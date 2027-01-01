# Convert ROMs and disc images in the browser

Convert ROMs, disc images, 3DS files, and game saves between formats locally in your browser without uploads.

Supported formats include CD and console disc images (ISO, BIN/CUE, CHD), GameCube and Wii discs (RVZ, WBFS), Nintendo 3DS files (Z3DS, CIA, CCI), uncompressed (raw) files, and game saves.

The same page converts game saves: select **Saves** above the drop zone, then follow [Convert game saves](convert-game-saves-browser.md).

An archive stays whole here. To pick files inside it, select **Choose files inside** on the archive. [Compress](convert-roms-browser.md) asks for them as soon as you add one. Use [Extract](extract-files-browser.md) to choose which extracted files to download.

<!-- START doctoc -->
## Table of contents

- [Add a file](#add-a-file)
- [Choose the output](#choose-the-output)
- [Download the result](#download-the-result)

<!-- END doctoc -->

## Add a file

1. Open [Convert](https://rom-weaver.com/convert-files).
2. Under **ROMs and files**, add a ROM, a disc image, or a compressed file. For a multi-file disc (BIN/CUE or GDI), add the `.cue` (or `.gdi`) file together with all of its `.bin` (or track) files.

A Wii disc in the [NFS format](../reference/formats.md#container-and-compression-formats) is a set of files. Add its `hif_*.nfs` parts and `htk.bin` together.

If a Wii `.wbfs` game is split into multiple parts, add the `.wbfs` file together with all of its `.wbf1`, `.wbf2`, ... parts.

## Choose the output

1. In **Output**, pick a format. Uncompressed files list formats you can compress them into, compressed files and archives list **Raw / extracted**, loose `.bin`/`.cue` disc sets list **.bin/.cue**, and a `.cia` file starts on [**CCI**](convert-cia-to-cci-browser.md).
2. Change the output filename if you want.
3. For a compressed format, open **Options** to adjust the compression method (codec) or strength (level), or leave the defaults.
4. Select **Convert & download**.

If you add a patch file (such as IPS or BPS), select **Open in Create** in the notice that appears. Then [convert the patch](convert-patch-format-browser.md) with its original ROM. Convert itself only packs a patch into ZIP or 7z.

For multi-track BIN/CUE, ZIP, or 7z output, **Options** has a **Split BIN by track** switch. See [merge or split BIN/CUE disc images](merge-bin-cue-browser.md).

Convert does not chain steps. To convert CHD to RVZ, extract the ISO first, then convert the ISO to RVZ.

## Download the result

1. The result downloads when it is ready.
2. A conversion that produces several files, such as a BIN/CUE disc, downloads as one ZIP.
3. For another copy, select **Download again**.
4. If the result did not save (which can happen in an installed iOS web app), select the download button showing the output filename and size (or **Download** on a phone).

Changing the input or output options clears the result. Leaving the page also clears it.
