# How to patch Game Boy Advance ROMs online

Patch a Game Boy Advance (GBA) ROM in your browser with ROM Weaver's [Apply](https://rom-weaver.com/apply-rom-patches) page. Load `.gba` ROMs with UPS, BPS, IPS, or xdelta patches.

The patch and ROM stay on your device, and the original ROM is never changed.

<!-- START doctoc -->
## Table of contents

- [What do you need?](#what-do-you-need)
- [Patch the ROM](#patch-the-rom)
- [Check the ROM and patch](#check-the-rom-and-patch)
- [Archives, trimming, and headers](#archives-trimming-and-headers)
- [Test the patched ROM](#test-the-patched-rom)
- [Troubleshooting](#troubleshooting)
- [Related](#related)

<!-- END doctoc -->

## What do you need?

- The patch file: `.ups`, `.bps`, `.ips` (or `.ips32`), or `.xdelta` (also named `.delta`, `.dat`, or `.vcdiff`).
- Your own copy of the GBA ROM the author names, as `.gba`, with the same region and revision.
- A ZIP or 7z archive holding the ROM, the patch, or both works without unpacking.

A patch file cannot run in an emulator until you apply it to the ROM. An in-game save file or an emulator save state is not a patch.

## Patch the ROM

1. Open [Apply](https://rom-weaver.com/apply-rom-patches).
2. Drop the `.gba` ROM and the patch into **Inputs**, or choose **Add files**.
3. Wait for **Reading** and **Checksumming** to finish.
4. Read the patch card's **Properties** line and fix any mismatch before applying.
5. In **Apply**, keep the `.gba` output format and enter a name if you want one. Open **Options** to choose ZIP/7z compression or testing after the run.
6. Choose **Apply & download** and save the patched ROM.

[Choose the output and apply](apply-rom-patches.md#choose-the-output-and-apply) explains the filename, archive output, and other options.

## Check the ROM and patch

A checksum is a digital fingerprint of a file's exact contents (such as a CRC32, MD5, or SHA-1 code). What Apply checks depends on the patch format:

- A BPS or UPS patch stores built-in checksums, so Apply blocks **Apply & download** on the wrong ROM. With a UPS patch, an already patched ROM also matches and switches back to the original ROM, so check **Patch result** inside **Properties** on the patch card against the author's checksum.
- An IPS patch stores no checksums, and some xdelta patches include a built-in check for the original ROM while others do not. If **Properties** says **Ready, not checked**, open **Properties** on the patch card, pick the checksum type from **Add** beside **Input**, and paste the author's value so Apply checks your ROM first. If the author gives no checksum, match the region and revision by hand.

When the author's checksum matches your ROM, the patch card shows **Matches the ROM**. On a mismatch, Apply says **This patch needs a different ROM**. Many Pokémon GBA ROM hacks require a specific revision, such as FireRed v1.0 rather than v1.1. [Fix a source ROM checksum mismatch](fix-checksum-errors.md) lists wrong region, revision, trim, header, or earlier edits. Do not bypass the check to repair a mismatch.

## Archives, trimming, and headers

A ZIP or 7z archive is unpacked for you. If it holds several ROMs or patches, pick the entry the author names. Nested archives are also opened.

Some GBA ROMs carry unused blank padding at the end. Trimming removes that space and changes the file size and checksum, which can make a patch fail.

Use an untrimmed clean ROM when you have one. If your ROM was shrunk with ROM Weaver's [Trim](https://rom-weaver.com/trim-rom) tool, **Restore padding** brings back the exact original file; otherwise [restore padding](trim-roms-browser.md#restore-padding) has limits.

To shrink a patched result, trim it with [Trim a ROM](trim-roms-browser.md#save-a-trimmed-copy). Keep the original.

Unlike SNES ROMs, GBA ROMs have no separate copier header to strip. If an emulator rejects your patched ROM for a bad internal header checksum, turn on **Repair the header checksum** in Settings (off by default).

[Edit ROM headers](edit-rom-headers-browser.md) and [Fix checksum errors](fix-checksum-errors.md#cartridge-header-differences) cover related header problems.

## Test the patched ROM

After Apply finishes, select **Play it** to open the result in the browser Emulator directly. You can also set **Open the Emulator after patching** under **Options** to **With a button** or **Automatically**. GBA is supported by the browser emulator. [Test an Apply result](test-patched-roms-browser.md#test-an-apply-result) explains what the test proves and what it does not.

To run an automatic boot check, turn on **Verify boot after Apply** (off by default in **Options** or Settings). It reports **Boots**, **Blank or crashed**, or **Timed out**.

A booting game does not prove every byte is right. Compare the author's checksum when published.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| **This patch needs a different ROM.** | Use the exact region and revision the patch names. Check whether your dump is trimmed, and restore or use an untrimmed clean ROM. See [Fix a source ROM checksum mismatch](fix-checksum-errors.md). |
| **Ready, not checked** on an IPS or xdelta patch | The patch carries no usable source check. Open **Properties** on the patch card, pick the checksum type from **Add** beside **Input**, and paste the author's value. |
| **Patch file is damaged.** | Download the patch again. Then use **Patch actions** → **Replace patch**. |
| **Apply & download** is disabled | Wait for checksumming to finish and resolve the warning beside the button. Fix the source ROM or replace the patch first. |
| A ZIP or 7z holds several files | Choose the ROM or patch entry the author names in the selection prompt. |
| A trimmed ROM fails the checksum check | Restore the padding with Trim, or use an untrimmed clean ROM. Do not trim before applying a patch made for a full ROM. |
| The patched ROM does not load | Check that the output is a `.gba` file and try **Play it** to open the browser Emulator. If **Verify boot after Apply** (off by default in **Options** or Settings) reports **Blank or crashed**, try another emulator or check the patch source. |

## Related

- [Apply patches (browser)](apply-rom-patches.md): every supported patch format and output option.
- [Apply a BPS patch](apply-bps-patch-browser.md), [apply a UPS patch](apply-ups-patch-browser.md), [apply an IPS patch](apply-ips-patch-browser.md), and [apply an xdelta patch](apply-xdelta-patch-browser.md): format-specific checks.
- [Fix a source ROM checksum mismatch](fix-checksum-errors.md): region, revision, header, and trim causes.
- [Trim a ROM](trim-roms-browser.md) and [edit ROM headers](edit-rom-headers-browser.md): change the dump before or after patching.
- [Edit Game Boy Advance saves](edit-gba-saves-browser.md): change a GBA save file.
- [Apply patches with the CLI](cli-apply.md): the same work from a terminal.
