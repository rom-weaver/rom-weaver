# How to patch Nintendo DS ROMs online

Patch a Nintendo DS `.nds` ROM in your browser with ROM Weaver's [Apply](https://rom-weaver.com/apply-rom-patches) page. Load `.nds` ROMs with xdelta, BPS, or IPS patches.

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

- The patch file: `.xdelta` (also named `.delta`, `.dat`, or `.vcdiff`), `.bps`, or `.ips`.
- Your own copy of the `.nds` ROM the author names, with the same region and revision. A full, untrimmed ROM (not shrunk with a trimmer tool) is the safest starting file.
- The author's notes: region, revision, checksum (digital fingerprint) if given, and whether the ROM is trimmed.
- A ZIP or 7z archive holding the ROM, the patch, or both works without extracting.

An in-game save file or emulator save state is not a patch. Apply needs the game ROM itself.

## Patch the ROM

1. Open [Apply](https://rom-weaver.com/apply-rom-patches).
2. Drop the `.nds` ROM and the patch into **Inputs**, or choose **Add files**.
3. Wait for **Reading** and **Checksumming** to finish. If asked, choose the ROM or patch entry the author names.
4. Read the patch card's **Properties** line and fix any mismatch before applying.
5. In **Apply**, keep the `.nds` output format and name. Open **Options** for ZIP/7z compression or testing after the run.
6. Choose **Apply & download** and save the patched ROM.

[Choose the output and apply](apply-rom-patches.md#choose-the-output-and-apply) explains the filename, archive output, and other options.

## Check trimmed and full dumps

A Nintendo DS ROM often carries unused blank padding. Trimming removes that padding, so a trimmed `.nds` is smaller and has a different checksum from the full dump the patch author likely used. Do not trim a ROM before applying a patch made for a full ROM.

If a patch fails its check on a trimmed ROM, restore the padding with [Trim](https://rom-weaver.com/trim-rom):

1. Open [Trim](https://rom-weaver.com/trim-rom) and add the trimmed `.nds`.
2. Trim selects **Restore padding** for a trimmed ROM. Use the mode toggle in the output step if you need to switch between trimming and restoring.
3. Select **Restore & download** and read the warning dialog. Select **Got it** to continue.
4. Save the restored ROM and add it to Apply again.

If the ROM was trimmed with ROM Weaver's Trim tool, **Restore padding** brings back the exact original file. Without that Trim data, restoring pads the file with blank data, which may not match the original size or checksum.

[Restore padding](trim-roms-browser.md#restore-padding) lists the exact limits. You can patch a full ROM first and then trim the result with [Trim a ROM](trim-roms-browser.md#save-a-trimmed-copy).

## Check the ROM and patch

A checksum is a digital fingerprint of a file's exact contents (such as a CRC32, MD5, or SHA-1 code). What Apply checks depends on the patch format:

- A BPS patch stores built-in checksums, so Apply blocks **Apply & download** on the wrong ROM.
- Some xdelta patches include a built-in checksum for the original ROM, and some do not. An IPS patch stores no checksums at all. If **Properties** says **Ready, not checked**, open **Properties** on the patch card, pick the checksum type from **Add** beside **Input**, and paste the author's value so Apply checks your ROM first.

When Apply says **This patch needs a different ROM**, check the region and revision. Also check whether the ROM is trimmed or already patched. [Fix a source ROM checksum mismatch](fix-checksum-errors.md) covers each cause, including picking the wrong file inside an archive.

Apply recognizes the Nintendo DS header. If an emulator rejects your patched ROM for a bad internal header checksum, turn on **Repair the header checksum** in Settings (off by default). Do not bypass a mismatch to repair it.

## Test the patched ROM

After Apply finishes, select **Play it** to open the result in the browser Emulator. Set **Open the Emulator after patching** under **Options** to **With a button** or **Automatically** to choose when the button appears. Nintendo DS is supported by the browser emulator.

If you already have a save from the unpatched game in the browser Emulator, it offers **Copy save** so you can keep your progress. [Start a hack with the original game's save](emulator-saves-browser.md#start-a-hack-with-the-original-games-save) explains the offer and its undo.

**Verify boot after Apply** (off by default under **Options** or in Settings) checks for a picture. It reports **Boots**, **Blank or crashed**, or **Timed out**. [Test an Apply result](test-patched-roms-browser.md#test-an-apply-result) explains what the test proves.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| **This patch needs a different ROM.** | Use the exact region and revision. Restore padding on a trimmed ROM if the author used a full ROM, or use an untrimmed clean copy. See [Fix a source ROM checksum mismatch](fix-checksum-errors.md). |
| **Ready, not checked** on an IPS or xdelta patch | The patch carries no usable source check. Open **Properties** on the patch card, pick the checksum type from **Add** beside **Input**, and paste the author's value. |
| **Patch file is damaged.** | Download the patch again, then use **Patch actions** → **Replace patch**. |
| A restored ROM is a different size than expected | A ROM trimmed by another tool has no restore data, so restoring fills blank data and may miss the original size. Use an untrimmed clean ROM when you have it. |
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
