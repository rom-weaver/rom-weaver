# Convert BPS to IPS and other ROM patch formats

Convert a ROM patch to another format, such as BPS to IPS or IPS to BPS, with [Create a ROM patch](https://rom-weaver.com/create-rom-patch). You need the clean ROM the patch was made for.

Files stay on your device. Comparing formats instead of converting? Read [BPS vs IPS, UPS, xdelta, and PPF](../explanation/patch-formats.md).

<!-- START doctoc -->
## Table of contents

- [What do you need?](#what-do-you-need)
- [Convert the patch](#convert-the-patch)
- [Check the converted patch](#check-the-converted-patch)
- [Which format should you pick?](#which-format-should-you-pick)

<!-- END doctoc -->

## What do you need?

- The patch to convert, such as a `.bps`, `.ips`, `.ups`, or `.xdelta` file.
- The clean ROM that patch expects. A patch only stores what changed, so Create needs this ROM to rebuild those changes.

## Convert the patch

1. Open [Create a ROM patch](https://rom-weaver.com/create-rom-patch).
2. Add the clean ROM and the patch together. Create switches to **Patches & cheats** and shows the ROM as **Original**.
3. Open the patch card's **Properties** to confirm there is no [checksum mismatch](fix-checksum-errors.md). Formats without built-in checksums (such as `.ips`) cannot warn you if you pick the wrong ROM, so double-check that you loaded the exact clean ROM the patch expects.
4. In **Create patch**, choose the new format (such as `.bps` or `.ips`) from the format dropdown beside the filename box.
5. Choose **Create patch & download**.

The format dropdown follows [file sizes](create-rom-patches.md#format-size-limits), not whether the game is a disc image. Above 256 MiB, only `.xdelta` and `.ppf` are offered. The dropdown automatically hides formats that exceed your ROM's size limits, so pick `.xdelta` (or `.bps` when file sizes allow) if your preferred format is not listed.

To merge several patches or add cheats, see [Build from patches and cheats](create-rom-patches.md#build-from-patches-and-cheats).

## Check the converted patch

After downloading, select **Try the patch** to test the new patch in Apply right away. To confirm the new patch builds the exact same ROM as the original patch:

1. In [Apply](https://rom-weaver.com/apply-rom-patches), apply the original patch to your clean ROM. (Apply downloads a new file and never edits your clean ROM, so no manual copy is needed.)
2. Apply the converted patch to the same clean ROM, and give the second download a different filename.
3. Drop the first patched ROM into [Checksum file](https://rom-weaver.com/file-checksum) and copy its SHA-1 (or CRC32) fingerprint.
4. Drop the second patched ROM into [Checksum file](https://rom-weaver.com/file-checksum) and paste the first fingerprint into **Compare with an expected checksum** to confirm they match.

## Which format should you pick?

[BPS vs IPS, UPS, xdelta and PPF](../explanation/patch-formats.md) compares checksum protection and size limits. IPS cannot store which ROM it expects, so publish the clean ROM's checksum with any IPS patch.
