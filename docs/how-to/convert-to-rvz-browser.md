# Convert ISO to RVZ online

Compress a GameCube or Wii ISO to RVZ with local browser compression. Use this RVZ converter without uploads or an account.

<a id="compress-iso-to-rvz-online"></a>

<!-- START doctoc -->
## Table of contents

- [Add the ISO](#add-the-iso)
- [Create the RVZ](#create-the-rvz)
- [Try it with a practice disc](#try-it-with-a-practice-disc)
- [If the conversion fails](#if-the-conversion-fails)
- [Check the result](#check-the-result)

<!-- END doctoc -->

## Add the ISO

1. Open [Compress](https://rom-weaver.com/compress-files).
2. Add one GameCube or Wii `.iso`, `.gcm`, or `.wbfs` file to **Inputs**. You can also choose it with **Choose an ISO file** on this page. Or drop it here to open Compress with it.
3. Remove other files before choosing the output format.

Use a valid GameCube or Wii disc image. Renaming another console's image to `.iso` does not make it compatible with RVZ.

Compress takes a whole `.wbfs` file. If yours is split into `.wbf1` and later parts, [extract it to ISO](extract-files-browser.md) first.

For a disc inside ZIP, 7z, or another supported container, add the container to Compress. Select the disc image, then select **Add 1 file**.

## Create the RVZ

1. In **Output**, choose **RVZ**.
2. Enter the output filename without its extension.
3. Keep the default compression settings, or open **Options** to change the level or block size.
4. Select **Compress & download** and wait for the result.
5. The `.rvz` file downloads when it is ready. If it did not save, select the **Download** button.

Block size defaults to 131072 bytes. Enter a power of two from 32768 to 1073741824 bytes. Examples include 32768, 65536, and 1048576. Invalid values show an error before compression starts.

If RVZ is unavailable, check that **Inputs** contains only one compatible disc image. Multiple files offer archive output instead. An `.iso` that rom-weaver does not recognise as a GameCube or Wii disc, such as a DVD image, is not offered RVZ.

Keep the page open until compression and download finish. To stop compression, use the cancel control on the progress bar.

<figure class="docs-screenshot">
  <picture data-docs-screenshot-theme="light">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/compress-rvz-mobile-light.avif" width="1170" height="1207">
    <source type="image/avif" srcset="../screenshots/compress-rvz-desktop-light.avif" width="1770" height="1034">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/compress-rvz-mobile-light.webp" width="1170" height="1207">
    <img src="../screenshots/compress-rvz-desktop-light.webp" alt="Compress with a practice GameCube ISO and RVZ selected in the light theme" width="1770" height="1034" loading="lazy" decoding="async">
  </picture>
  <picture data-docs-screenshot-theme="dark">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/compress-rvz-mobile-dark.avif" width="1170" height="1207">
    <source type="image/avif" srcset="../screenshots/compress-rvz-desktop-dark.avif" width="1770" height="1034">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/compress-rvz-mobile-dark.webp" width="1170" height="1207">
    <img src="../screenshots/compress-rvz-desktop-dark.webp" alt="Compress with a practice GameCube ISO and RVZ selected in the dark theme" width="1770" height="1034" loading="lazy" decoding="async">
  </picture>
  <figcaption>A practice GameCube ISO with RVZ selected.</figcaption>
</figure>

## Try it with a practice disc

Extract [practice-disc.rvz](../samples/practice-discs/practice-disc.rvz) to get `practice-disc.iso`, a 1,048,576-byte synthetic GameCube image. Add the ISO to Compress and choose **RVZ**.

Extract your new RVZ and check the ISO again. Its SHA-1 is `cdb3b5b9a22d56bb13987dbb408ef961a19b9761` both times, because RVZ is lossless.

## If the conversion fails

| What you see | What to do |
| --- | --- |
| **RVZ** is missing from **Output** | Keep one `.iso`, `.gcm`, or `.wbfs` in **Inputs**. It must hold a GameCube or Wii disc, whatever its name says. |
| The disc is from another console | Use [CHD](convert-to-chd-browser.md) for a CD or DVD image. |
| The page runs out of memory or storage | Close other heavy tabs and free disk space, or use [native compression](work-with-archives.md#compress-a-rom-or-disc-image-instead). |

## Check the result

Open the RVZ in an emulator that supports RVZ for your console. Keep the original ISO until you check the result.

To compare the uncompressed bytes, [decompress the RVZ back to ISO](convert-rvz-to-iso-browser.md). Compare that ISO's checksum with the original in [Checksum file](https://rom-weaver.com/file-checksum).

Keep enough free storage for the ISO and compressed output. The resulting file size depends on the disc contents and compression settings.

To change the game first, [patch the GameCube or Wii disc](patch-gamecube-wii-games-browser.md). Apply can save it as RVZ.

[Choosing a compression format](../explanation/compression-formats.md) compares RVZ with CHD and Z3DS. For other discs, use the [CHD converter](convert-to-chd-browser.md), including for [BIN/CUE to CHD](convert-to-chd-browser.md#convert-a-bincue-disc-to-chd).
