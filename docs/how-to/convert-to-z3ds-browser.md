# 3DS to Z3DS and ZCCI: compress 3DS ROMs online

Shrink Nintendo 3DS files into compressed Z3DS formats in your browser so they take less space and still load in emulators like Azahar. Files stay on your device.

Supported inputs are cartridge games (`.3ds`, `.cci`), install packages (`.cia`), and standalone apps or homebrew (`.cxi`, `.app`, `.3dsx`). Compress turns `.3ds` or `.cci` into `.zcci`, `.cxi` or `.app` into `.zcxi`, `.cia` into `.zcia`, and `.3dsx` into `.z3dsx`.

<a id="compress-nintendo-3ds-roms-to-z3ds-in-the-browser"></a>

<a id="compress-3ds-cci-cxi-cia-and-3dsx-files-to-z3ds-zcci-zcxi-zcia-or-z3dsx-online"></a>

<!-- START doctoc -->
## Table of contents

- [Add the Nintendo 3DS file](#add-the-nintendo-3ds-file)
- [Create the compressed file](#create-the-compressed-file)
- [Try it with a practice cartridge](#try-it-with-a-practice-cartridge)
- [If the conversion fails](#if-the-conversion-fails)
- [Check the result](#check-the-result)

<!-- END doctoc -->

## Add the Nintendo 3DS file

1. Open [Compress](https://rom-weaver.com/compress-files).
2. Add one `.3ds`, `.cci`, `.cxi`, `.cia`, `.3dsx`, or `.app` file to **Inputs**. You can also use **Choose a Nintendo 3DS file** on this page, or drop it here to open Compress with it.
3. Remove any other files from **Inputs** before choosing the output format.

For a ROM inside a `.zip`, `.7z`, or existing compressed 3DS file, add that file to Compress. Select the ROM inside it, then select **Add 1 file**.

## Create the compressed file

1. In **Output**, choose the matching compressed format (**.zcci** for `.3ds`/`.cci`, **.zcxi** for `.cxi`/`.app`, **.zcia** for `.cia`, or **.z3dsx** for `.3dsx`).
2. Change the output filename if you want (leave out the file extension).
3. Keep the default compression level, or open **Options** to change it.
4. Select **Compress & download** (or **Compress** on some mobile browsers) and wait for it to finish.
5. The compressed file downloads when ready. If it did not auto-save, select the **Download again** (or **Download**) button shown with the filename.

Compress shows the exact compressed extension that matches the file you added (for example, `.3ds` gives **.zcci**, while `.cia` gives **.zcia**). Keep the extension Compress assigns. The [Z3DS filename reference](../reference/formats.md#z3ds-filename-variants) lists each mapping.

If the compressed format is missing from **Output**, check the file extension and keep only one file in **Inputs**. Renaming a file extension does not convert its contents, and compression fails if the file is not real 3DS data.

<figure class="docs-screenshot">
  <picture data-docs-screenshot-theme="light">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/compress-z3ds-mobile-light.avif" width="1170" height="1207">
    <source type="image/avif" srcset="../screenshots/compress-z3ds-desktop-light.avif" width="1770" height="1034">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/compress-z3ds-mobile-light.webp" width="1170" height="1207">
    <img src="../screenshots/compress-z3ds-desktop-light.webp" alt="Compress with a practice CCI and .zcci selected in the light theme" width="1770" height="1034" loading="lazy" decoding="async">
  </picture>
  <picture data-docs-screenshot-theme="dark">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/compress-z3ds-mobile-dark.avif" width="1170" height="1207">
    <source type="image/avif" srcset="../screenshots/compress-z3ds-desktop-dark.avif" width="1770" height="1034">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/compress-z3ds-mobile-dark.webp" width="1170" height="1207">
    <img src="../screenshots/compress-z3ds-desktop-dark.webp" alt="Compress with a practice CCI and .zcci selected in the dark theme" width="1770" height="1034" loading="lazy" decoding="async">
  </picture>
  <figcaption>A practice cartridge image with .zcci selected.</figcaption>
</figure>

## Try it with a practice cartridge

[Extract](extract-z3ds-browser.md) [practice-cartridge.zcci](../samples/practice-discs/practice-cartridge.zcci) to get `practice-cartridge.cci`, a 1,048,576-byte test file (not a real game). Add it to Compress and choose **.zcci** to create `practice-cartridge.zcci`.

Extract your new file and check `practice-cartridge.cci` in [Checksum file](https://rom-weaver.com/file-checksum). Its SHA-1 checksum (digital fingerprint) is `71a452b2343241da261b0efb08603f1a9b1e3c1c` both times, because Z3DS is lossless (no data is lost or altered).

## If the conversion fails

| What you see | What to do |
| --- | --- |
| **.zcci**, **.zcxi**, **.zcia**, or **.z3dsx** is missing from **Output** | Keep one file in **Inputs** and check that its extension is in [the list above](#add-the-nintendo-3ds-file). |
| Compression fails | The file is not valid 3DS data, whatever its name says. Copy or download the original file again. |
| The page runs out of memory or storage | Close other heavy tabs and free disk space, or use [native compression](work-with-archives.md#compress-a-rom-or-disc-image-instead). |

## Check the result

Test the compressed file in an emulator that supports its Z3DS format. Keep the original file until you check the result.

To verify the uncompressed data, [extract the compressed file](extract-z3ds-browser.md), add it to [Checksum file](https://rom-weaver.com/file-checksum), and paste the original checksum into **Compare with an expected checksum**.

Keep enough free storage for both the original file and the compressed output. Compression does not remove Nintendo console encryption (so an encrypted dump still will not run in an emulator). It also does not convert a `.cia` install package into a cartridge image; to do that, follow [CIA to CCI](convert-cia-to-cci-browser.md).

To apply a game mod or translation first, [patch the 3DS ROM](patch-3ds-roms-browser.md); the **Apply** page can save the patched file compressed.

[Choosing a compression format](../explanation/compression-formats.md#3ds-rom-compression-z3ds) explains Z3DS compatibility. For GameCube and Wii discs, use [ISO to RVZ](convert-to-rvz-browser.md).
