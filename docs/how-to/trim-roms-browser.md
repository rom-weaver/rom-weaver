# How to trim NDS, GBA and 3DS ROMs online

Trim unused padding from Nintendo DS, Game Boy Advance, 3DS, and Xbox XISO images. You can also pad a trimmed ROM back to full size. Files stay on your device.

Use Trim to download the smaller copy. Keep the original for future patches.

<!-- START doctoc -->
## Table of contents

- [Open Trim](#open-trim)
- [Save a trimmed copy](#save-a-trimmed-copy)
- [Restore padding](#restore-padding)

<!-- END doctoc -->

## Open Trim

1. Open [Trim](https://rom-weaver.com/trim-rom). No setting needs to be enabled first.
2. Add the ROM or its archive, or choose a ROM with **Choose a ROM to trim** on this page, or drop it here to open Trim with it. The drop zone lists the accepted file types by platform: Nintendo DS/DSi, Game Boy Advance, Nintendo 3DS, and Xbox XISO, plus archives.
3. Select the required member if an archive contains several candidates.
4. Wait for reading, checksumming, and identification to finish.

Once the ROM is staged, the output step states what the run will do for that file. A file Trim does not support gets a notice instead; use [Compress](convert-roms-browser.md) for other files. The [trim support reference](../reference/formats.md#trim-support) lists supported formats and restoration limits.

## Save a trimmed copy

1. Check the selected file in the ROM card. Open **Checks** to record its original checksums.
2. Choose an output name and format.
3. Select **Trim & download**. The run starts at once, or waits in the queue while the ROM is still being read.
4. Read the warning dialog that opens, then select **Got it**. The dialog is informational: closing it, by button, Esc, or clicking outside, never cancels or changes the run.
5. Save the result and test it in the emulator or hardware you use.

The format starts from **Download format** in [Settings](browser-settings.md). Defaults are ZIP for DS/DSi, GBA, and Xbox XISO, and Z3DS for 3DS. If you chose `.7z` or plain output in Settings, Trim uses that instead. Change it in the output step for one run.

GameCube and Wii discs cannot be trimmed: Trim flags them when staged and keeps the button disabled. An archive that holds only discs is flagged from its file list and the discs' first bytes, without extracting them. Convert them to RVZ with [Compress](convert-to-rvz-browser.md) instead.

The format list offers the ROM's own extension, ZIP, and 7z. Z3DS appears only for a 3DS ROM, and CHD is never offered for an Xbox XISO, which cannot be stored as CHD. A 3DS ROM is trimmed from inside a `.z3ds`, `.zcci`, `.zcxi`, ZIP, or 7z file; a `.z3ds` or `.zcci` input keeps its own extension.

A trimmed NDS, GBA, or 3DS ROM ends in a 12-byte revert marker that records the removed padding, so [Restore padding](#restore-padding) can rebuild the original exactly. Tools that read only the ROM's used data ignore it; the [footer format](../development/trim-revert-footer.md) describes its limits. An XISO is rebuilt without its unused space and cannot be restored, so keep the original.

A file without removable padding may have no useful size reduction. A format that is not supported cannot be made trimmable by renaming it.

## Restore padding

Add a trimmed ROM and Trim selects **Restore padding** for it; use the mode toggle in the output step to choose between trimming and restoring. **Restore & download** also starts at once and opens a warning dialog.

Restoring is byte-exact only for a ROM trimmed with a revert marker, which browser Trim always writes for NDS, GBA, and 3DS ROMs. Without one, the padding is rebuilt as `0xFF`: a 3DS cart image grows to the card size recorded in its header, a `.cxi` stays unchanged because it has no cartridge padding, and other ROMs grow to the next power-of-two size, which may not match the original. XISO trimming does not support restore-padding. A ROM trimmed with the CLI carries a marker only when you enabled the revert marker; see [Trim and restore from the CLI](cli-trim.md#put-the-padding-back). [Compression and trimming](../explanation/compression-formats.md#trim-compress-or-both) explains the difference.
