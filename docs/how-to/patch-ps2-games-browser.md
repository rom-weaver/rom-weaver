# How to patch a PS2 ISO online

Patch a PlayStation 2 (PS2) disc online with ROM Weaver's [Apply](https://rom-weaver.com/apply-rom-patches) page. Apply unpacks a CHD for you and can save the patched disc as CHD again.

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

- The patch file, such as `.xdelta` (also named `.delta`, `.dat`, or `.vcdiff`) or `.ppf`. [Patch formats](../reference/formats.md#patch-formats) lists every format Apply reads.
- Your own dump of the disc the author names, with the same region and revision.
- The disc as an `.iso`, a `.cue` sheet (a text file listing the disc's tracks) with every `.bin` track, or a `.chd`. A ZIP or 7z that holds it works as it is.

## Patch the disc

1. Open [Apply](https://rom-weaver.com/apply-rom-patches).
2. Drop the disc files and the patch into **Inputs**, or choose **Add files**.
3. Wait for **Reading** and **Checksumming** to finish. If asked, choose the disc entry the author names.
4. Read the patch card's **Properties** line:
   - **Matches the ROM**: the patch verified your disc.
   - **Ready, not checked**: the patch has no source check, so add the author's checksum under **Properties** (see below).
   - **This patch needs a different ROM**: fix the mismatch before applying.
5. In **Apply**, the format selector starts on **.chd**. Pick **.iso** (or **.bin/.cue** for a BIN/CUE CD) to keep an uncompressed disc image instead.
6. Choose **Apply & download** and save the result.

Check that your emulator reads CHD before you keep only the CHD.

<a id="check-the-disc-first"></a>

## Check the disc and patch

A checksum is a digital fingerprint of a file's exact contents (such as a CRC32, MD5, or SHA-1 code). Compressed files like `.chd`, `.zip`, and `.7z` change those bytes, so their checksums never match the `.iso` or track inside them.

- Some xdelta patches include a built-in checksum check for the original disc, and some do not.
- A PPF patch stores no source checksum at all.

If **Properties** shows **Ready, not checked**, open **Properties** on the patch card, pick the checksum type from **Add** beside **Input**, and paste the author's value. Apply compares it automatically against the unpacked `.iso` or track inside a CHD, ZIP, or 7z.

A matching disc shows **Matches the ROM**. A mismatch shows **This patch needs a different ROM** and blocks **Apply & download**. [Fix a source ROM checksum mismatch](fix-checksum-errors.md) lists common causes.

## Test the patched game

After Apply finishes, select **Play it** to test the result in the browser Emulator, or open the `.chd` or `.iso` in a desktop emulator such as PCSX2.

PlayStation 2 in the browser Emulator is in Beta: all games share one memory card, and save state slots, rewind, fast forward, and slow motion are not available. [Check platform support](test-roms-in-browser.md#check-platform-support) lists what works in the browser.

A PS2 DVD can be several gigabytes. Your browser needs enough free memory and storage; [browser limits](../explanation/local-first.md#what-this-costs-you) gives the details.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| **This patch needs a different ROM.** | Use the exact region and revision the author names. For a CD game, verify every `.bin` track matches the `.cue` sheet. See [Fix a source ROM checksum mismatch](fix-checksum-errors.md). |
| **Ready, not checked** on an xdelta or PPF patch | The patch carries no usable source check. Open **Properties** on the patch card, pick the checksum type from **Add** beside **Input**, and paste the author's value. |
| **Patch file is damaged.** | Download the patch again, then use **Patch actions** → **Replace patch**. |
| **Apply & download** is disabled | Wait for checksumming to finish and resolve the warning beside the button. |
| The browser runs out of memory or storage | A multi-gigabyte PS2 DVD can hit browser limits. Close heavy tabs and free disk space, or use [Apply patches with the CLI](cli-apply.md). |
| The patched disc does not load in your emulator | Confirm your emulator supports `.chd`, or choose **.iso** (or **.bin/.cue** for a CD) in **Apply**. |

## Related

- [Play PS2 games online](play-ps2-games-browser.md): run a patched PS2 ISO, BIN/CUE, or CHD in the browser Emulator.
- [Apply an xdelta patch](apply-xdelta-patch-browser.md): what an xdelta patch checks.
- [Undo a PPF patch](undo-ppf-browser.md): restore a disc a PPF patch changed.
- [Patch a compressed CHD disc](../tutorials/patch-compressed-disc.md): practice on a supplied disc.
- [Apply patches with the CLI](cli-apply.md): the same work from a terminal, without browser limits.
