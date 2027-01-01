# How to patch a GameCube or Wii ISO/RVZ online

Patch a GameCube or Wii disc online with ROM Weaver's [Apply](https://rom-weaver.com/apply-rom-patches) page. Apply unpacks RVZ and WBFS files for you and can save the patched disc as RVZ again.

Files stay on your device, and your original disc is never changed.

<!-- START doctoc -->
## Table of contents

- [What do you need?](#what-do-you-need)
- [Patch the disc](#patch-the-disc)
- [Check the disc and patch](#check-the-disc-and-patch)
- [Test the patched game](#test-the-patched-game)
- [Troubleshooting](#troubleshooting)
- [Related](#related)

<!-- END doctoc -->

## What do you need?

- The patch file, such as `.xdelta` (also named `.delta`, `.dat`, or `.vcdiff`) or `.bps`. [Patch formats](../reference/formats.md#patch-formats) lists every format Apply reads.
- Your own dump of the disc the author names, with the same region and revision.
- The disc as `.iso`, `.gcm`, `.rvz`, or a single `.wbfs` file. A ZIP or 7z that holds it works as it is.

If your Wii game is split into `.wbfs`, `.wbf1`, `.wbf2`, ... parts, join them into an `.iso` first with [Convert WBFS to ISO](convert-wbfs-to-iso-browser.md). A Riivolution pack (a folder of replacement game files) is not a patch file, so Apply cannot use it.

## Patch the disc

1. Open [Apply](https://rom-weaver.com/apply-rom-patches).
2. Drop the disc and the patch into **Inputs**, or choose **Add files**.
3. Wait for **Reading** and **Checksumming** to finish. Apply reads the disc image inside an RVZ or single WBFS file.
4. Read the patch card's **Properties** line:
   - **Matches the ROM**: the patch verified your disc.
   - **Ready, not checked**: the patch has no source check, so add the author's checksum under **Properties** (see below).
   - **This patch needs a different ROM**: fix the mismatch before applying.
5. In **Apply**, the format selector starts on **.rvz** (Dolphin's compressed disc format). Pick **.iso** (or **.gcm** if you loaded a `.gcm` file) to keep an uncompressed disc image instead.
6. Choose **Apply & download** and save the result.

Use **.rvz** if you play in Dolphin or the browser Emulator. Real GameCube/Wii hardware and USB loaders such as Nintendont or USB Loader GX need **.iso** or **.gcm** instead.

<a id="check-the-disc-first"></a>

## Check the disc and patch

A checksum is a digital fingerprint of a file's exact contents (such as a CRC32, MD5, or SHA-1 code). Containers such as `.rvz`, `.wbfs`, `.zip`, and `.7z` compress or strip unused blocks, so their checksums never match the `.iso` inside them.

If **Properties** shows **Ready, not checked**, open **Properties** on the patch card, pick the checksum type from **Add** beside **Input**, and paste the author's value. Apply compares it against the unpacked `.iso` or `.gcm` automatically.

A matching disc shows **Matches the ROM**. A mismatch shows **This patch needs a different ROM** and blocks **Apply & download**. [Fix a source ROM checksum mismatch](fix-checksum-errors.md) lists common causes.

## Test the patched game

After Apply finishes, select **Play it** to test the result in the browser Emulator, or open the `.rvz`, `.iso`, or `.gcm` in Dolphin.

GameCube and Wii (Beta) run in the browser Emulator. Wii uses upright Wii Remote controls and cannot load or import saves. [Check platform support](test-roms-in-browser.md#check-platform-support) lists what works in the browser.

A Wii disc can be several gigabytes. Your browser needs enough free memory and storage; [browser limits](../explanation/local-first.md#what-this-costs-you) gives the details.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| **This patch needs a different ROM.** | Use the exact region and revision the author names. Scrubbed or NKit ISOs remove data that patches expect, so use a clean full dump instead. See [Fix a source ROM checksum mismatch](fix-checksum-errors.md). |
| **Ready, not checked** on an xdelta or IPS patch | The patch carries no usable source check. Open **Properties** on the patch card, pick the checksum type from **Add** beside **Input**, and paste the author's value. |
| Your Wii game has `.wbfs` and `.wbf1` split parts | Apply reads only a single `.wbfs` file. Join split parts to `.iso` first with [Convert WBFS to ISO](convert-wbfs-to-iso-browser.md). |
| Your loader or console cannot read `.rvz` | Pick **.iso** (or **.gcm**) in **Apply**, or unpack `.rvz` later with [Convert RVZ to ISO](convert-rvz-to-iso-browser.md). |
| **Apply & download** is disabled | Wait for checksumming to finish and resolve the warning beside the button. |
| The browser runs out of memory or storage | A multi-gigabyte Wii disc can hit browser limits. Close heavy tabs and free disk space, or use [Apply patches with the CLI](cli-apply.md). |

## Related

- [Play GameCube and Wii games online](play-gamecube-wii-games-browser.md): run a patched GameCube or Wii disc in the browser Emulator.
- [Apply an xdelta patch](apply-xdelta-patch-browser.md): what an xdelta patch checks.
- [Convert ISO to RVZ](convert-to-rvz-browser.md): compress a disc without patching it.
- [Convert RVZ to ISO](convert-rvz-to-iso-browser.md): unpack an RVZ for another tool.
- [Convert WBFS, GCZ, WIA, or CISO to ISO](convert-wbfs-to-iso-browser.md): convert a split WBFS set or other disc container.
- [Apply patches with the CLI](cli-apply.md): the same work from a terminal, without browser limits.
