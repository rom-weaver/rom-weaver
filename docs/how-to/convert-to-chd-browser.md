# CHD converter: ISO or BIN/CUE to CHD online

Compress ISO or BIN/CUE disc images to CHD locally in your browser. Use this CHD converter without uploads or an account.

<a id="convert-iso-or-bincue-to-chd-online"></a>

<a id="compress-iso-or-bincue-to-chd-online"></a>

<!-- START doctoc -->
## Table of contents

- [Add the disc](#add-the-disc)
- [Create the CHD](#create-the-chd)
- [Convert a BIN/CUE disc to CHD](#convert-a-bincue-disc-to-chd)
- [If the conversion fails](#if-the-conversion-fails)
- [Check compatibility and storage](#check-compatibility-and-storage)

<!-- END doctoc -->

## Add the disc

1. Open [Compress](https://rom-weaver.com/compress-files?output=chd).
2. Add the `.iso`, or add the `.cue` or `.gdi` sheet with every referenced track file.
3. Keep only that disc's files in **Inputs**.

On this page, use **Choose an ISO or CUE/BIN disc**, or drop the disc here. An ISO, or a cue sheet with every track it names, opens Compress. **CHD** is selected once the files can make one. The same holds when you open Compress from this page's links. A different **Output** choice of yours is kept.

A single `.bin` also opens Compress. It asks for its `.cue` sheet and every other track. **CHD** is selected once they are all added.

For a CD, include the audio tracks. See [Convert a BIN/CUE disc to CHD](#convert-a-bincue-disc-to-chd).

For a single ISO or BIN, **CHD** requires whole 2048- or 2352-byte sectors. A single BIN must also pass the [CD content check](../reference/formats.md#container-and-compression-formats). A cartridge BIN offers only **ZIP** and **7z**. Renaming BIN to ISO does not convert sectors.

If the ISO size fails that check, you can still choose **ZIP** or **7z**. Recognized GameCube and Wii images also offer **RVZ**, even when trimmed.

**Compress** creates CHDs only from CD, GD-ROM, and DVD images. Other disc image extensions can go into **ZIP** or **7z** archives.

For hard-disk or raw BIN images, choose **CHD** as the **Apply** or **Weave** output. For other inputs, see [native compression](work-with-archives.md#compress-a-rom-or-disc-image-instead) and the [formats reference](../reference/formats.md).

## Create the CHD

1. In **Output**, choose **CHD**.
2. Keep the name beside `.chd` or enter a new name without the extension.
3. Keep the default codecs, or open **Options** to change compression settings.
4. Select **Compress & download** and wait for the result.
5. The `.chd` file downloads when it is ready. If it did not save, select the **Download** button.

The output picker offers CHD only for compatible disc inputs. Changing an extension does not convert the disc.

For an image inside ZIP or 7z, add the archive to Compress. Select the ISO or the complete CUE/BIN set, then select **Add N files**.

<figure class="docs-screenshot">
  <picture data-docs-screenshot-theme="light">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/compress-chd-mobile-light.avif" width="1170" height="1382">
    <source type="image/avif" srcset="../screenshots/compress-chd-desktop-light.avif" width="1770" height="1209">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/compress-chd-mobile-light.webp" width="1170" height="1382">
    <img src="../screenshots/compress-chd-desktop-light.webp" alt="Compress with a cue sheet, its BIN track, and CHD selected in the light theme" width="1770" height="1209" loading="lazy" decoding="async">
  </picture>
  <picture data-docs-screenshot-theme="dark">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/compress-chd-mobile-dark.avif" width="1170" height="1382">
    <source type="image/avif" srcset="../screenshots/compress-chd-desktop-dark.avif" width="1770" height="1209">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/compress-chd-mobile-dark.webp" width="1170" height="1382">
    <img src="../screenshots/compress-chd-desktop-dark.webp" alt="Compress with a cue sheet, its BIN track, and CHD selected in the dark theme" width="1770" height="1209" loading="lazy" decoding="async">
  </picture>
  <figcaption>A practice cue sheet and its track, with CHD selected.</figcaption>
</figure>

## Convert a BIN/CUE disc to CHD

A CD dump often has one `.cue` sheet and one `.bin` file per track. A two-track disc looks like this.

- `game.cue`
- `game (Track 1).bin`
- `game (Track 2).bin`

Add all three files to **Inputs** and choose **CHD**. Enter `game` as the output filename, then select **Compress & download**. Both tracks download in `game.chd`.

If the sheet names a single `.bin`, add just that file and the `.cue`.

The cue sheet names and orders the tracks. If **CHD** is missing, check the files in **Inputs**.

- Add every track the cue sheet names.
- Restore any renamed track to the name in the sheet. Matching ignores letter case and folders.
- Rename tracks that share a base name, and update the sheet to match.
- Remove a second sheet and any file the sheet does not name.
- Add the `.cue` when you added only a `.bin`.

## If the conversion fails

| What you see | What to do |
| --- | --- |
| **CHD** is missing from **Output** | For a CD, check the [cue sheet and its tracks](#convert-a-bincue-disc-to-chd). For an ISO, the size must be a whole number of 2048- or 2352-byte sectors, so an incomplete copy can fail. |
| A `.bin` offers only **ZIP** and **7z** | Add its `.cue` sheet. A cartridge BIN cannot become a CHD. |
| The page runs out of memory or storage | Close other heavy tabs and free disk space, or use [native compression](work-with-archives.md#create-a-chd-from-a-cuebin-set). |

## Check compatibility and storage

CHD can reduce disc storage while preserving the disc layout. Emulator support varies by system and emulator version.

Allow space for source, staged tracks, output, and download. Browser quotas and memory vary by device; compression savings are not guaranteed. For repeated memory/storage errors, use [native compression](work-with-archives.md#create-a-chd-from-a-cuebin-set).

Before deleting sources, extract the CHD and test it in your emulator. Compare DVD ISO checksums with [Checksum file](https://rom-weaver.com/file-checksum); compare CD tracks only with matching split/combined layouts. The [synthetic disc tutorial](../tutorials/patch-compressed-disc.md) supplies known bytes for practice.

To change a PS2 game first, [patch the disc](patch-ps2-games-browser.md); Apply can save it as CHD.

To reverse this workflow, follow [Convert CHD to ISO, BIN/CUE, or GDI](extract-chd-browser.md). [Choosing a compression format](../explanation/compression-formats.md) compares CHD with RVZ and archives.
