# Convert RVZ to ISO online

Extract a GameCube or Wii RVZ disc image to ISO locally in your browser. Use this RVZ to ISO converter without uploading your disc.

<a id="decompress-rvz-to-iso-online"></a>

<!-- START doctoc -->
## Table of contents

- [Extract the ISO](#extract-the-iso)
- [Try it with a practice disc](#try-it-with-a-practice-disc)
- [If the conversion fails](#if-the-conversion-fails)
- [Check compatibility and storage](#check-compatibility-and-storage)

<!-- END doctoc -->

## Extract the ISO

1. Open [Extract](https://rom-weaver.com/extract-files).
2. Add one `.rvz` file to **Archive**, or choose it with **Choose a CHD or RVZ file** on this page, or drop it here to open Extract with it.
3. Wait until **Files** shows `game.iso`, using your RVZ filename as the stem.
4. Keep the ISO selected.
5. Select **Download 1 file**.
6. Save the `.iso` file.

Extract accepts one archive or disc image at a time. Add another file only after the download finishes.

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

Save [practice-disc.rvz](../samples/practice-discs/practice-disc.rvz) and add it to Extract. This 2,728-byte file is a synthetic GameCube image, not a game. An emulator cannot start it.

Extract writes `practice-disc.iso` at 1,048,576 bytes. Its SHA-1 in [Checksum file](https://rom-weaver.com/file-checksum) is `cdb3b5b9a22d56bb13987dbb408ef961a19b9761`.

## If the conversion fails

| What you see | What to do |
| --- | --- |
| **is not an archive or disc image that Extract can open** | The file is not an RVZ inside, whatever its name says. Get the original `.rvz` again. |
| Extraction stops partway with an error | The RVZ is incomplete or damaged. Compare its size or checksum with the source, then copy or download it again. |
| The page runs out of memory or storage | Close other heavy tabs and free disk space, or use [native extraction](work-with-archives.md#extract-an-iso-from-rvz). |

## Check compatibility and storage

RVZ stores GameCube and Wii disc data efficiently. ISO has wider tool compatibility but usually needs more storage.

Budget for the uncompressed ISO, browser working storage, and the saved download, not just the RVZ size. Device memory, browser quota, and free disk space vary; no universal maximum file size is guaranteed. Keep the tab open until the download finishes.

For example, `my-disc.rvz` yields `my-disc.iso`. If you retained the original ISO, compare its checksum with the extracted ISO using [Checksum file](https://rom-weaver.com/file-checksum), not with the RVZ hash. Keep the RVZ until you test the ISO. For repeated memory/storage failures, use [native extraction](work-with-archives.md#extract-an-iso-from-rvz).

For other inputs, use [Extract files](extract-files-browser.md). [Choosing a compression format](../explanation/compression-formats.md) compares RVZ with other containers.

To apply a patch, you do not need the ISO first: [patch the GameCube or Wii disc](patch-gamecube-wii-games-browser.md) as RVZ.

To compress the ISO again, follow [Convert ISO to RVZ](convert-to-rvz-browser.md).
