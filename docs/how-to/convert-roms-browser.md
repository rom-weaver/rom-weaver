# How to compress ROMs to CHD, PBP, RVZ or Z3DS

Compress disc images and ROMs to CHD, PBP, CSO, ZSO, RVZ, or Z3DS in your browser without uploads, or bundle files into ZIP or 7z.

Supported outputs include CHD (CD, PS1, PS2, Saturn, Dreamcast), PBP (PlayStation 1), CSO and ZSO (PSP, PS2), RVZ (GameCube, Wii), and Z3DS (Nintendo 3DS).

<a id="extract-or-compress-files-in-the-browser"></a>

<!-- START doctoc -->
## Table of contents

- [Add files](#add-files)
- [Choose an output](#choose-an-output)
- [Check the result](#check-the-result)
- [See also](#see-also)

<!-- END doctoc -->

## Add files

1. Open [Compress](https://rom-weaver.com/compress-files).
2. Add the files that you want to package or compress.
3. For a CUE disc, add the `.cue` file and every `.bin` file that goes with it. For a multi-disc PlayStation 1 game, add up to five `.cue` files along with all of their `.bin` files.
4. When you add an archive or a compressed disc image, Compress lists the files inside it. Select the files to add, then select **Add N files**. Compress extracts only the selected files.
5. To add the archive itself without extracting it, turn on **Keep packed**, then select **Add archive**.

[Convert](https://rom-weaver.com/convert-files) keeps an archive whole, so that it can extract every file. To choose files there, select **Choose files inside** on the archive.

<figure class="docs-screenshot">
  <picture>
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/compress-select-files-mobile-dark.avif" width="358" height="386">
    <source type="image/avif" srcset="../screenshots/compress-select-files-desktop-light.avif" width="1117" height="375">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/compress-select-files-mobile-dark.webp" width="358" height="386">
    <img src="../screenshots/compress-select-files-desktop-light.webp" alt="File picker for an archive with three entries, two selected, a Keep packed switch, and an Add 2 files button" width="1117" height="375" loading="lazy" decoding="async">
  </picture>
  <figcaption>Select the files inside an archive that you want to compress.</figcaption>
</figure>

## Choose an output

1. Choose ZIP, 7z, CHD, CSO, ZSO, PBP, RVZ, or Z3DS.
2. Enter a name in **Output filename** without the ending (such as `.chd` or `.zip`).
3. Open **Options** to change the compression method (codec) or strength (level), or leave the defaults. CSO and ZSO only have a compression level setting.
4. Select **Compress & download**. The output downloads when it is ready. For another copy, select **Download again**.

ZIP and 7z output merge a multi-track CUE or GDI disc into one `.bin` and one `.cue` file. For one `.bin` per track, turn on **Split BIN by track** in **Options**. See [merge or split BIN/CUE disc images](merge-bin-cue-browser.md). CHD and PBP keep the disc tracks as they are and have no split switch. A PBP keeps the order in which you added discs for multi-disc games.

<figure class="docs-screenshot">
  <picture>
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/compress-mobile-dark.avif" width="370" height="639">
    <source type="image/avif" srcset="../screenshots/compress-desktop-light.avif" width="1133" height="775">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/compress-mobile-dark.webp" width="370" height="639">
    <img src="../screenshots/compress-desktop-light.webp" alt="Compress with input files, output filename, format, codec, level, and download button" width="1133" height="775" loading="lazy" decoding="async">
  </picture>
  <figcaption>Choose a format and compression options, then download the finished file.</figcaption>
</figure>

The format picker only offers outputs that match the files you added. Renaming a filename extension does not convert its contents.

- **ZIP and 7z** bundle any files.
- **CHD** compresses CD, Dreamcast, and DVD disc images (see the [CHD guide](convert-to-chd-browser.md#add-the-disc) for hard-disk or raw images).
- **PBP** bundles 1 to 5 PlayStation 1 CUE/BIN discs (or one PS1 `.bin`).
- **CSO and ZSO** compress one PSP or PlayStation 2 ISO (not GameCube, Wii, or Xbox discs).
- **RVZ** compresses GameCube and Wii ISO images.
- **Z3DS** compresses Nintendo 3DS files.

Only formats marked **Create** in the [container table](../reference/formats.md#container-and-compression-formats) can be created, and that page also lists exact disc and track rules. A supported input is not necessarily a supported output.

After compression finishes, select **Clear** (and confirm) to clear the files and output while keeping saved settings. Before running, remove individual files with their remove button or select **Reset** at the top of the panel.

Compress does not apply patches. Use [Apply](apply-rom-patches.md) when you need to change ROM contents.

## Check the result

A checksum is a file's digital fingerprint. To verify a disc image, open [Checksum file](https://rom-weaver.com/file-checksum) with **Auto extract** checked and paste your original file's SHA-1 fingerprint into **Compare with an expected checksum**. For a `.chd` file, you can also select **Check CHD**. Keep in mind that merged and split `.bin` layouts produce different fingerprints.

Test the result in the emulator or hardware you use before replacing your stored copy. Keep the original when changing disc layouts or trimming.

## See also

- Dedicated compression guides: [ISO to CHD](convert-to-chd-browser.md), [BIN/CUE to CHD](convert-to-chd-browser.md#convert-a-bincue-disc-to-chd), [ISO to RVZ](convert-to-rvz-browser.md), and [Nintendo 3DS to Z3DS](convert-to-z3ds-browser.md).
- Decompressing and extracting: [Extract files](extract-files-browser.md), [CHD to ISO, BIN/CUE, or GDI](extract-chd-browser.md), [RVZ to ISO](convert-rvz-to-iso-browser.md), [Extract Z3DS files](extract-z3ds-browser.md), and the [CLI archive guide](work-with-archives.md).
- Background: [Choosing a compression format](../explanation/compression-formats.md).
