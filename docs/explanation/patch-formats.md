# BPS vs IPS, UPS, xdelta, PPF: ROM patch formats

BPS checks ROM checksums and handles large files. IPS has no checks and a 16 MiB limit. Compare BPS vs IPS, UPS, xdelta, and PPF here.

<a id="choosing-a-patch-format"></a>

<a id="rom-patch-formats-compared-bps-ips-ups-xdelta-and-ppf"></a>

<a id="bps-vs-ips-ups-xdelta-and-ppf-rom-patch-formats-compared"></a>

<!-- START doctoc -->
## Table of contents

- [Applying a patch? Use the format you received](#applying-a-patch-use-the-format-you-received)
- [What separates patch formats?](#what-separates-patch-formats)
- [BPS](#bps)
- [IPS and IPS32](#ips-and-ips32)
- [UPS](#ups)
- [xdelta and VCDIFF](#xdelta-and-vcdiff)
- [PPF](#ppf)
- [Other supported formats](#other-supported-formats)
- [How ROM Weaver picks a patch's bytes](#how-rom-weaver-picks-a-patchs-bytes)
  - [Interleaved Genesis dumps are not a header question](#interleaved-genesis-dumps-are-not-a-header-question)
- [Which format should I choose?](#which-format-should-i-choose)

<!-- END doctoc -->

## Applying a patch? Use the format you received

An existing patch's format is already chosen. With the clean ROM, ROM Weaver can convert it in the [browser](../how-to/convert-patch-format-browser.md) or the [CLI](../how-to/cli-create.md#convert-a-patch-to-another-format). The [format table](../reference/formats.md#patch-formats) lists what ROM Weaver can apply and create. To apply one, follow the [BPS](../how-to/apply-bps-patch-browser.md), [IPS](../how-to/apply-ips-patch-browser.md), [UPS](../how-to/apply-ups-patch-browser.md), or [xdelta](../how-to/apply-xdelta-patch-browser.md) guide.

Converting a patch does not fix a source checksum mismatch. The mismatch concerns the starting bytes, not the patch format. [Fix a checksum error](../how-to/fix-checksum-errors.md) gives the procedure.

This guide is for people publishing a patch.

## What separates patch formats?

Every format on this page records the same thing: which bytes changed. What separates them is how much they know about the file you are supposed to start from.

Some store a checksum of the original inside the patch. When a user feeds in the wrong file, the patcher stops and says so. Others have no source checks, so the patcher can apply changes to the wrong ROM without detecting the mistake.

That difference decides most of your choice. For cartridge releases, built-in validation helps users detect a wrong starting file. Disc-sized files make patch size and tool support more important.

| Format | Built-in validation | Size and layout limits | Compatibility and common use |
| --- | --- | --- | --- |
| BPS | CRC32 checksums for source, output, and patch | Stores file sizes and byte positions cleanly; ROM Weaver creates BPS only when the original and modified files total at most 214,748,364 bytes (about 204.8 MiB) | Cartridge releases with a BPS-compatible patcher |
| IPS / IPS32 | No source, output, or patch checksum | IPS positions use 24 bits (only works below 16 MiB); IPS32 uses 32-bit positions for larger files | IPS for older patchers; IPS32 requires explicit tool support |
| UPS | CRC32 checksums for source, output, and patch | Flexible file sizes and byte positions, without IPS's 16 MiB limit | Releases whose community tools expect UPS |
| xdelta / VCDIFF | Checks vary by encoder and options; per-chunk checks do not verify the entire starting file | Processes large files in chunks (windows); exact limits and extensions vary | Large binaries and disc images with compatible VCDIFF tools |
| PPF | PPF1 has no source check; PPF2 checks file size and a small sample piece; PPF3 can check a sample piece | PPF1/2 use 32-bit file positions; PPF3 uses 64-bit positions; exact disc layout matters | Disc releases using PPF-compatible tools |

These are format differences, not promises about every patcher's limits or validation settings. Checking a small sample piece cannot prove that the whole starting file matches. The [implementation references](../development/references.md#patch-reference-implementations) document the parsers and external format sources.

No format records every human requirement. Region, revision, header state, patch order, and expected checksums still need clear [release notes](../how-to/create-rom-patches.md#write-useful-release-notes).

## BPS

BPS stores a checksum of the original, of the finished file, and of the patch itself. A patcher can therefore reject the wrong starting file, and confirm the result came out right.

That makes it a strong default for cartridge games when your audience has a BPS-compatible patcher. ROM Weaver applies BPS and creates it in memory, so the original and modified files together can total at most 214,748,364 bytes (about 204.8 MiB, so two 102.4 MiB files). Create stops offering BPS above that total and suggests xdelta; to publish one, see the [browser](../how-to/create-rom-patches.md) or [CLI](../how-to/cli-create.md) create guide.

## IPS and IPS32

IPS is widely supported by older patchers. Its records write bytes at fixed file positions (offsets), and it can also set a final file size. It stores no checksum of the original, so an IPS patcher cannot confirm it was handed the right starting file. ROM Weaver reads the patch layout for hints (see [How ROM Weaver picks a patch's bytes](#how-rom-weaver-picks-a-patchs-bytes)), but hints are not proof.

IPS favors compatibility with old tools over built-in error detection. Published source checksums can fill that information gap.

IPS also has a hard limit in its 24-bit file positions. It cannot encode a change that starts at or beyond 16 MiB. Create stops offering IPS when either input reaches that boundary. IPS32 widens those positions so larger files work. ROM Weaver applies both. Browser Create makes IPS but not IPS32; the [CLI](../how-to/cli-create.md) makes both.

## UPS

UPS stores CRC32 checksums of the input, output, and patch itself. Like BPS, it can detect a wrong starting file and a damaged patch.

UPS remains useful in communities whose tools expect it. ROM Weaver applies and creates it.

## xdelta and VCDIFF

VCDIFF is a general-purpose format for describing the difference between any two files. xdelta is the widely used tool built around it, and its name is what most people say.

It handles large binaries and disc images well, which is why disc projects reach for it. Patches turn up as `.xdelta`, `.delta`, `.dat`, and `.vcdiff`.

An xdelta patch's checks depend on the tool and options that made it. Checking small output chunks does not verify the entire starting file. A patch made with xdelta3's "armor" option embeds full-file verification fingerprints (BLAKE3 checksums) in its file header. They cover both the starting file and the output, and ROM Weaver verifies both. Otherwise, separate published source and output checksums remove that uncertainty.

ROM Weaver applies xdelta and VCDIFF. Browser Create makes xdelta but not plain VCDIFF; the [CLI](../how-to/cli-create.md) makes both. `xdelta` adds xdelta3 extras such as a header (holding file names and a `rom-weaver` version tag), chunk checks (Adler32), and optional extra compression, while `vcdiff` writes the plain format without them.

## PPF

PPF was designed for disc patching and remains in use. PPF1 has no starting-file check; PPF2 checks the file size and a small sample piece. PPF3 supports optional sample checks, 64-bit positions for larger discs, and undo data. These small checks are not whole-file checksums.

Disc layouts add another source of mismatch. A `.bin` or `.iso` extension does not identify the track layout, image format, or dump. Those differences change the bytes a patch expects.

ROM Weaver applies and creates PPF.

## Other supported formats

Less common formats often reflect one platform's tools or a specialized workflow, such as Dreamcast DCP. Apply support and creation support can differ.

The [full format table](../reference/formats.md#patch-formats) is the authoritative list of names, extensions, and what ROM Weaver can currently apply and create. The [browser Apply guide](../how-to/apply-rom-patches.md#apply-aps-apsgba-rup-and-other-patch-formats) covers the byte-level formats and single-file HDiffPatch requirements. Dreamcast DCP rebuilds a whole GD-ROM disc rather than one file's bytes; see the [browser](../how-to/apply-rom-patches.md#apply-a-dreamcast-dcp-patch) and [CLI](../how-to/cli-apply.md#apply-a-dreamcast-dcp-patch) guides.

## How ROM Weaver picks a patch's bytes

Some dumps contain an extra copier header before the ROM data. Others, especially Nintendo 64 dumps, store the same data in different byte orders. A patch needs the exact layout its author used.

ROM Weaver checks expected checksums first, preferring any checks you supplied or a weave's checks over the patch's own checks. If needed, it tries the file with and without a copier header, or in another Nintendo 64 byte order, to find a match.

When a patch has no checksums, ROM Weaver falls back to clues in the patch itself, such as where edits land and whether the result produces a valid ROM header or Nintendo 64 boot checksum. These clues help guess the layout for the first patch, though they are not proof like a checksum. Later patches in a chain rely on checksums instead of repeating that guess.

When clues cannot tell two layouts apart, ROM Weaver leaves the file unchanged. You should still verify any guessed result against what the author expects, and publishing checksums removes that uncertainty.

The [architecture guide](../development/ARCHITECTURE.md#patch-apply-rom-copier-headers) records the exact decision rules and implementation paths. [Fix a checksum error](../how-to/fix-checksum-errors.md) covers what to check in the browser.

### Interleaved Genesis dumps are not a header question

A Sega Genesis `.smd` dump starts with 512 bytes and scrambles the rest of the game's bytes in alternating pairs across 16 KiB chunks. Simply chopping off the first 512 bytes still leaves scrambled data that a patch cannot match.

ROM Weaver therefore does not treat an `.smd` file as having a removable copier header. It recognizes the scrambled dump and leaves it alone, which also stops a misnamed `.smd` from being read as a headered Super Nintendo ROM—every `.smd` file happens to have the same size as a headered Super Nintendo dump.

## Which format should I choose?

- **Applying somebody's patch:** the format they gave you, with the exact file they documented.
- **Publishing for a cartridge game:** BPS, for the checksums it carries.
- **Publishing where old patchers must work:** IPS, with checksums in your release notes.
- **Publishing for a disc or a very large file:** xdelta/VCDIFF or PPF, or whatever that platform's community already uses.
- **Publishing several patches at once:** any of the above, plus a ROM Weaver weave to record the order, the optional pieces, and the checksums.

[Create a patch](../how-to/create-rom-patches.md) covers creation and reconstruction checks.
