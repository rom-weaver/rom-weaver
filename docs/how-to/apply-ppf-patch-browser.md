# How to apply a PPF patch to a PS1 or PS2 disc online

Apply PPF1, PPF2, or PPF3 patches made for PPF-O-Matic to PlayStation 1 or PS2 ISO and BIN/CUE discs in your browser. No uploads.

<!-- START doctoc -->
## Table of contents

- [What do you need?](#what-do-you-need)
- [Apply the PPF patch](#apply-the-ppf-patch)
- [Check the source disc](#check-the-source-disc)
- [PPF versions and checks](#ppf-versions-and-checks)
- [PPF-O-Matic compatibility](#ppf-o-matic-compatibility)
- [Undo a PPF3 patch](#undo-a-ppf3-patch)
- [Test the patched game](#test-the-patched-game)
- [Related](#related)

<!-- END doctoc -->

## What do you need?

- The `.ppf` patch. It holds only changes, not the game.
- Your own copy of the exact PlayStation 1 or PlayStation 2 disc the patch author names, with the same region, revision, and disc layout.
- The disc as an `.iso`, or a `.cue` sheet with every `.bin` track it names. A ZIP, 7z, or RAR holding either input works as it is; Apply also unpacks a CHD first.
- The author's notes: whether the disc is a single `.iso`, separate `.bin`/`.cue` track files, or one combined `.bin` file, plus the checksum type and value when they give one.

A `.bin` or `.iso` extension alone does not prove which disc format you have. Separate track files and a combined `.bin` file have different checksums. Keep the `.cue` file and every track file from the same disc dump together.

## Apply the PPF patch

1. Open [Apply](https://rom-weaver.com/apply-rom-patches).
2. Drop the disc and the `.ppf` file into **Inputs**, or choose **Add files**. For a BIN/CUE disc, include the `.cue` and every `.bin` track it names.
3. Wait for **Reading** and **Checksumming** to finish. If asked, choose the entry or disc the author names.
4. Read the patch card's **Properties** line. In **Simple** view it also shows **PPF**.
5. In **Apply**, choose the output format and name. The selector starts on **.chd** for a disc image; pick raw **.iso** or **.bin/.cue** when another tool needs the uncompressed files, or keep **.chd** when your emulator reads it.
6. Open **Options** to adjust **Open the Emulator after patching** or **Verify boot after Apply**. If you picked **.bin/.cue** or an archive instead of **.chd**, you can also turn on **Split BIN by track** there.
7. Choose **Apply & download** and save the result.

Your original disc stays unchanged. A PPF patch can overwrite or expand a disc image, not shrink it.

## Check the source disc

A PPF patch does not store a whole-file checksum of the source. PPF2 and PPF3 patches can carry a sample block check (checking only one small chunk of the disc), and PPF2 also records the expected source size, so neither proves every byte matches. Compare the author's CRC32, MD5, or SHA-1 with the ISO, track, or combined `.bin` in the format they name.

Open **Properties** on the patch card. Next to **Input: Original ROM (detected)** (or **Input: Automatic detection**), choose **Add**, pick the checksum type, and paste the author's value. A matching disc shows **Matches the ROM**. A mismatch shows **This patch needs a different ROM** and blocks **Apply & download**. If the patch reports a block check or size mismatch, pick the exact release and disc format it expects; **Patch it anyway** skips the check but does not repair the disc.

Never compare a published checksum with a CHD, ZIP, or 7z archive. For a BIN/CUE disc, check the checksum of the single BIN the author names or each track in their layout. [Fix a source ROM checksum mismatch](fix-checksum-errors.md) lists the usual causes.

## PPF versions and checks

| Version | Source check | Disc size and undo |
| --- | --- | --- |
| PPF1 | None | Files up to 2 GiB (PS1) |
| PPF2 | Expected source size and a small sample check | Files up to 2 GiB (PS1) |
| PPF3 | Optional small sample check | Large discs over 2 GiB (PS2 DVD); optional undo data |

All three versions apply to a disc image or track. A sample block is only part of the file, so still compare the author's checksum yourself.

## PPF-O-Matic compatibility

PPF patches made for PPF-O-Matic and ApplyPPF work in Apply, including PPF1, PPF2, and PPF3 files for PlayStation 1 and PlayStation 2 discs. You do not need to install PPF-O-Matic or another patcher, and the files stay on your device.

Patch the exact disc layout the PPF was made for. A BIN/CUE disc with separate tracks, a merged BIN, and an ISO are different inputs, and a patch made for one can fail on another.

## Undo a PPF3 patch

A PPF3 patch can store the original bytes it replaces. If it includes that undo data, [Undo a PPF patch](undo-ppf-browser.md) restores the disc with [PPF Undo](https://rom-weaver.com/ppf-undo) using the patched disc and the exact `.ppf` patch. A PPF1 or PPF2 patch, or a PPF3 patch without undo data, cannot be reversed by the tool; keep a clean backup of the disc.

## Test the patched game

After Apply finishes, choose **Play it** to test the result in the browser Emulator, or open the saved file in your PlayStation emulator. [Test an Apply result](test-patched-roms-browser.md#test-an-apply-result) explains what that test does and does not prove. Confirm the tracks or ISO match the author's expected output checksum when they publish one.

## Related

- [Apply multiple patches in order](apply-rom-patches.md#apply-multiple-patches-in-order): releases that ship several patches.
- [Patch a PlayStation 1 game](patch-ps1-games-browser.md) and [patch a PS2 game](patch-ps2-games-browser.md): console steps for BIN/CUE, ISO, CHD, and output choices.
- [Undo a PPF patch](undo-ppf-browser.md): restore original bytes from a PPF3 patch with undo data.
- [PPF and other formats compared](../explanation/patch-formats.md#ppf): what PPF records and how it differs from BPS, IPS, UPS, and xdelta.
- [Apply patches with the CLI](cli-apply.md): the same work from a terminal.
- Other formats: [BPS](apply-bps-patch-browser.md), [IPS](apply-ips-patch-browser.md), [UPS](apply-ups-patch-browser.md), and [xdelta](apply-xdelta-patch-browser.md). For the rest, see [how to patch a ROM](apply-rom-patches.md).
