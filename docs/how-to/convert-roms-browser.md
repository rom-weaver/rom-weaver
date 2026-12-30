# How to compress ROMs to CHD, PBP, RVZ or Z3DS

Compress disc images and ROMs to CHD, CSO, ZSO, PBP, RVZ, or Z3DS in your browser. You can also package files as ZIP or 7z. Files stay on your device.

<a id="extract-or-compress-files-in-the-browser"></a>

To take every file out of an archive, use [Extract files](extract-files-browser.md). For directory packaging, use the [CLI archive guide](work-with-archives.md).

For specific formats, use [ISO to CHD](convert-to-chd-browser.md), [BIN/CUE to CHD](convert-to-chd-browser.md#convert-a-bincue-disc-to-chd), [ISO to RVZ](convert-to-rvz-browser.md), or [Nintendo 3DS to Z3DS](convert-to-z3ds-browser.md).

To decompress images, use [CHD to ISO, BIN/CUE, or GDI](extract-chd-browser.md), [RVZ to ISO](convert-rvz-to-iso-browser.md), or [Extract Z3DS files](extract-z3ds-browser.md).

<!-- START doctoc -->
## Table of contents

- [Add files](#add-files)
- [Choose an output](#choose-an-output)
- [Check the result](#check-the-result)

<!-- END doctoc -->

## Add files

1. Open [Compress](https://rom-weaver.com/compress-files).
2. Add the files that you want to package or compress.
3. For a CUE disc, add the CUE file and every referenced track file. For a multi-disc PlayStation 1 game, add up to five CUE files. Add every track file they name.
4. When you add an archive or a compressed disc image, Compress lists the files inside it. Select the files to add, then select **Add N files**. Compress extracts only the selected files.
5. To add the archive itself without extracting it, turn on **Keep packed**, then select **Add archive**.

<figure class="docs-screenshot">
  <picture>
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/compress-select-files-mobile-dark.avif" width="358" height="386">
    <source type="image/avif" srcset="../screenshots/compress-select-files-desktop-light.avif" width="1117" height="375">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/compress-select-files-mobile-dark.webp" width="358" height="386">
    <img src="../screenshots/compress-select-files-desktop-light.webp" alt="File picker for an archive with three entries, two selected, a Keep packed switch, and an Add 2 files button" width="1117" height="375" loading="lazy" decoding="async">
  </picture>
  <figcaption>Select the files inside an archive that you want to compress.</figcaption>
</figure>

ZIP and 7z accept arbitrary file sets. CHD accepts CD, GD-ROM, and DVD disc images. For a hard-disk or raw image, see the [CHD guide](convert-to-chd-browser.md#add-the-disc). PBP accepts one to five MODE2/2352 PlayStation 1 CUE/BIN sets or one bare PS1 `.bin`. Later tracks must be AUDIO. It rejects MODE1/2352, GDI, and Dreamcast high-density discs. CSO and ZSO take one 2048-byte-sector ISO, such as a PSP or PlayStation 2 disc. They do not accept GameCube, Wii, or Xbox discs. RVZ accepts GameCube and Wii ISO images. Z3DS accepts Nintendo 3DS images.

## Choose an output

1. Choose ZIP, 7z, CHD, CSO, ZSO, PBP, RVZ, or Z3DS.
2. Enter the output filename without its extension.
3. Open **Options** to change the codec or compression level. CSO and ZSO have a level setting but no codec setting.
4. Select **Compress & download**. The output downloads when it is ready. For another copy, select **Download again**.

ZIP and 7z output merge a multi-track CUE or GDI disc into one BIN and a CUE. For one BIN per track, turn on **Split BIN by track** in **Options**. See [merge or split BIN/CUE disc images](merge-bin-cue-browser.md). CHD and PBP read the disc as it is and have no split switch. A PBP keeps the added disc order for multi-disc games.

<figure class="docs-screenshot">
  <picture>
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/compress-mobile-dark.avif" width="370" height="639">
    <source type="image/avif" srcset="../screenshots/compress-desktop-light.avif" width="1133" height="775">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/compress-mobile-dark.webp" width="370" height="639">
    <img src="../screenshots/compress-desktop-light.webp" alt="Compress with input files, output filename, format, codec, level, and download button" width="1133" height="775" loading="lazy" decoding="async">
  </picture>
  <figcaption>Choose a format and compression options, then download the finished file.</figcaption>
</figure>

The format picker offers outputs that match the selected inputs. Renaming a filename extension does not convert its contents.

Select **Clear** to clear staged files and output while keeping saved settings.

Compress does not apply patches. Use [Apply](apply-rom-patches.md) when you need to change ROM contents.

Only formats marked **Create** in the [container table](../reference/formats.md#container-and-compression-formats) can be output containers. A supported input is not necessarily a supported output.

## Check the result

Add a disc-image result to [Checksum file](https://rom-weaver.com/file-checksum) with **Auto extract** checked. Compare the checksums of the file inside it with the original's.

Test the result in the emulator or hardware you use before replacing your stored copy. Keep the source when changing disc layouts or using trimming.

[Choosing a compression format](../explanation/compression-formats.md) explains archive and disc-container differences.
