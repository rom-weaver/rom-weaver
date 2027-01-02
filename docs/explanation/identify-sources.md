# Where identify data comes from

`identify` matches your file's digital fingerprints (checksums) locally against game databases that ship with ROM Weaver.

It never sends a checksum, file name, platform, or title to a lookup service.

<!-- START doctoc -->
## Table of contents

- [Primary and fallback data](#primary-and-fallback-data)
- [Source precedence](#source-precedence)
- [Legacy variants](#legacy-variants)
- [Licensing](#licensing)
- [Local operation](#local-operation)
- [Related](#related)

<!-- END doctoc -->

## Primary and fallback data

[Libretro Database](https://github.com/libretro/libretro-database) supplies the main game info. ROM Weaver builds from one pinned version of that database.

[OpenGood](https://github.com/SnowflakePowered/opengood) supplies older GoodTools file records that Libretro does not know. ROM Weaver also pins this source to an exact version.

## Source precedence

ROM Weaver matches files by their size, digital fingerprint type, and whether the fingerprint covers the whole file or skips an extra header. When both databases know the game, Libretro provides the title, region, and revision, and the result credits both sources.

An overlap produces one combined lookup entry that lists both sources. OpenGood adds an entry only when Libretro does not have that fingerprint.

## Legacy variants

An entry found only in OpenGood is marked as a historical (legacy) variant. It keeps its GoodTools labels, such as verified dumps, broken files (bad dumps), padded oversized files (overdumps), fan hacks, and modified copies with built-in cheat menus (trainers).

Those labels describe the historical dump. They do not replace the title or override Libretro.

## Licensing

Libretro Database uses CC-BY-SA-4.0. OpenGood uses CC0-1.0. The generated identify artifacts remain separate from the application license.

Each identify database manifest records each source name, URL, exact source version, license, and build date. Each match also records which database supplied its entry.

## Local operation

Release packages include the default pack groups. Optional groups ship as separate application assets.

The webapp downloads default packs during background preparation. Optional groups can be installed together. A lookup can also download a missing pack and cache it after an integrity check.

The pack is an application asset; the checksum comparison happens locally. The request identifies the pack, not the ROM checksum or filename. Offline identification needs the relevant pack cached. [Prepare for offline use](../how-to/browser-settings.md#prepare-for-offline-use) covers the optional packs.

A checksum with no file behind it - the expected ROM a weave or a patch declares - is looked up the same local way. ROM Weaver still sends nothing.

## Related

- [Identify a ROM by checksum in the browser](../how-to/identify-roms-browser.md)
- [Search ROM checksums](../how-to/search-rom-checksums-browser.md)
- [Prepare for offline use](../how-to/browser-settings.md#prepare-for-offline-use)
- [Identify and hash ROMs from the CLI](../how-to/identify-and-hash-files.md)
- [CLI reference](../reference/cli.md#identify)
- [ROM identify data](../development/identify-data.md)
- [Why your files stay on your device](local-first.md)
