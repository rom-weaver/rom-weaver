# Calculate and compare ROM checksums online

Calculate file checksums (unique digital fingerprints for a file's contents, also called hashes) in your browser to verify whether two files match. Your file stays on your device.

To identify your file, use [Identify a ROM by checksum](identify-roms-browser.md). Already have a hash? Use [ROM checksum search](search-rom-checksums-browser.md) to find database records. For terminal procedures, see [Hash a file](identify-and-hash-files.md#hash-a-file).

<!-- START doctoc -->
## Table of contents

- [Calculate checksums](#calculate-checksums)
- [Add an algorithm](#add-an-algorithm)
- [Compare with an expected checksum](#compare-with-an-expected-checksum)
- [Check a CHD](#check-a-chd)

<!-- END doctoc -->

## Calculate checksums

1. Open [Checksum file](https://rom-weaver.com/file-checksum).
2. In **Options** (below **Input** on the page), select the algorithms you want. CRC32, MD5, and SHA-1 are selected by default.
3. Leave **Auto extract** checked to open archives and disc containers (such as ZIP, 7z, CHD, or RVZ), or clear it to checksum the outer file itself.
4. Under **Input**, drop one or more files onto the page or select **Choose files to checksum**. If an archive holds several files, pick the one to check.
5. Wait for **Checksums** to show the results.

Each added file gets its own result card, and a new drop replaces the earlier files. You can add a text file, patch, ROM, archive, or any other file. Select a checksum row to copy its value.

<figure class="docs-screenshot">
  <img src="../screenshots/checksum-initial-light.webp" alt="The checksum page shows 0x01 Input and 0x02 Options, with algorithm choices and Auto extract checked" width="1280" height="960" loading="lazy" decoding="async">
  <figcaption>Choose algorithms and extraction in Options before adding a file.</figcaption>
</figure>

## Add an algorithm

1. Select another algorithm, for example **SHA-256**.
2. Select **Calculate SHA-256**.

With **Auto extract** checked, an archive can ask you to select its file again. Each calculation covers every file on the page.

Select the [RetroAchievements](https://retroachievements.org) hash, labeled **RA**. It needs a console that rom-weaver detects and RetroAchievements supports. If the file has no RetroAchievements hash, a notice says why.

To stop a calculation, cancel it from the progress bar. The previous results stay available.

The [checksum support table](../reference/formats.md#checksum-support) lists every algorithm.

## Compare with an expected checksum

1. Paste the expected value into **Compare with an expected checksum**.
2. Read the result under the field.

<figure class="docs-screenshot">
  <picture>
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/checksum-mobile-dark.avif" width="390" height="1200">
    <source type="image/avif" srcset="../screenshots/checksum-desktop-light.avif" width="1280" height="960">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/checksum-mobile-dark.webp" width="390" height="1200">
    <img src="../screenshots/checksum-desktop-light.webp" alt="File checksum choices, Auto extract, and a matching SHA-256" width="1280" height="960" loading="lazy" decoding="async">
  </picture>
  <figcaption>A pasted SHA-256 matches the calculated value.</figcaption>
</figure>

A match names the algorithm. For ROMs with known headers or byte orders, a match can also name an alternate form—such as a copy with its extra copier header removed, or an N64 ROM in another byte order.

An 8-, 32-, or 64-character value can belong to several algorithms. A 32-character value can be an MD5 or an RA hash, so select and calculate the matching algorithm if needed.

The RA hash and the MD5 usually differ for the same ROM because RetroAchievements skips extra headers or unused disc sectors on some consoles. Compare a hash from RetroAchievements with **RA**, and a hash from a ROM catalog (such as No-Intro or Redump) or Identify with **MD5**. The [checksum support reference](../reference/formats.md#checksum-support) explains when a file has no RA hash.

If no checksum matches, check that you selected the correct file and **Auto extract** setting.

## Check a CHD

A `.chd` file is a compressed disc image that stores integrity checksums for its own data. **Check CHD** reads the entire file and checks those hashes to make sure the image is not damaged, without extracting the disc.

1. Open [Checksum file](https://rom-weaver.com/file-checksum).
2. Clear **Auto extract** if you only want to check for CHD corruption; this skips unpacking and hashing the disc files inside, which is faster.
3. Add the `.chd` file.
4. Select **Check CHD** under the file.

An intact CHD confirms that its data matches the SHA-1 stored inside it. A damaged file reports an error and the reason—replace a damaged copy.

Some uncompressed CHDs store no SHA-1 hash, so the check can only confirm the file is readable. A differential CHD that relies on a separate base ("parent") CHD file cannot be checked in the browser; use the CLI [verify command](../reference/cli.md#verify) instead.
