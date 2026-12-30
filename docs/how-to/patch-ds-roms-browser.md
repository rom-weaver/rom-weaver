# How to patch Nintendo DS ROMs online

Patch a Nintendo DS `.nds` ROM in your browser with rom-weaver's [Apply](https://rom-weaver.com/apply-rom-patches) page. Load `.nds` ROMs with xdelta, BPS, or IPS patches.

The ROM and patch stay on your device, and your original ROM stays unchanged.

<!-- START doctoc -->
## Table of contents

- [What do you need?](#what-do-you-need)
- [Patch the ROM](#patch-the-rom)
- [Check trimmed and full dumps](#check-trimmed-and-full-dumps)
- [Check the ROM and patch](#check-the-rom-and-patch)
- [Test the patched ROM](#test-the-patched-rom)
- [Troubleshooting](#troubleshooting)
- [Related](#related)

<!-- END doctoc -->

## What do you need?

- The patch file: `.xdelta` (with `.delta`, `.dat`, or `.vcdiff` aliases), `.bps`, or `.ips`.
- Your own copy of the `.nds` ROM the author names, with the same region and revision. A full, untrimmed dump is the safest starting file.
- The author's notes: region, revision, checksum when published, and whether the dump is trimmed.
- A ZIP or 7z archive holding the ROM, the patch, or both works without extracting.

A save file or save state is not a patch. Apply needs the game ROM itself.

## Patch the ROM

1. Open [Apply](https://rom-weaver.com/apply-rom-patches).
2. Drop the `.nds` ROM and the patch into **Inputs**, or choose **Add files**.
3. Wait for **Reading** and **Checksumming** to finish. If asked, choose the ROM or patch entry the author names.
4. Read the patch card's **Checks** line and resolve any mismatch before applying.
5. In **Apply**, keep the `.nds` output format and name. Open **Options** for compression or testing after the run.
6. Choose **Apply & download** and save the patched ROM.

[Choose the output and apply](apply-rom-patches.md#choose-the-output-and-apply) explains the filename, archive output, and other options.

## Check trimmed and full dumps

A Nintendo DS ROM often carries unused padding. Trimming removes that padding, so a trimmed `.nds` is smaller and has different checksums from the full dump the patch author likely used. Do not trim a ROM before applying a patch made for the full dump.

If a patch fails its source check on a trimmed ROM, restore the padding with [Trim](https://rom-weaver.com/trim-rom):

1. Open [Trim](https://rom-weaver.com/trim-rom) and add the trimmed `.nds`.
2. Trim selects **Restore padding** for a trimmed ROM. Use the mode toggle in the output step if you need to choose between trimming and restoring.
3. Select **Restore & download** and read the warning dialog. Select **Got it** to continue.
4. Save the restored ROM and add it to Apply again.

Restoring is byte-exact only for a ROM trimmed with a 12-byte revert marker. Browser Trim always writes that marker for Nintendo DS ROMs. Without a marker, restoring fills `0xFF` and grows the file to the next power of two. The size may not match the original.

[Restore padding](trim-roms-browser.md#restore-padding) lists the exact limits. You can patch a full dump first and then trim the result with [Trim a ROM](trim-roms-browser.md#save-a-trimmed-copy).

## Check the ROM and patch

- A BPS patch stores CRC32 checksums of the source ROM, the patched ROM, and the patch itself. Apply compares them and blocks **Apply & download** on a mismatch.
- An xdelta patch may store a BLAKE3 source digest (the armor option) or window checksums. A patch with neither applies to a wrong source without a warning, so add the author's checksum as an input check when one is published.
- An IPS patch stores no checksums. The patch card shows **Ready, not checked** for any ROM. Open **Checks**, then **Input** → **Add**, and paste the author's CRC32, MD5, or SHA-1 to make Apply compare it.

When Apply says **This patch needs a different ROM**, check the region and revision. Also check the trim state and earlier patches. [Fix a source ROM checksum mismatch](fix-checksum-errors.md) covers each cause, including the wrong file inside an archive.

Apply recognizes the Nintendo DS header. **Repair the header checksum** in Settings (off by default) corrects the stored game checksum. Do not bypass a mismatch to repair it.

## Test the patched ROM

After Apply finishes, select **Play it** to test the result in the browser Emulator. Set **Open the Emulator after patching** under **Options** to **With a button** or **Automatically** to choose when the button appears. Nintendo DS is supported by the browser emulator.

When the original game has an Emulator save and the patched ROM has none, it offers **Copy save**. The offer matches ROMs by game code without the region letter. [Start a hack with the original game's save](emulator-saves-browser.md#start-a-hack-with-the-original-games-save) explains the offer and its undo.

Under **Options** or in Settings, **Verify boot after Apply** checks for a picture. It reports **Boots**, **Blank or crashed**, or **Timed out**. [Test an Apply result](test-patched-roms-browser.md#test-an-apply-result) explains what it proves.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| **This patch needs a different ROM.** | Use the exact region and revision. Restore padding on a trimmed dump if the author used a full dump, or use a clean full copy. See [Fix a source ROM checksum mismatch](fix-checksum-errors.md). |
| **Ready, not checked** on an IPS or xdelta patch | The patch carries no usable source check. Compare the author's checksum with your ROM under **Checks** → **Input** → **Add**. |
| **Patch file is damaged.** | Download the patch again, then use **Patch actions** → **Replace patch**. |
| A restored ROM is a different size than expected | Restoring without a 12-byte revert marker fills `0xFF` and rounds to the next power of two. Use the original untrimmed dump when you have it. |
| **Apply & download** is disabled | Wait for checksumming to finish and resolve the warning beside the button. |
| The game does not start after patching | Try **Verify boot after Apply**, check that the output is a `.nds` file, and compare the result checksum with the author's. |
| A ZIP or 7z holds several files | Choose the ROM or patch entry the author names in the selection prompt. |

## Related

- [Apply patches (browser)](apply-rom-patches.md): every supported patch format and output option.
- [Apply a BPS patch](apply-bps-patch-browser.md), [apply an IPS patch](apply-ips-patch-browser.md), and [apply an xdelta patch](apply-xdelta-patch-browser.md): format-specific checks.
- [Trim a ROM](trim-roms-browser.md): trim an NDS ROM or restore its padding.
- [Fix a source ROM checksum mismatch](fix-checksum-errors.md): region, revision, trim, and header causes.
- [Edit Nintendo DS saves](edit-ds-saves-browser.md): change a DS save file.
- [Play and test ROMs](test-roms-in-browser.md): Emulator controls and settings.
- [Save, load, and back up emulator saves](emulator-saves-browser.md): save states, imports, and exports.
- [Apply patches with the CLI](cli-apply.md): the same work from a terminal.
