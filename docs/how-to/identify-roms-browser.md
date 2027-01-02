# Identify a ROM by checksum in the browser

Use the browser ROM identifier to find a game's recorded name, region, and revision from its checksum (file fingerprint). Your file stays on your device.

Already have a hash? [Search ROM checksums](search-rom-checksums-browser.md) without adding a file.

Use [Checksum](checksum-roms-browser.md) to compare a file against a published hash. Use the [Emulator](test-roms-in-browser.md) to test playback—a game starting does not prove it is the exact ROM a patch needs.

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
2. Drop one or more ROMs or archives onto the page, or select **Choose ROMs or archives**. Each file gets its own result.
3. Wait for identification to finish.
4. Read the result on your ROM's card. The closed **Properties** header names the checksums inside. Open it to see and copy their values, or use the **Simple / Detailed** switch at the top of the panel (or in **Settings**) to turn on **Detailed** view and open the **Identify** section.

An archive can produce several results. Each result shows the file's path inside the archive so you can tell which ROM it describes.

An unknown ROM shows a **No match** notice with its checksums still listed. That only means no matching record was found. It does not prove that your file is corrupt. Homebrew, modified ROMs, and unlisted releases often have no match.

Matched games also include a **ROM hack websites** section (or **Search for ROM hacks** when no direct game page is listed) with links to pages or site searches for that game.

If several records share the same checksum, read every candidate. If identification data could not load, check your connection and select **Retry identification**. When only some ROMs in an archive could not be matched, the matched ones still appear, and **Retry identification** runs the archive again.

<figure class="docs-screenshot">
  <picture data-docs-screenshot-theme="light">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/identify-checks-mobile-light.avif" width="1170" height="2837">
    <source type="image/avif" srcset="../screenshots/identify-checks-desktop-light.avif" width="1770" height="1756">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/identify-checks-mobile-light.webp" width="1170" height="2837">
    <img src="../screenshots/identify-checks-desktop-light.webp" alt="Identify result for the homebrew sample with no database match and visible checksum rows in the light theme" width="1770" height="1756" loading="lazy" decoding="async">
  </picture>
  <picture data-docs-screenshot-theme="dark">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/identify-checks-mobile-dark.avif" width="1170" height="2837">
    <source type="image/avif" srcset="../screenshots/identify-checks-desktop-dark.avif" width="1770" height="1756">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/identify-checks-mobile-dark.webp" width="1170" height="2837">
    <img src="../screenshots/identify-checks-desktop-dark.webp" alt="Identify result for the homebrew sample with no database match and visible checksum rows in the dark theme" width="1770" height="1756" loading="lazy" decoding="async">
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

This view is for inspection. It includes checksum-only matches and candidates found inside archives, even when ROM Weaver has not verified that a code is compatible with those exact bytes. Open [Apply cheat codes](https://rom-weaver.com/apply-cheats) or [Create a patch from cheat codes](https://rom-weaver.com/create-rom-cheat-patch) to classify and use a code.

## Read a ROM header or write a fixed copy

Open **ROM header** below the results to inspect a ROM's internal header (the info block stored inside the game file, like its title and region). To change one, see [Add or remove a ROM header](edit-rom-headers-browser.md).

## Make a RetroArch playlist

1. Add the ROMs for one system and wait for Identify to finish.
2. Open **RetroArch playlist** below the results.
3. Enter the **Database name** using RetroArch's system name, such as `Nintendo - Super Nintendo Entertainment System`. The playlist file uses this name.
4. Enter the **Folder on the device** where these files live on your RetroArch device, such as `/storage/roms/snes`.
5. Wait until the button changes from **Download playlist** to **Download `<database name>.lpl`**, then select it and copy the file into RetroArch's playlists folder.

Each matched game appears under the name Identify found. Identify cannot name a file with no match, conflicting game names, or an archive that holds more than one ROM. The playlist box lists those files and keeps the download disabled. Either remove them with each card's remove button, select **Replace the ROMs** at the top of the page to add only matched files, or check **List it under its file name** (or **List them under their file names**).

## Compare a checksum

Open **Properties** on the ROM card and compare the matching algorithm with the value in the patch's readme. Select any checksum row to copy it.

For an archive, these checks describe the ROM inside it. A checksum for the ZIP itself is different.

Some cards also list variants, such as a copy without its copier header (an extra 512-byte header added by old cartridge backup devices). Compare the exact form the patch author specifies. If the values differ, follow [Fix a checksum error](fix-checksum-errors.md).

For SHA-256 and other algorithms, or to compare a pasted value automatically, use [Checksum a ROM](checksum-roms-browser.md).

For data sources and offline requirements, see [Where identify data comes from](../explanation/identify-sources.md). Terminal procedures are in [Identify and hash ROMs from the CLI](identify-and-hash-files.md).
