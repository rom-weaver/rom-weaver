# 3DS to Z3DS and ZCCI: compress 3DS ROMs online

Compress `.3ds`, `.cci`, `.cxi`, `.cia`, `.3dsx`, or `.app` files in your browser. Most types keep a matching extension; `.3ds` becomes `.zcci` and `.app` becomes `.zcxi`.

Files stay on your device.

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
2. Add one `.3ds`, `.cci`, `.cxi`, `.cia`, `.3dsx`, or `.app` file to **Inputs**, or choose it with **Choose a Nintendo 3DS file** on this page, or drop it here to open Compress with it.
3. Remove other files before choosing the output format.

For a ROM inside ZIP, 7z, or an existing compressed 3DS file, add that file to Compress. Select the ROM, then select **Add 1 file**.

## Create the compressed file

1. In **Output**, choose **Z3DS**.
2. Enter the output filename without its extension.
3. Keep the default compression level, or open **Options** to change it.
4. Select **Compress & download** and wait for the result.
5. The compressed file downloads when it is ready. If it did not save, select the **Download** button.

The Z3DS option covers every supported 3DS subtype. For example, a `.cia` input produces `.zcia`, while `.3dsx` produces `.z3dsx`.

Keep the extension assigned by Compress. The [Z3DS filename reference](../reference/formats.md#z3ds-filename-variants) lists each mapping.

If Z3DS is unavailable, check the input extension and keep only one file in **Inputs**. Changing an extension does not convert the contents, and Z3DS compression fails for a file that is not 3DS content.

<figure class="docs-screenshot">
  <picture data-docs-screenshot-theme="light">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/compress-z3ds-mobile-light.avif" width="1170" height="1207">
    <source type="image/avif" srcset="../screenshots/compress-z3ds-desktop-light.avif" width="1770" height="1034">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/compress-z3ds-mobile-light.webp" width="1170" height="1207">
    <img src="../screenshots/compress-z3ds-desktop-light.webp" alt="Compress with a practice CCI and Z3DS selected in the light theme" width="1770" height="1034" loading="lazy" decoding="async">
  </picture>
  <picture data-docs-screenshot-theme="dark">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/compress-z3ds-mobile-dark.avif" width="1170" height="1207">
    <source type="image/avif" srcset="../screenshots/compress-z3ds-desktop-dark.avif" width="1770" height="1034">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/compress-z3ds-mobile-dark.webp" width="1170" height="1207">
    <img src="../screenshots/compress-z3ds-desktop-dark.webp" alt="Compress with a practice CCI and Z3DS selected in the dark theme" width="1770" height="1034" loading="lazy" decoding="async">
  </picture>
  <figcaption>A practice cartridge image with Z3DS selected.</figcaption>
</figure>

## Try it with a practice cartridge

Extract [practice-cartridge.zcci](../samples/practice-discs/practice-cartridge.zcci) to get `practice-cartridge.cci`, a 1,048,576-byte synthetic cartridge image. Add it to Compress and choose **Z3DS**. The output is `practice-cartridge.zcci`.

Extract your new file and check the CCI again. Its SHA-1 is `71a452b2343241da261b0efb08603f1a9b1e3c1c` both times, because Z3DS is lossless.

## If the conversion fails

| What you see | What to do |
| --- | --- |
| **Z3DS** is missing from **Output** | Keep one file in **Inputs** and check that its extension is in [the list above](#add-the-nintendo-3ds-file). |
| Compression fails | The file is not 3DS content, whatever its name says. Get the original file again. |
| The page runs out of memory or storage | Close other heavy tabs and free disk space, or use [native compression](work-with-archives.md#compress-a-rom-or-disc-image-instead). |

## Check the result

Test the compressed file in an emulator that supports its Z3DS subtype. Keep the original until you check the result.

To check the uncompressed bytes, [extract the compressed file](extract-z3ds-browser.md). Compare its checksum with the original in [Checksum file](https://rom-weaver.com/file-checksum).

Keep enough free storage for the original and compressed output. Compression does not decrypt a ROM or convert a CIA package into a cartridge image. To convert one, follow [CIA to CCI](convert-cia-to-cci-browser.md).

To change the game first, [patch the 3DS ROM](patch-3ds-roms-browser.md); Apply can save it compressed.

[Choosing a compression format](../explanation/compression-formats.md#3ds-rom-compression-z3ds) explains Z3DS compatibility. For GameCube and Wii discs, use [ISO to RVZ](convert-to-rvz-browser.md).
