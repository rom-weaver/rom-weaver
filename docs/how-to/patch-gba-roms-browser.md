# How to patch Game Boy Advance ROMs online

Patch a Game Boy Advance (GBA) ROM in your browser with rom-weaver's [Apply](https://rom-weaver.com/apply-rom-patches) page. Load `.gba` ROMs with UPS, BPS, IPS, or xdelta patches.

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

- The patch file: `.ups`, `.bps`, `.ips`, or `.xdelta` (with its common `.delta`, `.dat`, and `.vcdiff` aliases). Use `.ips32` when an IPS patch writes at or beyond 16 MiB.
- Your own copy of the GBA ROM the author names, as `.gba`, with the same region and revision.
- A ZIP or 7z archive holding the ROM, the patch, or both works without unpacking.

A patch file cannot run in an emulator until you apply it to the ROM. A save file or a save state is not a patch.

## Patch the ROM

1. Open [Apply](https://rom-weaver.com/apply-rom-patches).
2. Drop the `.gba` ROM and the patch into **Inputs**, or choose **Add files**.
3. Wait for **Reading** and **Checksumming** to finish.
4. Read the patch card's **Checks** line and resolve any mismatch before applying.
5. In **Apply**, keep the `.gba` output format and enter a name if you want one. Open **Options** to choose compression or testing after the run.
6. Choose **Apply & download** and save the patched ROM.

Your original ROM stays unchanged. [Choose the output and apply](apply-rom-patches.md#choose-the-output-and-apply) explains the filename, archive output, and other options.

## Check the ROM and patch

The checks depend on the patch format:

- A BPS patch stores CRC32 checksums of the source ROM, the patched ROM, and the patch itself; Apply blocks **Apply & download** on the wrong ROM. A UPS patch stores the same checksums, but an already patched ROM also matches: applying it then returns the original ROM, so compare **Patch result** with the author's checksum.
- An IPS patch stores no checksums at all. The patch card shows **Ready, not checked** for any ROM. Open **Checks**, then **Input** → **Add**, and paste the author's CRC32, MD5, or SHA-1 so Apply can compare it. If the author gives no checksum, check the region and revision yourself.
- An xdelta patch may be armored with a BLAKE3 source digest or carry window checksums. A patch with neither applies to a wrong source without a warning, so add the author's checksum as an input check when one is published.

When the author's checksum matches your ROM, the card shows a match. On a mismatch, Apply says **This patch needs a different ROM**; [Fix a source ROM checksum mismatch](fix-checksum-errors.md) explains the usual causes: wrong region or revision, a trimmed dump, a header difference, or a ROM that is already patched. Do not bypass the check to repair a mismatch.

## Archives, trimming, and headers

A ZIP or 7z archive is unpacked for you. If it holds several ROMs or patches, pick the entry the author names. Nested archives are also opened, and an archive's extension never replaces the patch format.

Some GBA dumps carry unused padding at the end. Trimming removes that padding and changes the file size and checksum, so a patch made for a full dump fails against a trimmed ROM and a patch made for a trimmed dump may fail against a full one. Keep a full clean dump for patching. If you only have a trimmed ROM, use [Trim](https://rom-weaver.com/trim-rom) to select **Restore padding** and **Restore & download**; restoring is byte-exact only when the trimmed file carries its 12-byte revert marker, which browser Trim always writes for GBA ROMs. [Restore padding](trim-roms-browser.md#restore-padding) covers the limits. To shrink a patched result, trim the result with [Trim a ROM](trim-roms-browser.md#save-a-trimmed-copy) and keep the original.

GBA ROMs keep their header inside the ROM, not in a separate 512-byte copier prefix. Apply recognizes the GBA header. If the header checksum inside the ROM is wrong after patching, turn on **Repair the header checksum** in Settings (off by default); it corrects the checksum stored inside the patched game for systems that have one. [Edit ROM headers](edit-rom-headers-browser.md) and [Fix checksum errors](fix-checksum-errors.md#cartridge-header-differences) cover related header problems.

## Test the patched ROM

After Apply finishes, select **Play it** to open the result in the browser Emulator. You can also set **Open the Emulator after patching** under **Options** to **With a button** or **Automatically**. GBA is supported by the browser emulator. [Test an Apply result](test-roms-in-browser.md#test-an-apply-result) explains what the test proves and what it does not.

For a boot-only check, turn on **Verify boot after Apply** under **Options** or in Settings. The result reads **Boots**, **Blank or crashed**, or **Timed out**. A booting game does not prove the patched bytes are correct; compare a checksum when the author publishes one.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| **This patch needs a different ROM.** | Use the exact region and revision the patch names. Check whether your dump is trimmed or carries a header, and restore or use a full dump. See [Fix a source ROM checksum mismatch](fix-checksum-errors.md). |
| **Ready, not checked** on an IPS or xdelta patch | The patch carries no usable source check. Compare the author's published checksum with your ROM under **Checks**. |
| **Patch file is damaged.** | Download the patch again. Then use **Patch actions** → **Replace patch**. |
| **Apply & download** is disabled | Wait for checksumming to finish and resolve the warning beside the button. Fix the source ROM or replace the patch first. |
| A ZIP or 7z holds several files | Choose the ROM or patch entry the author names in the selection prompt. |
| A trimmed ROM fails the checksum check | Restore the padding with Trim, or use a full clean dump. Do not trim before patching a patch made for a full ROM. |
| The patched ROM does not load | Check that the output is a `.gba` file and try **Play it**. If the boot check reports **Blank or crashed**, use another emulator or check the patch source. |

## Related

- [Apply patches (browser)](apply-rom-patches.md): every supported patch format and output option.
- [Apply a BPS patch](apply-bps-patch-browser.md), [apply a UPS patch](apply-ups-patch-browser.md), [apply an IPS patch](apply-ips-patch-browser.md), and [apply an xdelta patch](apply-xdelta-patch-browser.md): format-specific checks.
- [Fix a source ROM checksum mismatch](fix-checksum-errors.md): region, revision, header, and trim causes.
- [Trim a ROM](trim-roms-browser.md) and [edit ROM headers](edit-rom-headers-browser.md): change the dump before or after patching.
- [Edit Game Boy Advance saves](edit-gba-saves-browser.md): change a GBA save file.
- [Apply patches with the CLI](cli-apply.md): the same work from a terminal.
