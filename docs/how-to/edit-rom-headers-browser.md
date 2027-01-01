# Add or remove a ROM header online

Inspect and fix ROM headers, add or remove SNES copier headers, and convert N64 byte order in your browser with no uploads.

A ROM header is the short info block stored at the start of a game file—or an extra 512-byte copier header added by old cartridge backup devices. Use this tool when a patch expects or rejects a SNES copier header, when a ROM has a damaged header checksum, or when an N64 emulator or patch expects `.z64`.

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
2. Select the **Remove** button, such as **Remove 512-byte header**.
3. Wait for the new copy to download. If it does not save automatically, select **Download `<file name>`** (for example, **Download `game.sfc`**).

A SNES `.smc` file downloads as `.sfc`. Other files keep their extension and add `(no header)` to the name.

Keep the original copy of a Nintendo Entertainment System (NES) ROM. Emulators need its iNES header (the standard 16-byte info header that tells NES emulators how the cartridge works) to run the game.

## Add a header to a SNES ROM

Some older SNES patches expect a ROM with an extra 512-byte copier header.

1. Add the headerless `.sfc` ROM and open **ROM header**.
2. Select **Add a blank copier header**.
3. If the copy does not save automatically, select **Download `<file name>`**.

An `.sfc` file downloads as `.smc`. The button is hidden when the ROM already has a copier header, or if the file size already includes an extra 512 bytes (such as an unrecognized copier header).

You do not need this step to patch with ROM Weaver. [Apply](apply-rom-patches.md) has [header controls](fix-checksum-errors.md#cartridge-header-differences) of its own.

## Fix a header checksum

1. Check **Checksum** in the list. A wrong value shows both the stored checksum and the expected checksum.
2. Select **Fix the checksum**.
3. If the copy does not save automatically, select **Download `<file name>`**.

The button appears only when the stored checksum is wrong. Fixing this updates the checksum inside the ROM's header, but it will not turn a different game revision into the one a patch needs—for that error, see [Fix a source ROM checksum mismatch](fix-checksum-errors.md).

## Convert a Nintendo 64 ROM between z64, v64, and n64

Nintendo 64 ROMs store their bytes in one of three orders, depending on how the cartridge was backed up. **Byte order** in the list shows which one your file uses. Most modern N64 emulators and ROM patches expect `.z64`.

1. Select the format you need, such as **Convert to .z64**. The panel offers the two orders your ROM does not currently use.
2. If the copy does not save automatically, select **Download `<file name>`**.

Simply renaming the file extension does not change its byte order.

For the systems and fields ROM Weaver reads, see [Header fields](../reference/cli.md#header-fields).
