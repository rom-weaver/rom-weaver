# Decode ECM CD images to BIN online

Decode a `.bin.ecm` or `.ecm` CD image to its original `.bin` in your browser, with the same output as `unecm`. Your file stays on your device.

ECM (Error Code Modeler) stores a CD image without the parts that can be rebuilt. Extract restores the sectors and checks the checksum stored inside the file. For other formats, use [Convert files](convert-files-browser.md).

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
2. Add one `.bin.ecm` or `.ecm` file to **Archive**, or choose it with **Choose an archive or disc image** on this page, or drop it here.
3. Wait until **Files** shows the decoded file. Extract removes the `.ecm` suffix only: `Disc (USA).bin.ecm` becomes `Disc (USA).bin`.
4. Keep the file selected, select **Download 1 file**, and save it.

If your source is named `Disc.ecm` with no `.bin` before it, Extract writes `Disc` without an extension. Rename the downloaded file to `Disc.bin` before using it. Keep the matching `.cue` sheet beside the `.bin` and keep its original filename.

The decoded bytes match `unecm` output. Mode 2 sectors are written as 2336-byte sectors without the sync and header, as `unecm` writes them. Extract rebuilds the sync, mode byte, EDC, and ECC of the sectors that ECM removed. It fails without writing an output if the decoded data does not match the checksum stored in the file.

## Decode in Convert

1. Open [Convert](https://rom-weaver.com/convert-files).
2. Add the `.bin.ecm` or `.ecm` file under **ROMs and files**.
3. In **Output**, keep **Raw / extracted**.
4. Select **Convert**. The decoded file downloads when it is ready; if it did not save, select the **Download** button.

Convert removes only the `.ecm` suffix here too.

## Compress the BIN to CHD

After decoding, follow [Convert BIN/CUE to CHD](convert-to-chd-browser.md#convert-a-bincue-disc-to-chd) if your emulator reads CHD. Add the `.bin` and its matching `.cue`, if you have one, to **Compress** and choose `.chd`.

With a complete `.cue`, `.chd` is offered once every track the sheet names is added. For a lone `.bin`, `.chd` is offered only when the file is a whole number of 2048- or 2352-byte sectors and passes the browser's CD content check. Otherwise **Output** offers `.zip` and `.7z`; a whole-sector `.bin` that rom-weaver identifies as a GameCube, Wii, or Nintendo 3DS image also offers `.rvz` or `.z3ds`. The [CHD converter guide](convert-to-chd-browser.md#add-the-disc) explains the rules.

## If the conversion fails

| What you see | What to do |
| --- | --- |
| **is not an archive or disc image that Extract can open** | The file is not an ECM image, or it was renamed. Get the original file. Add the `.bin.ecm` file itself, not a `.cue` or `.bin` beside it. |
| A notice that the file is **not an ecm image** and is missing its signature | The file is not ECM data or its header is damaged. Copy or download it again. |
| **ecm checksum mismatch** | The decoded data does not match the checksum stored in the file. The copy is damaged or incomplete; compare its size with the source and copy or download it again. |
| The ECM stream ends before its end marker and checksum | The file is cut short. Get the complete `.ecm` file. |
| `.chd` is missing from **Output** | Add the matching `.cue` with every track it names, or check that the decoded `.bin` is a whole number of CD sectors that passes the disc check. A 2336-byte Mode 2 image may not match the browser's CD rules; use [native compression](work-with-archives.md#compress-a-rom-or-disc-image-instead). |
| The page runs out of memory or storage | Close other heavy tabs and free disk space, or use [native extraction](work-with-archives.md#extract-an-archive). |

## Check the result

Extract already verifies the ECM file's own checksum while decoding. To check that you decoded the right disc, add the output `.bin` to [Checksum file](https://rom-weaver.com/file-checksum) and compare its CRC32, MD5, or SHA-1 with the expected dump checksum.

With **Auto extract** checked, Checksum file opens a `.bin.ecm` and shows the decoded image's checksums, which should match your extracted `.bin`. Clear **Auto extract** to checksum the `.ecm` file itself; that value differs from the `.bin` because the container bytes are different.

Test the `.bin` and its `.cue` in your emulator before removing the `.ecm`. The [format reference](../reference/formats.md#container-and-compression-formats) lists ECM and CHD support limits.
