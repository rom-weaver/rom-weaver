# Decompress CSO or ZSO to ISO online

Decompress PSP and PS2 CSO or ZSO disc images to ISO in your browser. CSO version 2 is included. Files stay on your device.

CSO and ZSO store one ISO as compressed blocks. An emulator or console can read any sector without unpacking the image. Extract writes a plain `.iso` locally. For terminal procedures, see [Create a CSO or ZSO from an ISO](work-with-archives.md#create-a-cso-or-zso-from-an-iso).

<!-- START doctoc -->
## Table of contents

- [Extract the ISO](#extract-the-iso)
- [Convert instead](#convert-instead)
- [Create a CSO or ZSO](#create-a-cso-or-zso)
- [If the conversion fails](#if-the-conversion-fails)
- [Check the result](#check-the-result)

<!-- END doctoc -->

## Extract the ISO

1. Open [Extract](https://rom-weaver.com/extract-files).
2. Add one `.cso`, `.ciso`, or `.zso` file to **Archive**. Use **Choose an archive or disc image** on this page, or drop the file here.
3. Wait until **Files** shows `<name>.iso`, using the source filename as the stem.
4. Keep the ISO selected, select **Download 1 file**, and save the `.iso` file.

Extract opens one image per run. It reads CSO versions 0 through 2, and ZSO versions 0 or 1. Version 2 supports deflate, raw, and LZ4 blocks. The LZ4 layouts match `maxcso` version 2 output and the `ciso` crate's length-prefixed layout.

A ZSO uses LZ4 blocks. Both formats hold a 2048-byte-sector disc image, such as a PSP or PS2 ISO. Neither holds audio tracks.

A `.ciso` file can be a PSP CSO or a GameCube CISO. rom-weaver detects the layout from the header. A GameCube `.ciso` is covered by [Convert WBFS, GCZ, WIA, or CISO to ISO](convert-wbfs-to-iso-browser.md).

## Convert instead

1. Open [Convert](https://rom-weaver.com/convert-files).
2. Add one `.cso`, `.ciso`, or `.zso` file under **ROMs and files**.
3. In **Output**, keep **Raw / extracted**.
4. Select **Convert & download** and save the `.iso` when it downloads.

Convert offers only **Raw / extracted** for a CSO or ZSO input. It does not turn one into CHD or RVZ in the same run. To compress the extracted ISO to CHD, follow the [CHD converter](convert-to-chd-browser.md).

## Create a CSO or ZSO

1. Open [Compress](https://rom-weaver.com/compress-files).
2. Add one `.iso` file.
3. In **Output**, choose `.cso` or `.zso`.
4. Select **Compress & download** and save the file when it downloads.

[Convert](https://rom-weaver.com/convert-files) offers the same two outputs for an `.iso`. The file must hold a whole number of 2048-byte sectors, and a raw 2352-byte CD track is refused. A GameCube or Wii disc offers neither output, because no software for those consoles reads them. For the terminal, follow [Create a CSO or ZSO from an ISO](work-with-archives.md#create-a-cso-or-zso-from-an-iso).

For a compressed disc the browser can create, extract the ISO first. Then use [Convert ISO or BIN/CUE to CHD](convert-to-chd-browser.md) when your emulator reads CHD. RVZ accepts only GameCube and Wii discs. The [CSO and ZSO output reference](../reference/formats.md#cso-and-zso-output) lists the codecs, block sizes, and limits.

## If the conversion fails

| What you see | What to do |
| --- | --- |
| **is not an archive or disc image that Extract can open** | The file is not a CSO or ZSO, or its name is wrong. Get the original file again. |
| Extract reports an invalid CSO or ZSO header | The file is damaged or does not use a supported block layout. Compare its size with the source. Then copy or download it again. |
| Extract reports an **Unsupported CSO version** | The file declares a version this reader does not support. A CSO above version 2 is unsupported. So is a ZSO above version 1. Get a standard copy. |
| A GameCube `.ciso` did not work as expected | GameCube CISO uses a different layout. Follow [Convert WBFS, GCZ, WIA, or CISO to ISO](convert-wbfs-to-iso-browser.md), or extract it with [Extract files](extract-files-browser.md). |
| `.cso` or `.zso` is missing from **Output** | The input must be one `.iso` with a whole number of 2048-byte sectors. GameCube, Wii, and Xbox discs do not offer them. |
| The page runs out of memory or storage | Close other heavy tabs and free disk space, or use [native extraction](work-with-archives.md#extract-an-archive). |

## Check the result

Add the extracted `.iso` to [Checksum file](https://rom-weaver.com/file-checksum). Compare it with the expected ISO checksum for your game. Do not compare it with the `.cso` or `.zso` checksum.

With **Auto extract** checked, Checksum file also reads the ISO inside a `.cso` or `.zso`. It shows the ISO's checksums. Clear **Auto extract** to checksum the compressed file itself.

The ISO inside is what your emulator or console loads. Compare that ISO value with a dump database.

Keep the CSO or ZSO until the ISO opens in your emulator. PPSSPP reads CSO directly, PCSX2 reads CSO and ZSO, and Open PS2 Loader reads ZSO. [Choosing a compression format](../explanation/compression-formats.md) compares these formats with CHD and RVZ.
