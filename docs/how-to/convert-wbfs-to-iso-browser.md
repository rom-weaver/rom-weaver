# Convert WBFS, GCZ, WIA, or CISO to ISO

Decompress Wii and GameCube WBFS, GCZ, WIA, and CISO discs to ISO in your browser, then compress the ISO to RVZ. Files stay on your device.

These containers hold one GameCube or Wii disc. Extract writes the raw `.iso` without uploading it, and Convert can do the same or write RVZ from a whole `.wbfs`. For other inputs, use [Extract files](extract-files-browser.md) or [Convert files](convert-files-browser.md).

<!-- START doctoc -->
## Table of contents

- [Extract the ISO](#extract-the-iso)
- [Convert to ISO instead](#convert-to-iso-instead)
- [Compress to RVZ](#compress-to-rvz)
- [If the conversion fails](#if-the-conversion-fails)
- [Check the result](#check-the-result)

<!-- END doctoc -->

## Extract the ISO

1. Open [Extract](https://rom-weaver.com/extract-files).
2. Add one `.wbfs`, `.gcz`, `.wia`, or GameCube `.ciso` file to **Archive**, or choose it with **Choose an archive or disc image** on this page, or drop it here.
3. For a split FAT32 `.wbfs` set, add the `.wbfs` file and every `.wbf1`, `.wbf2`, … part in the same selection or drop on the Extract page. Extract joins the parts; the guide picker on this page takes one file.
4. Wait until **Files** shows `<name>.iso`, using the source filename as the stem.
5. Keep the ISO selected, select **Download 1 file**, and save the `.iso` file.

Extract accepts one disc per run. Add another file only after the download finishes. Split WBFS sets work in Extract; other browser workflows take a single `.wbfs` file.

GameCube `.ciso` shares its extension with PSP CSO, but the two use different layouts. rom-weaver detects the layout from the file header. A PSP CSO belongs in [Decompress CSO or ZSO to ISO](convert-cso-to-iso-browser.md).

## Convert to ISO instead

1. Open [Convert](https://rom-weaver.com/convert-files).
2. Under **ROMs and files**, add one `.wbfs`, `.gcz`, `.wia`, or GameCube `.ciso` file.
3. In **Output**, keep **Raw / extracted** for an ISO. Change the filename if you want.
4. Select **Convert**. The `.iso` downloads when it is ready; if it did not save, select the **Download** button.

For a whole `.wbfs` file, **Output** also offers `.rvz`. Convert does not chain steps: to turn a `.gcz`, `.wia`, or GameCube `.ciso` into RVZ, extract its ISO first, then compress the ISO.

## Compress to RVZ

1. Open [Compress](https://rom-weaver.com/compress-files) or [Convert](https://rom-weaver.com/convert-files).
2. Add the extracted ISO.
3. In **Output**, choose `.rvz`. For an ISO in Compress or Convert, `.rvz` appears only when rom-weaver identifies the disc as GameCube or Wii, including a trimmed ISO. Convert offers `.rvz` for a whole `.wbfs` file by its extension and reports an error if the file is not a valid WBFS disc.
4. Enter a filename if you want, keep the compression settings or open **Options**, and select **Compress** or **Convert**.
5. Save the `.rvz` when the download finishes.

A whole `.wbfs` can go straight to RVZ in Convert: add it, choose `.rvz`, and select **Convert**. In Compress, `.wbfs`, `.gcz`, `.wia`, and GameCube `.ciso` open like archives: select the disc entry and choose **Add 1 file** rather than **Keep packed**, then choose `.rvz`. A split `.wbfs` set must be extracted to ISO first. See [Convert ISO to RVZ](convert-to-rvz-browser.md) for block sizes and compression options.

## If the conversion fails

| What you see | What to do |
| --- | --- |
| **is not an archive or disc image that Extract can open** | Extract does not recognise the file as a supported disc container. Check that it is `.wbfs`, `.gcz`, `.wia`, or a GameCube `.ciso`; a PSP `.ciso` is handled by [CSO and ZSO to ISO](convert-cso-to-iso-browser.md). Get the original file if the name is right. |
| The page reports **failed to open wbfs source** (or `gcz`, `wia`, or `gc-ciso`) with a disc format error such as **Unknown disc format** or **Invalid disc header** | The file is not a valid container of that type, or it is incomplete or damaged. Compare its size with the source, then copy or download it again. |
| **is shorter than its WBFS header says** | A split set is missing a part. Add the `.wbfs` file and every `.wbf1`, `.wbf2`, … part from the same set together in one selection or drop. |
| **and its parts are longer than its WBFS header says** | Remove any `.wbf` part that does not belong to this set, then extract again. |
| **Only single WBFS discs are supported** | The file is a whole WBFS drive image with several games. Extract accepts one game per `.wbfs`; get a single-game dump. |
| `.rvz` is missing from **Output** | Use a single extracted ISO, or a whole disc container in Compress without **Keep packed**. The file must be a GameCube or Wii disc, and a split `.wbfs` set must become an ISO first. |
| The page runs out of memory or storage | Close other heavy tabs and free disk space, or use [native compression](work-with-archives.md#compress-a-rom-or-disc-image-instead). |

## Check the result

Add the extracted `.iso` to [Checksum file](https://rom-weaver.com/file-checksum) and compare its checksum with the expected GameCube or Wii dump, not with the `.wbfs`, `.gcz`, `.wia`, or `.ciso` hash. With **Auto extract** checked, Checksum file reads the ISO inside a single container too; clear it to checksum the container file itself. For a split WBFS set, checksum the extracted ISO.

Keep the source until you test the ISO in your emulator. If you compressed to RVZ, [decompress the RVZ back to ISO](convert-rvz-to-iso-browser.md) and compare the two ISO checksums. RVZ is lossless, so they match. To change the game, follow [Patch a GameCube or Wii game](patch-gamecube-wii-games-browser.md).

The [container table](../reference/formats.md#container-and-compression-formats) lists every supported disc container. [Choosing a compression format](../explanation/compression-formats.md) compares RVZ with CHD and archives.
