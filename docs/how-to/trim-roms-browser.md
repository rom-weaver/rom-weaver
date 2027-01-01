# How to trim NDS, GBA and 3DS ROMs online

Trim unused padding from Nintendo DS, GBA, 3DS, and Xbox XISO ROMs, or restore a trimmed ROM back to full size in your browser.

Trimming removes empty filler space at the end of a game file to save storage, while patching usually needs the full original file. Files stay on your device.

Use Trim to download the smaller copy, and keep the original for future patches.

<!-- START doctoc -->
## Table of contents

- [Open Trim](#open-trim)
- [Save a trimmed copy](#save-a-trimmed-copy)
- [Restore padding](#restore-padding)

<!-- END doctoc -->

## Open Trim

1. Open [Trim](https://rom-weaver.com/trim-rom), or if you are reading this guide on rom-weaver, select **Choose a ROM to trim** (or drop a ROM onto this page).
2. Add a Nintendo DS/DSi, Game Boy Advance, Nintendo 3DS, or Xbox XISO ROM, or an archive holding one.
3. If your archive has more than one game file, pick the one you want.
4. Wait for reading, checksumming, and identification to finish.

Once the ROM is ready, the output step states what the run will do for that file. A file Trim does not support gets a notice instead; use [Compress](convert-roms-browser.md) for other files. The [trim support reference](../reference/formats.md#trim-support) lists supported formats and restoration limits.

## Save a trimmed copy

1. Check the selected file. Open **Properties** to copy its original digital fingerprint (checksum) in case you need to verify it later for patching.
2. Choose an output name and format.
3. Select **Trim & download**. The run starts at once, or waits in the queue while the ROM is still being read.
4. Read the warning dialog that opens, then select **Got it**. The dialog is informational: closing it, by button, Esc, or clicking outside, never cancels or changes the run.
5. Save the result and test it in the emulator or hardware you use.

The format starts from **Download format** in [Settings](browser-settings.md). Defaults are ZIP for DS/DSi, GBA, and Xbox XISO, and Z3DS for 3DS. If you chose `.7z` or plain output in Settings, Trim uses that instead. Change it in the output step for one run.

GameCube and Wii discs cannot be trimmed: Trim flags them when added and keeps the button disabled. Convert them to RVZ with [Compress](convert-to-rvz-browser.md) instead.

The format list offers the ROM's own format, ZIP, and 7z, plus Z3DS for 3DS ROMs. A 3DS ROM is trimmed from inside a `.z3ds`, `.zcci`, `.zcxi`, ZIP, or 7z file; a `.z3ds` or `.zcci` input keeps its own extension.

For Nintendo DS, GBA, and 3DS ROMs, browser Trim adds a tiny restore tag so [Restore padding](#restore-padding) can rebuild the exact original file. Tools that read only game data ignore this tag. An Xbox XISO is rebuilt without its unused space and cannot be restored, so keep the original.

A file without removable padding may have no useful size reduction. A format that is not supported cannot be made trimmable by renaming it.

## Restore padding

Add a trimmed ROM and Trim selects **Restore padding** for it; use the mode toggle in the output step to switch between trimming and restoring. **Restore & download** also starts at once and opens a warning dialog.

Restoring is byte-exact only for a ROM trimmed with a revert marker (restore tag), which browser Trim always adds for DS, GBA, and 3DS ROMs. Without that tag, Trim fills the missing space back in using standard empty padding, which may not match the original file byte for byte. Xbox XISO trimming does not support restoring. The [trim support reference](../reference/formats.md#trim-support) lists exact restoration limits.

A ROM trimmed with the CLI carries a restore tag only when you enabled the revert marker; see [Trim and restore from the CLI](cli-trim.md#put-the-padding-back). [Compression and trimming](../explanation/compression-formats.md#trim-compress-or-both) explains the difference.
