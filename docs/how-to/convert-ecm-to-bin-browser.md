# Decode ECM CD images to BIN online

Decode a `.bin.ecm` or `.ecm` CD image back to a standard `.bin` disc file in your browser. Your file stays on your device.

ECM shrinks CD images by removing disc data that can be rebuilt later. Extract restores that data and checks the file for errors. For other formats, use [Convert files](convert-files-browser.md).

<!-- START doctoc -->
## Table of contents

- [Extract the BIN](#extract-the-bin)
- [Decode in Convert](#decode-in-convert)
- [Compress the BIN to CHD](#compress-the-bin-to-chd)
- [If the conversion fails](#if-the-conversion-fails)
- [Check the result](#check-the-result)

<!-- END doctoc -->

## Extract the BIN

1. Open [Extract](https://rom-weaver.com/extract-files).
2. Add one `.bin.ecm` or `.ecm` file to **Archive**. Use **Choose an archive or disc image** on this page, or drop the file here.
3. Wait until **Files** shows the decoded file. Extract removes the `.ecm` ending only: `Disc (USA).bin.ecm` becomes `Disc (USA).bin`.
4. Keep the file checked, select **Download 1 file**, and save it.

This restores the standard `.bin` disc file your emulator needs and checks its built-in error check. If the file is damaged, Extract stops without saving a broken output.

If your source file is named `Disc.ecm` without `.bin`, Extract writes `Disc` with no file extension. Rename the saved file to `Disc.bin` before using it. Keep the matching `.cue` sheet (the text index file listing the disc's tracks) beside the `.bin`, using its original filename.

The decoded file matches `unecm` output byte for byte, including 2336-byte Mode 2 sectors.

## Decode in Convert

1. Open [Convert](https://rom-weaver.com/convert-files).
2. Add the `.bin.ecm` or `.ecm` file to **Inputs** (under **ROMs and files**).
3. In **Output**, keep **Raw / extracted**.
4. Select **Convert & download** (or **Convert** on some mobile browsers). The decoded file downloads when ready. If it did not auto-save, select the **Download again** (or **Download**) button shown with the filename.

Convert removes only the `.ecm` ending here too.

## Compress the BIN to CHD

After decoding, follow [Convert BIN/CUE to CHD](convert-to-chd-browser.md#convert-a-bincue-disc-to-chd) if your emulator reads `.chd`. Add the `.bin` and its matching `.cue` sheet (if you have one) to **Compress**, then choose **.chd**.

With a complete `.cue` sheet, **.chd** appears once every track listed in the sheet is added. A lone `.bin` without a `.cue` only offers **.chd** if it has standard 2048- or 2352-byte sectors and passes the browser's CD check.

A bare `.bin` decoded from a Mode 2 ECM file (2336-byte sectors) often lacks its `.cue` sheet and fails that single-file check. Without a matching `.cue`, **Output** offers **.zip** and **.7z** (or **.rvz** for a recognized GameCube or Wii disc). If you have no `.cue` file, use [native compression](work-with-archives.md#compress-a-rom-or-disc-image-instead).

## If the conversion fails

| What you see | What to do |
| --- | --- |
| **is not an archive or disc image that Extract can open** | The file is not an ECM image, or it was renamed. Get the original file. Add the `.bin.ecm` file itself, not a `.cue` or `.bin` beside it. |
| A notice that the file is **not an ecm image** and is missing its signature | The file is not ECM data or its header is damaged. Copy or download it again. |
| **ecm checksum mismatch** | The decoded data does not match the checksum (digital fingerprint) stored inside the file. Your copy is damaged or incomplete, so copy or download it again. |
| The ECM stream ends before its end marker and checksum | The file is cut short. Get the complete `.ecm` file. |
| **.chd** is missing from **Output** | Add the matching `.cue` sheet with every track it names. Without a `.cue`, a 2336-byte Mode 2 `.bin` fails the browser's single-file CD check; use [native compression](work-with-archives.md#compress-a-rom-or-disc-image-instead). |
| The page runs out of memory or storage | Close other heavy tabs and free disk space, or use [native extraction](work-with-archives.md#extract-an-archive). |

## Check the result

Extract verifies the ECM file's built-in checksum while decoding. To check your output against a game database, add the decoded `.bin` to [Checksum file](https://rom-weaver.com/file-checksum) and paste the expected value into **Compare with an expected checksum**.

With **Auto extract** checked, Checksum file decodes a `.bin.ecm` automatically so its checksums match your extracted `.bin`. Clear **Auto extract** to checksum the compressed `.ecm` file itself, which gives a different value.

Test the `.bin` and its `.cue` in your emulator before removing the `.ecm`. The [format reference](../reference/formats.md#container-and-compression-formats) lists ECM and CHD support limits.
