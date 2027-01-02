# Convert CHD to ISO, BIN/CUE, or GDI online

Convert PS2, PSP, PS1, or Dreamcast CHD files to ISO, BIN/CUE, or GDI online. No chdman install is needed, and files stay local.

DVDs unpack to ISO. CDs unpack to BIN/CUE. Dreamcast GD-ROMs unpack to BIN/CUE by default, or to GDI when **Split BIN by track** is on.

<a id="extract-chd-to-iso-bincue-or-gdi-online"></a>

<!-- START doctoc -->
## Table of contents

- [Extract the disc](#extract-the-disc)
- [Download the disc files](#download-the-disc-files)
- [If the conversion fails](#if-the-conversion-fails)
- [Check the result and storage](#check-the-result-and-storage)

<!-- END doctoc -->

## Extract the disc

To start right here, select **Choose a CHD or RVZ file** on this page, or drop your `.chd` file onto the page.

1. Or open [Extract](https://rom-weaver.com/extract-files) and add one `.chd` file to **Archive**.
2. Wait until the unpacked files appear in **Files**. A CD or GD-ROM comes out as one `.bin` and one `.cue` file by default.
3. For multi-track CDs or Dreamcast GD-ROMs, **Options** appears in **Files** with **Split BIN by track**. Leave it off for most CD emulators, or turn it on if your tool or Dreamcast emulator needs one `.bin` per track (or `.gdi` tracks).

Extract handles one disc image at a time. You can cancel from the progress bar, and select **Extract again** to re-run with a changed track layout.

<figure class="docs-screenshot">
  <picture data-docs-screenshot-theme="light">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/extract-chd-mobile-light.avif" width="1170" height="1790">
    <source type="image/avif" srcset="../screenshots/extract-chd-desktop-light.avif" width="1770" height="1176">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/extract-chd-mobile-light.webp" width="1170" height="1790">
    <img src="../screenshots/extract-chd-desktop-light.webp" alt="Extract with a practice CHD and its disc files in the light theme" width="1770" height="1176" loading="lazy" decoding="async">
  </picture>
  <picture data-docs-screenshot-theme="dark">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/extract-chd-mobile-dark.avif" width="1170" height="1790">
    <source type="image/avif" srcset="../screenshots/extract-chd-desktop-dark.avif" width="1770" height="1176">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/extract-chd-mobile-dark.webp" width="1170" height="1790">
    <img src="../screenshots/extract-chd-desktop-dark.webp" alt="Extract with a practice CHD and its disc files in the dark theme" width="1770" height="1176" loading="lazy" decoding="async">
  </picture>
  <figcaption>The practice CHD and the files Extract wrote from it.</figcaption>
</figure>

## Download the disc files

All unpacked files are selected by default.

1. For a DVD (one `.iso` file), select **Download 1 file**.
2. For a CD or GD-ROM, keep the `.cue` or `.gdi` sheet and all its track files selected, then select the ZIP download button (such as **Download 2 files as ZIP**).
3. When the ZIP finishes, the browser saves it. If it did not save, select **Download `<name>.zip`**.
4. Unzip the downloaded file before opening the disc.
5. Open the `.iso`, `.cue`, or `.gdi` file in your emulator (not a `.bin` track file).

Keep the `.cue` or `.gdi` sheet and its track files in the same folder with their original filenames. Not every CHD can become an ISO, and renaming a `.bin` file to `.iso` will not work.

## If the conversion fails

| What you see | What to do |
| --- | --- |
| **is not an archive or disc image that Extract can open** | The file is not a valid CHD inside, whatever its filename says. Download or copy the original `.chd` again. |
| The CHD fails to open | The file is usually incomplete. Compare its size or checksum (digital fingerprint) with the source, then copy or download it again. |
| You expected an ISO but got BIN/CUE | The CHD holds a CD game, not a DVD. Open the `.cue` file in your emulator. |
| The page runs out of memory or storage | Close other heavy tabs and free disk space, or use [native extraction](work-with-archives.md#extract-a-chd). |

## Check the result and storage

Leave enough free space on your device for the unpacked disc, browser working space, and the saved download. Browser storage limits and memory vary by device, and you should keep this tab open until the download finishes. For repeated memory or storage errors, use [native extraction](work-with-archives.md#extract-a-chd).

Before deleting your `.chd`, check that all tracks are present and test the unpacked disc in your emulator. To try a small practice CHD first, follow the [synthetic disc tutorial](../tutorials/patch-compressed-disc.md).

You do not need to unpack a PS2 CHD just to apply a patch. [Patch the PS2 game](patch-ps2-games-browser.md) directly as CHD.

To compress the disc again, use the [CHD converter](convert-to-chd-browser.md) or follow [Convert BIN/CUE to CHD](convert-to-chd-browser.md#convert-a-bincue-disc-to-chd). For other archives, follow [Extract files](extract-files-browser.md).
