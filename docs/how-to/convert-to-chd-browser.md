# CHD converter: ISO or BIN/CUE to CHD online

Convert PS1, PS2, PSP, or Dreamcast ISO, BIN/CUE, or GDI discs to CHD online. No chdman install is needed, and files stay local.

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

To start right here, select **Choose an ISO or CUE/BIN disc** on this page, or drop your disc files onto the page. That picker filters `.iso`, `.cue`, and `.bin` files. For a `.gdi` disc, drop the `.gdi` and all its track files onto this page, or add them directly in Compress.

1. Open [Compress](https://rom-weaver.com/compress-files?output=chd).
2. Add your `.iso`, or add the `.cue` or `.gdi` sheet together with every track file it lists.
3. Keep only that single disc's files in **Inputs**.

You can also add a `.zip` or `.7z` archive directly without unzipping it first. Select the ISO or the complete CUE/BIN set inside, then select **Add 1 file** (or **Add 2 files**, etc.).

If you add a single `.bin` file, Compress asks for its `.cue` sheet and any other track files. Once every needed file is in **Inputs**, Compress selects `.chd` automatically unless you already picked another format.

For a CD with music or voice lines, be sure to include all audio tracks. See [Convert a BIN/CUE disc to CHD](#convert-a-bincue-disc-to-chd) below.

## Create the CHD

1. In **Output**, make sure `.chd` is selected in the format dropdown.
2. Keep the name beside `.chd`, or type a new filename without the extension.
3. Keep the default settings, or open **Options** to adjust compression.
4. Select **Compress & download** and wait for the browser to finish.
5. Your `.chd` file downloads when ready. If it did not save, select **Download again** (or the filename download button).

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

CHD only works with complete CD, Dreamcast GD-ROM, or DVD disc images, not cartridge files or renamed `.bin` files. **Output** only offers `.chd` when **Inputs** holds a compatible disc. Other inputs offer `.zip` or `.7z` (and `.rvz` for GameCube or Wii discs, even when trimmed).

For hard-disk or raw `.bin` images, choose `.chd` as the **Apply** or **Weave** output instead. For other input types, see [native compression](work-with-archives.md#compress-a-rom-or-disc-image-instead) and the [formats reference](../reference/formats.md#container-and-compression-formats).

## Convert a BIN/CUE disc to CHD

A cue sheet (`.cue`) is a plain text file that lists a disc's track filenames and order. A two-track CD dump often looks like this.

- `game.cue`
- `game (Track 1).bin`
- `game (Track 2).bin`

Add all three files to **Inputs** and choose `.chd`. Enter `game` as the output filename, then select **Compress & download**. Both tracks pack into `game.chd`.

If the cue sheet lists only one `.bin` file, add just that `.bin` and the `.cue`.

If `.chd` is missing from **Output**, check the files in **Inputs**.

- Add every track file that the cue sheet lists.
- Restore any renamed track to the exact name inside the `.cue` file (letter case and folders do not matter).
- If two tracks share a base name, rename them and open the `.cue` file in Notepad or TextEdit to update the listed `.bin` names to match.
- Remove any extra `.cue` sheet or any file that the sheet does not list.
- Add the `.cue` sheet if you only added a `.bin` file.

## If the conversion fails

| What you see | What to do |
| --- | --- |
| `.chd` is missing from **Output** | For a CD, check the [cue sheet and its tracks](#convert-a-bincue-disc-to-chd). For an ISO or single BIN, the file must be a complete disc image (a whole number of 2048- or 2352-byte disc sectors) and pass the disc check in the [formats reference](../reference/formats.md#container-and-compression-formats). Renaming a `.bin` to `.iso` does not convert it. |
| A `.bin` offers only `.zip` and `.7z` | Add its `.cue` sheet. Cartridge `.bin` files cannot become a CHD. |
| An Xbox `.xiso` offers no `.chd` option | Xbox XISO images cannot be stored as CHD. Use [Trim](trim-roms-browser.md) to rebuild a smaller `.xiso`, or choose `.7z` in **Output**. |
| The page runs out of memory or storage | Close other heavy tabs and free disk space, or use [native compression](work-with-archives.md#create-a-chd-from-a-cuebin-set). |

## Check compatibility and storage

CHD shrinks disc files while keeping the full disc layout. Emulator support varies by console and emulator version.

Leave free space on your device for the source files, browser working space, output file, and download. Browser storage limits and memory vary by device, and space savings are not guaranteed. For repeated memory or storage errors, use [native compression](work-with-archives.md#create-a-chd-from-a-cuebin-set).

Before deleting your original disc, test the `.chd` in your emulator. You can also extract it and compare DVD ISO checksums (digital fingerprints) in [Checksum file](https://rom-weaver.com/file-checksum). Only compare CD track checksums when both copies use the same track layout (one combined `.bin` vs separate `.bin` files per track).

To test the workflow safely first, try the [synthetic disc tutorial](../tutorials/patch-compressed-disc.md). To patch a PS2 game before compressing, [patch the disc](patch-ps2-games-browser.md) and choose `.chd` as the output.

To unpack a CHD later, follow [Convert CHD to ISO, BIN/CUE, or GDI](extract-chd-browser.md). [Choosing a compression format](../explanation/compression-formats.md) compares CHD with RVZ and archives.
