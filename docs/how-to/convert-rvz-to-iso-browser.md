# Convert RVZ to ISO online

Unpack a GameCube or Wii RVZ disc image to ISO locally in your browser. No Dolphin install is needed, and your game stays on your device.

<a id="decompress-rvz-to-iso-online"></a>

<!-- START doctoc -->
## Table of contents

- [Extract the ISO](#extract-the-iso)
- [Try it with a practice disc](#try-it-with-a-practice-disc)
- [If the conversion fails](#if-the-conversion-fails)
- [Check compatibility and storage](#check-compatibility-and-storage)

<!-- END doctoc -->

## Extract the ISO

To start right here, select **Choose a CHD or RVZ file** on this page, or drop your `.rvz` file onto the page.

1. Or open [Extract](https://rom-weaver.com/extract-files) and add one `.rvz` file to **Archive**.
2. Wait until **Files** shows your `.iso` file, keeping your RVZ filename (changing `.rvz` to `.iso`).
3. Keep the ISO checked.
4. Select **Download 1 file** and save the `.iso`.

Extract handles one disc image at a time. Wait until your download finishes before adding another file.

<figure class="docs-screenshot">
  <picture data-docs-screenshot-theme="light">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/extract-rvz-mobile-light.avif" width="1170" height="1223">
    <source type="image/avif" srcset="../screenshots/extract-rvz-desktop-light.avif" width="1770" height="924">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/extract-rvz-mobile-light.webp" width="1170" height="1223">
    <img src="../screenshots/extract-rvz-desktop-light.webp" alt="Extract with a practice RVZ and the ISO it contains in the light theme" width="1770" height="924" loading="lazy" decoding="async">
  </picture>
  <picture data-docs-screenshot-theme="dark">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/extract-rvz-mobile-dark.avif" width="1170" height="1223">
    <source type="image/avif" srcset="../screenshots/extract-rvz-desktop-dark.avif" width="1770" height="924">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/extract-rvz-mobile-dark.webp" width="1170" height="1223">
    <img src="../screenshots/extract-rvz-desktop-dark.webp" alt="Extract with a practice RVZ and the ISO it contains in the dark theme" width="1770" height="924" loading="lazy" decoding="async">
  </picture>
  <figcaption>The practice RVZ and its extracted ISO.</figcaption>
</figure>

## Try it with a practice disc

Download [practice-disc.rvz](../samples/practice-discs/practice-disc.rvz) and add it to Extract. This 2,728-byte file is a small test GameCube file, not a playable game, so an emulator cannot start it.

Extract writes `practice-disc.iso` (`1,048,576` bytes). Its SHA-1 checksum (digital fingerprint) in [Checksum file](https://rom-weaver.com/file-checksum) is `cdb3b5b9a22d56bb13987dbb408ef961a19b9761`.

## If the conversion fails

| What you see | What to do |
| --- | --- |
| **is not an archive or disc image that Extract can open** | The file is not an RVZ inside, whatever its filename says. Download or copy the original `.rvz` again. |
| Extraction stops partway with an error | The RVZ is incomplete or damaged. Compare its size or checksum with the source, then copy or download it again. |
| The page runs out of memory or storage | Close other heavy tabs and free disk space, or use [native extraction](work-with-archives.md#extract-an-iso-from-rvz). |

## Check compatibility and storage

RVZ saves storage space for GameCube and Wii discs. Plain ISO takes more space, about 1.4 GB for a GameCube disc or 4.4 GB for a standard Wii disc, but works with more tools.

Leave plenty of free space for the unpacked ISO, browser working space, and the saved download. Available memory and browser storage limits vary by device, so keep this tab open until the download finishes. For repeated memory or storage errors, use [native extraction](work-with-archives.md#extract-an-iso-from-rvz).

For example, `my-disc.rvz` unpacks to `my-disc.iso`. If you kept the original ISO, compare its checksum in [Checksum file](https://rom-weaver.com/file-checksum) with the unpacked `.iso`, not with the `.rvz` checksum. Keep the RVZ until you test the ISO.

For other formats, use [Extract files](extract-files-browser.md). [Choosing a compression format](../explanation/compression-formats.md) compares RVZ with other formats.

You do not need an ISO just to apply a patch. [Patch the GameCube or Wii disc](patch-gamecube-wii-games-browser.md) directly as RVZ.

To compress the ISO again, follow [Convert ISO to RVZ](convert-to-rvz-browser.md).
