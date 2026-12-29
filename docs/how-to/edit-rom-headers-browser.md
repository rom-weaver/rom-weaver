# Add or remove a ROM header online

Remove or add a blank SNES copier header, or fix a ROM header checksum. Convert Nintendo 64 .z64, .v64, and .n64 byte order in your browser. No uploads.

<!-- START doctoc -->
## Table of contents

- [Open the ROM header](#open-the-rom-header)
- [Remove a header from a ROM](#remove-a-header-from-a-rom)
- [Add a header to a SNES ROM](#add-a-header-to-a-snes-rom)
- [Fix a header checksum](#fix-a-header-checksum)
- [Convert a Nintendo 64 ROM between z64, v64, and n64](#convert-a-nintendo-64-rom-between-z64-v64-and-n64)

<!-- END doctoc -->

## Open the ROM header

1. Open [Identify](https://rom-weaver.com/identify-rom).
2. Add your ROM, or an archive that holds one ROM.
3. Open **ROM header** below the results.

The panel shows the ROM's own header, such as its title, region, and checksum. It offers only the changes that apply to that ROM. Each change downloads a new copy, and your file stays as it was.

If an archive holds several ROMs, [extract one first](extract-files-browser.md). The **ROM header** panel does not read compressed disc images, such as CHD or RVZ.

## Remove a header from a ROM

1. Check **Copier header** in the list. It shows the header's kind and size.
2. Select the **Remove** button. It names the header's size, such as **Remove 512-byte header**.
3. If the copy does not save, select **Download**.

A SNES `.smc` file downloads as `.sfc`. Other files keep their extension and gain `(no header)` in the name.

Keep the original of a Nintendo Entertainment System (NES) ROM. Emulators read its iNES header to run the game.

## Add a header to a SNES ROM

Some older SNES patches expect a ROM with a 512-byte copier header.

1. Add the headerless `.sfc` ROM and open **ROM header**.
2. Select **Add a blank copier header**.
3. If the copy does not save, select **Download**.

An `.sfc` file downloads as `.smc`. The button is missing when the ROM already has a copier header. It is also missing when the file size suggests one.

You do not need this step to patch with rom-weaver. [Apply](apply-rom-patches.md) has [header controls](fix-checksum-errors.md#cartridge-header-differences) of its own.

## Fix a header checksum

1. Check **Checksum** in the list. A wrong value shows the stored and expected checksums.
2. Select **Fix the checksum**.
3. If the copy does not save, select **Download**.

The button appears only when the stored checksum is wrong. This changes the checksum inside the ROM. It does not turn a different revision into the one a patch needs. For that error, see [Fix a source ROM checksum mismatch](fix-checksum-errors.md).

## Convert a Nintendo 64 ROM between z64, v64, and n64

Nintendo 64 (N64) dumps come in three byte orders. **Byte order** in the list shows which one yours uses.

1. Select the order you need, such as **Convert to .v64**. The panel offers the two orders your ROM does not use.
2. If the copy does not save, select **Download**.

Renaming the file does not change its byte order.

For the systems and fields rom-weaver reads, see [Header fields](../reference/cli.md#header-fields).
