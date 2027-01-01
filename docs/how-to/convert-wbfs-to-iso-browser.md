# Convert WBFS, GCZ, WIA, or CISO to ISO

Unpack Wii and GameCube WBFS, GCZ, WIA, and CISO disc files to ISO locally in your browser. Files stay on your device.

- Split `.wbfs` + `.wbf1` set? Use [Extract](#extract-the-iso) first to get an `.iso`.
- Single unsplit `.wbfs` straight to `.rvz`? Use [Convert](#convert-to-iso-instead) (or [Compress](#compress-to-rvz)).
- Single `.gcz`, `.wia`, or GameCube `.ciso`? Use [Extract](#extract-the-iso) or [Convert](#convert-to-iso-instead) to get an `.iso`, then compress to `.rvz`.

<!-- START doctoc -->
## Table of contents

- [Extract the ISO](#extract-the-iso)
- [Convert to ISO instead](#convert-to-iso-instead)
- [Compress to RVZ](#compress-to-rvz)
- [If the conversion fails](#if-the-conversion-fails)
- [Check the result](#check-the-result)

<!-- END doctoc -->

## Extract the ISO

For one single `.wbfs`, `.gcz`, `.wia`, or GameCube `.ciso` file, select **Choose an archive or disc image** on this page, or drop the file onto the page. That picker only selects one file, so if your game is a split `.wbfs` + `.wbf1` set, open [Extract](https://rom-weaver.com/extract-files) directly instead.

1. Open [Extract](https://rom-weaver.com/extract-files).
2. Add one `.wbfs`, `.gcz`, `.wia`, or GameCube `.ciso` file to **Archive**.
3. For a split FAT32 `.wbfs` set, select or drop the `.wbfs` file together with all `.wbf1`, `.wbf2`, … parts at the same time so Extract can join them.
4. Wait until **Files** shows `<name>.iso`, keeping your source filename (with `.iso` at the end).
5. Keep the ISO checked, select **Download 1 file**, and save the `.iso`.

Extract handles one disc per run. Wait until your download finishes before adding another file. Split WBFS sets only work in Extract; other browser tools take a single unsplit `.wbfs` file.

GameCube `.ciso` shares its file extension with PSP CSO. ROM Weaver checks the inside of the file automatically to tell them apart. If you have a PSP `.ciso`, use [Decompress CSO or ZSO to ISO](convert-cso-to-iso-browser.md).

## Convert to ISO instead

1. Open [Convert](https://rom-weaver.com/convert-files).
2. Make sure **ROMs and files** is selected, then add one single unsplit `.wbfs`, `.gcz`, `.wia`, or GameCube `.ciso` file to **Inputs**.
3. In **Output**, keep **Raw / extracted** for an `.iso` (or choose `.rvz` for a single unsplit `.wbfs`). Change the filename if you want.
4. Select **Convert & download**.
5. Your file downloads when ready. If it did not save, select **Download again** (or the filename download button).

Convert runs one step at a time. To turn a `.gcz`, `.wia`, or GameCube `.ciso` into `.rvz`, unpack its `.iso` first, then compress that `.iso`.

## Compress to RVZ

1. Open [Compress](https://rom-weaver.com/compress-files) or [Convert](https://rom-weaver.com/convert-files).
2. Add your unpacked `.iso` (or one single unsplit `.wbfs` in Convert).
3. In **Output**, choose `.rvz`. (Only GameCube and Wii discs offer `.rvz`, including trimmed ISOs.)
4. Enter a filename without the extension if you want. Keep the default settings, or open **Options** to adjust them.
5. Select **Compress & download** or **Convert & download**, then save the `.rvz` when ready. If it did not save, select **Download again** (or the filename download button).

Convert shows `.rvz` whenever you add a single unsplit `.wbfs` file, and checks whether the disc is valid when it runs.

In Compress, `.wbfs`, `.gcz`, `.wia`, and GameCube `.ciso` open like archives. Select the disc entry and select **Add 1 file** (not **Keep packed**), then choose `.rvz`. A split `.wbfs` set must be unpacked to `.iso` first.

See [Convert ISO to RVZ](convert-to-rvz-browser.md) for compression options and block size limits.

## If the conversion fails

| What you see | What to do |
| --- | --- |
| **is not an archive or disc image that Extract can open** | Extract does not recognize the file inside. Make sure it is `.wbfs`, `.gcz`, `.wia`, or GameCube `.ciso`. A PSP `.ciso` belongs on the [CSO and ZSO page](convert-cso-to-iso-browser.md). |
| **failed to open wbfs source** (or `gcz`, `wia`, or `gc-ciso`) with **Unknown disc format** or **Invalid disc header** | The file is incomplete, damaged, or not a valid disc of that type. Compare its size with your source and copy or download it again. |
| **is shorter than its WBFS header says** | A split set is missing a part. Select or drop the `.wbfs` file and every `.wbf1`, `.wbf2`, … part together in one step. |
| **and its parts are longer than its WBFS header says** | Remove any `.wbf` part from another game, then extract again. |
| **Only single WBFS discs are supported** | The file is a multi-game WBFS drive backup. Extract handles one game per `.wbfs` file, so use a file that holds only one game. |
| `.rvz` is missing from **Output** | Use a single unpacked GameCube or Wii `.iso`, or add the disc inside a single container via **Add 1 file** in Compress (not **Keep packed**). A split `.wbfs` set must become an `.iso` first. |
| The page runs out of memory or storage | Close other heavy tabs and free disk space, or use [native compression](work-with-archives.md#compress-a-rom-or-disc-image-instead). |

## Check the result

Add the unpacked `.iso` to [Checksum file](https://rom-weaver.com/file-checksum). Compare its checksum (digital fingerprint) with the expected GameCube or Wii game checksum, not with the `.wbfs`, `.gcz`, `.wia`, or `.ciso` file's checksum.

With **Auto extract** checked, Checksum file also reads the `.iso` inside a single container file. Uncheck **Auto extract** to check the container file itself. For a split WBFS set, check the unpacked `.iso`.

Keep your original file until you test the `.iso` in your emulator. If you compressed to `.rvz`, you can [unpack the RVZ back to ISO](convert-rvz-to-iso-browser.md) and compare both ISO checksums—RVZ is lossless, so they will match.

To patch the game, follow [Patch a GameCube or Wii game](patch-gamecube-wii-games-browser.md). For other inputs, see [Extract files](extract-files-browser.md) or [Convert files](convert-files-browser.md). The [container table](../reference/formats.md#container-and-compression-formats) lists every supported disc format, and [Choosing a compression format](../explanation/compression-formats.md) compares RVZ with CHD and archives.
