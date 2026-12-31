# Convert ISO to RVZ online

Compress a GameCube or Wii disc image to RVZ locally in your browser. Your game stays on your device, with no uploads or account.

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

To start right here, select **Choose an ISO file** on this page, or drop your file onto the page.

1. Or open [Compress](https://rom-weaver.com/compress-files) and add one GameCube or Wii `.iso`, `.gcm`, or `.wbfs` file to **Inputs**.
2. Remove any extra files so only that one disc is in **Inputs**.

Use a real GameCube or Wii disc image. Renaming another console's file to `.iso` will not let it become an RVZ.

Compress takes a single unsplit `.wbfs` file. If your game is split into `.wbfs`, `.wbf1`, and later parts for a FAT32 drive, [extract it to ISO](convert-wbfs-to-iso-browser.md#extract-the-iso) first.

If your disc is inside a `.zip`, `.7z`, or `.wbfs` file, add that file to Compress, select the disc entry, and select **Add 1 file**.

## Create the RVZ

1. In **Output**, choose `.rvz` from the format dropdown.
2. Keep the output filename or type a new name without the extension.
3. Keep the default **Options** settings (recommended for most users), or open **Options** to adjust compression level or block size.
4. Select **Compress & download** and wait for the browser to finish.
5. Your `.rvz` file downloads when ready. If it did not save, select **Download again** (or the filename download button).

If `.rvz` is missing from **Output**, make sure **Inputs** holds only one GameCube or Wii disc. Multiple files offer archive formats (`.zip` or `.7z`) instead. An `.iso` from another console, such as a PS2 DVD or PC disc, will not offer `.rvz`.

Keep this tab open until compression and download finish. To stop early, select the cancel button on the progress bar.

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

[Extract](convert-rvz-to-iso-browser.md) [practice-disc.rvz](../samples/practice-discs/practice-disc.rvz) to get `practice-disc.iso` (`1,048,576` bytes). This is a small test file, not a playable game, so it will not boot in an emulator.

Add `practice-disc.iso` to Compress and choose `.rvz`. Extract your new `.rvz` back to ISO and check its SHA-1 checksum (digital fingerprint). It is `cdb3b5b9a22d56bb13987dbb408ef961a19b9761` both times because RVZ is lossless.

## If the conversion fails

| What you see | What to do |
| --- | --- |
| `.rvz` is missing from **Output** | Keep one `.iso`, `.gcm`, or single `.wbfs` in **Inputs**. It must be a GameCube or Wii disc inside, whatever its filename says. |
| The disc is from another console | Use [CHD](convert-to-chd-browser.md) for a CD or DVD image. |
| The page runs out of memory or storage | Close other heavy tabs and free disk space, or use [native compression](work-with-archives.md#compress-a-rom-or-disc-image-instead). |

## Check the result

Open the `.rvz` file in Dolphin or another emulator that supports RVZ. Keep your original ISO until you test the new file.

To double-check that no game data changed, [decompress the RVZ back to ISO](convert-rvz-to-iso-browser.md). Compare that ISO's checksum with your original ISO in [Checksum file](https://rom-weaver.com/file-checksum).

Leave enough free space on your device for the ISO and the compressed output. Final file size depends on the game and settings. (If you adjust **Block size** in **Options**, it defaults to `131072` bytes and accepts powers of two from `32768` to `1073741824` bytes, such as `65536` or `1048576`.)

To apply a mod or translation first, [patch the GameCube or Wii disc](patch-gamecube-wii-games-browser.md) and save it as `.rvz`.

[Choosing a compression format](../explanation/compression-formats.md) compares RVZ with CHD and Z3DS. For other discs, use the [CHD converter](convert-to-chd-browser.md), including for [BIN/CUE to CHD](convert-to-chd-browser.md#convert-a-bincue-disc-to-chd).
