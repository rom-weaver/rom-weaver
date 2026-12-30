# Convert CHD to ISO, BIN/CUE, or GDI online

Decompress CHD locally in your browser with this CHD to ISO converter, without uploading the disc. It also makes BIN/CUE and GDI.

DVDs produce ISO. CDs produce BIN/CUE. Dreamcast GD-ROMs produce BIN/CUE by default, or GDI with **Split BIN by track**.

<a id="extract-chd-to-iso-bincue-or-gdi-online"></a>

<!-- START doctoc -->
## Table of contents

- [Extract the disc](#extract-the-disc)
- [Download the disc files](#download-the-disc-files)
- [If the conversion fails](#if-the-conversion-fails)
- [Check the result and storage](#check-the-result-and-storage)

<!-- END doctoc -->

## Extract the disc

1. Open [Extract](https://rom-weaver.com/extract-files).
2. Add one `.chd` file to **Archive**, or choose it with **Choose a CHD or RVZ file** on this page, or drop it here to open Extract with it.
3. Wait until the extracted files appear in **Files**. A CD or GD-ROM comes out as one BIN and a CUE.
4. For one BIN per track, open **Options** in **Files**. Turn on **Split BIN by track**. A GD-ROM then comes out as GDI with track files.

Extract accepts one archive or disc image. Cancel from the progress bar; select **Extract again** to restart.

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

1. For a DVD, select the ISO and choose **Download 1 file**.
2. For a CD or GD-ROM, select the sheet and all its tracks.
3. Choose **Download N files as ZIP** for several files.
4. When the ZIP is written, the browser saves it. If it did not, select **Download `<name>.zip`**.
5. Unpack the ZIP before opening the disc in your emulator.

Keep the CUE or GDI sheet and tracks together with their original filenames. Use the output in **Files**. Not every CHD converts to ISO; renaming BIN to ISO does not convert its sectors.

## If the conversion fails

| What you see | What to do |
| --- | --- |
| **is not an archive or disc image that Extract can open** | The file is not a CHD inside, whatever its name says. Get the original `.chd` again. |
| The CHD fails to open | The file is usually incomplete. Compare its size or checksum with the source, then copy or download it again. |
| You expected an ISO but got BIN/CUE | The CHD holds a CD, not a DVD. Open the `.cue` in your emulator. |
| The page runs out of memory or storage | Close other heavy tabs and free disk space, or use [native extraction](work-with-archives.md#extract-a-chd). |

## Check the result and storage

Allow space for the uncompressed disc, browser working storage, and download. Quotas and memory vary by device. Keep this page open until downloading finishes; for repeated storage/memory failures, use [native extraction](work-with-archives.md#extract-a-chd).

The [synthetic disc tutorial](../tutorials/patch-compressed-disc.md) supplies a safe example. After its two patches, the merged BIN (**Split BIN by track** off) is 32,768 bytes. Its SHA-1 is `ebce631d802abe7c450e3f6cb658f9679701fdd6`. Check the extracted BIN using [Checksum file](https://rom-weaver.com/file-checksum), not the CHD or CUE. This tiny example does not test multi-gigabyte capacity.

For your disc, confirm all tracks are present and test the emulator before removing the CHD. A CD yielding BIN/CUE rather than ISO is expected.

You do not need to extract a PS2 disc to apply a patch. [Patch the PS2 game](patch-ps2-games-browser.md) as CHD.

To compress the disc again, use the [CHD converter](convert-to-chd-browser.md) or follow [Convert BIN/CUE to CHD](convert-to-chd-browser.md#convert-a-bincue-disc-to-chd). For other inputs, follow [Extract files](extract-files-browser.md).
