# How to patch Nintendo Entertainment System (NES) ROMs online

Patch a Nintendo Entertainment System (NES) `.nes` ROM in your browser with [Apply](https://rom-weaver.com/apply-rom-patches). Load IPS, BPS, UPS, or xdelta patches with no uploads.

Your original ROM stays unchanged on your device.

<!-- START doctoc -->
## Table of contents

- [What do you need?](#what-do-you-need)
- [Patch the ROM](#patch-the-rom)
- [Check the ROM and patch](#check-the-rom-and-patch)
- [iNES headers and FDS files](#ines-headers-and-fds-files)
- [Try it with practice files](#try-it-with-practice-files)
- [Test the patched ROM](#test-the-patched-rom)
- [Troubleshooting](#troubleshooting)
- [Related](#related)

<!-- END doctoc -->

## What do you need?

- The patch file: `.ips` (or `.ips32`), `.bps`, `.ups`, or `.xdelta` (also named `.delta`, `.dat`, or `.vcdiff`).
- Your own copy of the exact NES ROM the author names, as `.nes` (or `.fds` for Famicom Disk System).
- The author's notes: region, revision, checksum (a file fingerprint) if given, and whether the patch expects a 16-byte iNES header.
- A ZIP, 7z, or RAR archive holding the ROM, patch, or both works without unpacking.

A patch file holds only changes. An emulator cannot run it until you apply it to the ROM.

## Patch the ROM

1. Open [Apply](https://rom-weaver.com/apply-rom-patches).
2. Drop the `.nes` ROM and the patch into **Inputs**, or choose **Add files**.
3. Wait for **Reading** and **Checksumming** to finish. If asked, pick the entry the author names.
4. Read the patch card's **Properties** line and fix any mismatch before applying.
5. In **Apply**, keep the `.nes` output format and enter a name if you want one. Open **Options** for ZIP or 7z output, **Output Header**, or testing after the run.
6. Choose **Apply & download** and save the patched ROM.

[Choose the output and apply](apply-rom-patches.md#choose-the-output-and-apply) covers output names, archives, and extra options.

## Check the ROM and patch

A checksum (CRC32, MD5, or SHA-1) is a digital fingerprint of a file's exact bytes.

- A BPS or UPS patch stores built-in CRC32 checksums. Apply checks them and blocks **Apply & download** on a mismatch.
- An IPS patch stores no checksum, so **Properties** shows **Ready, not checked**. Open **Properties** on the patch card, pick the checksum type from **Add** beside **Input**, and paste the author's value.
- If the author lists no checksum, match the region and revision by hand and test the result.

When Apply reports **This patch needs a different ROM**, check the region, revision, and iNES header first. [Fix a source ROM checksum mismatch](fix-checksum-errors.md) walks through each cause. Do not bypass the check to repair a mismatch.

## iNES headers and FDS files

Most `.nes` files begin with a 16-byte iNES or NES 2.0 header. Emulators need that header to know the cartridge mapper and memory sizes.

Keep **Automatic** in **ROM header** on the patch card unless the author says otherwise. Apply checks the ROM with and without the 16-byte header when matching a patch.

Keep the default **Output Header** setting so the downloaded `.nes` keeps its iNES header for emulators. Do not strip the iNES header unless another tool specifically asks for a headerless copy.

Some older iNES dumps have leftover text in bytes 7 to 15 (such as `DiskDude!`). Turn on **Repair the header checksum** in Settings (off by default) to clear those leftover bytes while leaving NES 2.0 headers unchanged. [Edit ROM headers](edit-rom-headers-browser.md) explains header inspection outside Apply.

Famicom Disk System (`.fds`) patches work the same way, with or without the 16-byte fwNES header.

## Try it with practice files

1. Save [hello-world.nes](https://rom-weaver.com/hello-world.nes), a small homebrew ROM, and [hello-to-rom.bps](../samples/practice-patches/hello-to-rom.bps), a 34-byte patch.
2. Add both to [Apply](https://rom-weaver.com/apply-rom-patches).
3. Check **Properties** on the patch card. It shows a check mark because the ROM matches CRC32 `3e30b9b3`.
4. Choose **Apply & download**.

The game text changes from `HELLO WORLD` to `ROM WORLD`. The patched ROM stays 24,592 bytes, with SHA-1 `888a122bc19f2146fb459420f99166b3649a7029` in [Checksum file](https://rom-weaver.com/file-checksum).

## Test the patched ROM

After Apply finishes, choose **Play it** to run the patched `.nes` or `.fds` ROM in the browser Emulator. You can also set **Open the Emulator after patching** under **Options** to **With a button** or **Automatically**.

Famicom Disk System games use the bundled FreeDiskSysROM BIOS automatically. Turn on **Verify boot after Apply** (off by default in **Options** or Settings) to check for a picture; it reports **Boots**, **Blank or crashed**, or **Timed out**. [Test an Apply result](test-patched-roms-browser.md#test-an-apply-result) explains what that test proves.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| **This patch needs a different ROM.** | Confirm the region, revision, and iNES header state the author names. See [Fix a source ROM checksum mismatch](fix-checksum-errors.md). |
| **Ready, not checked** on an IPS patch | IPS patches carry no checksum. Open **Properties** on the patch card, pick the checksum type from **Add** beside **Input**, and paste the author's value. |
| **Patch file is damaged.** | Download the patch again, then use **Patch actions** → **Replace patch**. |
| The patched `.nes` fails to start in an emulator | Check that the output kept its 16-byte iNES header and compare the result checksum with the author's notes. Try **Repair the header checksum** in Settings for old dumps with dirty iNES bytes. |
| **Apply & download** is disabled | Wait for checksumming to finish and resolve the warning beside the button. |

## Related

- [Apply patches (browser)](apply-rom-patches.md): every supported patch format and output option.
- [Apply an IPS patch](apply-ips-patch-browser.md), [apply a BPS patch](apply-bps-patch-browser.md), [apply a UPS patch](apply-ups-patch-browser.md), and [apply an xdelta patch](apply-xdelta-patch-browser.md): format-specific checks.
- [Fix a source ROM checksum mismatch](fix-checksum-errors.md) and [edit ROM headers](edit-rom-headers-browser.md): headers, revisions, and checksums.
- [Play and test ROMs](test-roms-in-browser.md): browser Emulator controls and saves.
- [Apply patches with the CLI](cli-apply.md): the same work from a terminal.
