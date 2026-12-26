# Identify a ROM by checksum in the browser

Use the browser ROM identifier to identify a ROM by checksum. Find its recorded game name, region, and revision when the identification data contains a match.

Your file stays on your device.

Already have a hash? [Search ROM checksums](search-rom-checksums-browser.md) without adding a file.

Choose [Checksum](checksum-roms-browser.md) to calculate a file's hash and compare it with a published value. Choose the [Emulator](test-roms-in-browser.md) to run a supported game; successful playback does not establish that it is the exact ROM a patch requires.

<!-- START doctoc -->
## Table of contents

- [Identify a file](#identify-a-file)
- [Search without a file](#search-without-a-file)
- [Inspect known cheats](#inspect-known-cheats)
- [Read a ROM header or write a fixed copy](#read-a-rom-header-or-write-a-fixed-copy)
- [Make a RetroArch playlist](#make-a-retroarch-playlist)
- [Compare a checksum](#compare-a-checksum)

<!-- END doctoc -->

## Identify a file

1. Open [Identify](https://rom-weaver.com/identify-rom).
2. Add one or more ROMs or supported archives, or choose them with **Choose ROMs or archives** on this page, or drop them here to open Identify with them. Each file gets its own result.
3. Wait for identification to finish.
4. Read the result on the ROM card. Its **Checks** drawer lists the checksums; switch from **Simple** to **Detailed** to add the **Identify** drawer. The switch shows both names and fills in the active one.

An archive can produce several results. Each result names its member so you can tell which ROM it describes.

An unknown ROM shows one neutral **No match** notice above its card, with its checksums still listed. It means no matching checksum was found in the available data. It does not prove that your file is corrupt. Homebrew, modified ROMs, and unlisted releases can be unknown.

If several records share the checksums, read every candidate. If identification data could not load, check your connection and select **Retry identification**. When only some ROMs in an archive could not be classified, the matched ones still show their results, and Retry identification runs the archive again.

<figure class="docs-screenshot">
  <picture data-docs-screenshot-theme="light">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/identify-checks-mobile-light.avif" width="1170" height="2708">
    <source type="image/avif" srcset="../screenshots/identify-checks-desktop-light.avif" width="1770" height="1648">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/identify-checks-mobile-light.webp" width="1170" height="2708">
    <img src="../screenshots/identify-checks-desktop-light.webp" alt="Identify result for the homebrew sample with no database match and visible checksum rows in the light theme" width="1770" height="1648">
  </picture>
  <picture data-docs-screenshot-theme="dark">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/identify-checks-mobile-dark.avif" width="1170" height="2708">
    <source type="image/avif" srcset="../screenshots/identify-checks-desktop-dark.avif" width="1770" height="1648">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/identify-checks-mobile-dark.webp" width="1170" height="2708">
    <img src="../screenshots/identify-checks-desktop-dark.webp" alt="Identify result for the homebrew sample with no database match and visible checksum rows in the dark theme" width="1770" height="1648">
  </picture>
  <figcaption>An unknown ROM still has checksums. This example uses the supplied homebrew ROM.</figcaption>
</figure>

## Search without a file

Follow [Search ROM checksums](search-rom-checksums-browser.md) to look up an existing CRC32, MD5, or SHA-1 hash. That guide also covers finding releases by game name.

## Inspect known cheats

1. Add a ROM or archive and wait for Identify to finish.
2. Select **View cheats** on the matching result or expected-ROM candidate.
3. Search the matched game's known codes.
4. Open **Code details** for original database fields and import warnings.

This view is for inspection. It includes checksum-only matches and candidates found inside archives, even when rom-weaver has not verified that a code is compatible with those exact bytes. Open [Apply cheat codes](https://rom-weaver.com/apply-cheats) or [Create a patch from cheat codes](https://rom-weaver.com/create-rom-cheat-patch) to classify and use a code.

## Read a ROM header or write a fixed copy

1. Add your ROMs, or archives that hold one ROM, to [Identify](https://rom-weaver.com/identify-rom). Extract one ROM first from an archive that holds several. A compressed disc image, such as CHD or RVZ, is not unpacked.
2. Open **ROM header** below the results. It lists what each ROM's own header says.
3. Select the change you want. Only changes that apply to that ROM are offered: **Remove header**, **Add a blank copier header**, **Fix the checksum**, or **Convert to** another N64 byte order.
4. The changed copy downloads, and your file stays as it was. Select **Download** to save the copy again.

## Make a RetroArch playlist

1. Add the ROMs for one system and wait for Identify to finish.
2. Open **Make a RetroArch playlist** below the results.
3. Enter the **Database name**: RetroArch's name for the system, such as `Nintendo - Super Nintendo Entertainment System`. The playlist file takes this name.
4. Enter the **Folder on the device**: the folder these files are in on the device that runs RetroArch, such as `/storage/roms/snes`.
5. Select **Download**, then copy the `.lpl` file into RetroArch's playlists folder.

Each game appears under the name Identify found. Identify cannot name a file with no match. It also cannot name one with differently named matches, or one without exactly one ROM. The drawer lists those files and keeps the download off. Select **Replace the ROMs** and add the files without them, or select **List them under their file names**.

## Compare a checksum

Open **Checks** on the ROM card. Compare the same algorithm with the value in the patch author's notes. Select a checksum row to copy it.

For an archive, these checks describe the ROM inside it. A checksum for the ZIP itself is different.

Some cards include variants, such as a ROM without its copier header. Compare the form the author specifies. If the values differ, follow [Fix a checksum error](fix-checksum-errors.md).

For SHA-256 and other algorithms, or to compare a pasted value automatically, use [Checksum a ROM](checksum-roms-browser.md).

For data sources and offline requirements, see [Where identify data comes from](../explanation/identify-sources.md). Terminal procedures are in [Identify and hash ROMs from the CLI](identify-and-hash-files.md).
