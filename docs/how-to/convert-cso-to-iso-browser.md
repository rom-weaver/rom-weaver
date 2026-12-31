# Decompress CSO or ZSO to ISO online

Unpack PSP and PS2 CSO or ZSO disc images to ISO locally in your browser, including CSO version 2. Files stay on your device.

CSO and ZSO store one disc ISO in compressed blocks that emulators can read directly. Extract writes a plain `.iso` locally without uploading your game. For command-line steps, see [Create a CSO or ZSO from an ISO](work-with-archives.md#create-a-cso-or-zso-from-an-iso).

<!-- START doctoc -->
## Table of contents

- [Extract the ISO](#extract-the-iso)
- [Convert instead](#convert-instead)
- [Create a CSO or ZSO](#create-a-cso-or-zso)
- [If the conversion fails](#if-the-conversion-fails)
- [Check the result](#check-the-result)

<!-- END doctoc -->

## Extract the ISO

To start right here, select **Choose an archive or disc image** on this page, or drop your `.cso`, `.ciso`, or `.zso` file onto the page.

1. Or open [Extract](https://rom-weaver.com/extract-files) and add one `.cso`, `.ciso`, or `.zso` file to **Archive**.
2. Wait until **Files** shows your `.iso`, keeping your source filename (with `.iso` at the end).
3. Keep the ISO checked, select **Download 1 file**, and save the `.iso`.

Extract opens one disc image per run, including CSO v0–v2 and ZSO v0–v1 for PSP and PS2 ISO discs. Neither format holds CD audio tracks.

A `.ciso` file can be either a PSP CSO or a GameCube CISO. rom-weaver checks the inside of the file automatically to tell them apart. For a GameCube `.ciso`, follow [Convert WBFS, GCZ, WIA, or CISO to ISO](convert-wbfs-to-iso-browser.md).

## Convert instead

1. Open [Convert](https://rom-weaver.com/convert-files).
2. Make sure **ROMs and files** is selected, then add one `.cso`, `.ciso`, or `.zso` file to **Inputs**.
3. In **Output**, keep **Raw / extracted**.
4. Select **Convert & download** and save the `.iso` when it downloads. If it did not save, select **Download again** (or the filename download button).

Convert only unpacks `.cso` and `.zso` files to **Raw / extracted** in a single run. To convert a CSO or ZSO to CHD, extract the `.iso` first, then follow the [CHD converter](convert-to-chd-browser.md).

## Create a CSO or ZSO

1. Open [Compress](https://rom-weaver.com/compress-files) (or [Convert](https://rom-weaver.com/convert-files)).
2. Add one standard `.iso` file.
3. In **Output**, choose `.cso` or `.zso`.
4. Select **Compress & download** (or **Convert & download**) and save the file when it downloads.

CSO and ZSO only work with standard `.iso` disc images (such as PSP or PS2 DVD ISOs), not CD `.bin`/`.cue` tracks. GameCube, Wii, and Xbox discs do not offer `.cso` or `.zso` because their emulators and tools do not use them.

To make a CHD instead, extract the `.iso` first and follow [Convert ISO or BIN/CUE to CHD](convert-to-chd-browser.md). For supported CSO/ZSO versions, codecs, and block sizes, see the [CSO and ZSO output reference](../reference/formats.md#cso-and-zso-output).

## If the conversion fails

| What you see | What to do |
| --- | --- |
| **is not an archive or disc image that Extract can open** | The file is not a CSO or ZSO inside, or its filename is wrong. Download or copy the original file again. |
| Extract reports an invalid CSO or ZSO header | The file is damaged or uses an unsupported layout. Compare its size with the source, then copy or download it again. |
| Extract reports an **Unsupported CSO version** | The file uses a newer version than this reader supports (above CSO v2 or ZSO v1). Get a standard copy. |
| A GameCube `.ciso` did not work as expected | GameCube CISO uses a different format. Follow [Convert WBFS, GCZ, WIA, or CISO to ISO](convert-wbfs-to-iso-browser.md), or extract it with [Extract files](extract-files-browser.md). |
| `.cso` or `.zso` is missing from **Output** | The input must be one standard `.iso` disc image (not CD `.bin`/`.cue` tracks). GameCube, Wii, and Xbox discs do not offer them. |
| The page runs out of memory or storage | Close other heavy tabs and free disk space, or use [native extraction](work-with-archives.md#extract-an-archive). |

## Check the result

Add the unpacked `.iso` to [Checksum file](https://rom-weaver.com/file-checksum). Compare its checksum (digital fingerprint) with the expected `.iso` checksum in a known-good game database like Redump, not with the `.cso` or `.zso` checksum.

With **Auto extract** checked, Checksum file also reads the `.iso` inside a `.cso` or `.zso` and shows its checksums. Uncheck **Auto extract** to check the compressed file itself.

Keep your `.cso` or `.zso` until the `.iso` opens cleanly in your emulator. PPSSPP reads CSO directly, PCSX2 reads CSO and ZSO, and Open PS2 Loader reads ZSO. [Choosing a compression format](../explanation/compression-formats.md) compares these formats with CHD and RVZ.
