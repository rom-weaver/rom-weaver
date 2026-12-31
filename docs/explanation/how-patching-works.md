# How ROM patching works: checksums and order

A ROM patch only works on the exact file it was made for. The file version, checksum, and patch order decide whether the patched game comes out right.

The [online ROM patcher](https://rom-weaver.com/apply-rom-patches) checks them before it writes a file.

<a id="how-rom-patching-works"></a>

<!-- START doctoc -->
## Table of contents

- [A patch is not a game](#a-patch-is-not-a-game)
- [Why the exact starting file matters](#why-the-exact-starting-file-matters)
- [What a checksum proves, and what a filename does not](#what-a-checksum-proves-and-what-a-filename-does-not)
- [Why forcing past a mismatch is risky](#why-forcing-past-a-mismatch-is-risky)
- [Why patch order matters](#why-patch-order-matters)
- [Compression changes the bytes](#compression-changes-the-bytes)
- [Words used in the interface](#words-used-in-the-interface)
- [Related](#related)

<!-- END doctoc -->

## A patch is not a game

A ROM is a copy of a game stored in one or more files. A patch is usually a smaller file that describes changes to one exact version of that game. The change might be a translation, a bug fix, restored content, or a new set of levels.

Think of a patch as a list that says "replace these bytes with those bytes." You supply your own clean game file. rom-weaver combines the two and writes a new file, leaving the clean file alone.

A patch usually avoids distributing the complete original ROM. It can still contain copyrighted bytes; the patch format alone does not establish redistribution rights. The guided samples are homebrew ROMs written for this project.

## Why the exact starting file matters

A USA release and a Japanese release may look like the same game, but their bytes differ. The same is true for later game printings (revisions), extra copier info at the front of some cartridge dumps (headers), and Nintendo 64 files saved in a different byte arrangement (byte order). A patch with built-in starting-file checks (source checks) can reject a different release. Without those checks, the patch can change the wrong bytes and produce a broken file.

The patch author picked one file. Your job is to start from that same file. rom-weaver compares the available checks against that starting file.

## What a checksum proves, and what a filename does not

A checksum is a digital fingerprint calculated from every byte in a file. Different checksums prove the files differ. Two different files almost never share a checksum, though rare overlaps (collisions) can happen with older formats like CRC32. SHA-256 is much more reliable. Renaming a file does not change its checksum.

A filename proves nothing. The author may have named the ROM one way while your dumping tool named the same bytes another way. Two different files can carry the same name.

So rom-weaver treats them differently:

- A **name** mismatch is a warning. It is a hint, not a verdict.
- A **size or checksum** mismatch is strict. The bytes differ, and something needs to be fixed before you continue.

When a checksum disagrees, the fix is to find the right starting file, not to switch patch formats and not to enable an override. [Fix a checksum error](../how-to/fix-checksum-errors.md) works through the usual causes.

## Why forcing past a mismatch is risky

A checksum override skips the safety check. It does not repair the file.

The patch may still create a result that boots and fails much later. Code can jump to the wrong data, text can overwrite another table, or a save can become corrupt hours into play. A successful output is not proof of a correct result.

Overrides exist for authors doing controlled research and recovery. For normal use, the matching original is the fix.

## Why patch order matters

Patch sets use two relationships. Independent patches are made from the same original ROM. Dependent patches are made from the result of an earlier patch.

By default, each patch builds on the result of the earlier patches. rom-weaver checks each patch against the starting file its creator actually tested it on. A weave (a recipe file bundling patches and settings) can keep patches for separate disc tracks independent, or point a patch at one specific earlier result. [Weave execution targets](bundles.md#why-the-order-lives-in-the-file) explains how those options work.

Order still matters. Later changes can overlap earlier changes, and a dependent patch must follow the result it expects.

Only the author knows the intended rule and order. A weave records both values so users do not reconstruct them from filenames.

## Compression changes the bytes

A compressed file does not have the same checksum as the game file inside it, so a `.chd` will not match a database entry for the `.bin` it was made from. That is expected, not a fault. Both the browser **Checksum** tool and the CLI `checksum` command unwrap many containers automatically, so you check the game file inside rather than the compressed wrapper around it.

[Choosing a compression format](compression-formats.md) covers what each container is for.

## Words used in the interface

- **ROM**: the game file you already have.
- **Patch**: the smaller file that describes changes to one ROM.
- **Original**: the clean, unchanged ROM a patch was created from.
- **Modified**: the finished, changed ROM that a patch produces (or was created from).
- **Checksum**: a digital fingerprint calculated from every byte in a file.
- **Region**: the market a release was made for, such as USA, Japan, or Europe.
- **Revision**: a later printing of the same game.
- **Header (copier header)**: extra bytes added to the front of some cartridge dumps by old backup hardware.
- **Patch order**: the sequence used when several patches build on one another.
- **Weave**: a single recipe file that records a ROM's checks, patch files, order, choices, and output settings. See [What a weave is](bundles.md).

## Related

- [Choosing a patch format](patch-formats.md) when you are the one publishing.
- [Why your files stay on your device](local-first.md) for what rom-weaver does and does not send anywhere.
- [Supported formats](../reference/formats.md) for the authoritative tables.
