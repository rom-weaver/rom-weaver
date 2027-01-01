# How to patch PlayStation 1 games online

Patch a PlayStation 1 disc image in your browser with rom-weaver's [Apply](https://rom-weaver.com/apply-rom-patches) page. Load BIN/CUE, CHD, or PBP discs with PPF, xdelta, or BPS patches.

The files stay on your device, and your original disc image is never changed.

<!-- START doctoc -->
## Table of contents

- [What do you need?](#what-do-you-need)
- [Patch the disc](#patch-the-disc)
- [Multi-track discs and CHD output](#multi-track-discs-and-chd-output)
- [Check the disc and patch](#check-the-disc-and-patch)
- [Undo a PPF3 patch](#undo-a-ppf3-patch)
- [Test the patched game](#test-the-patched-game)
- [Troubleshooting](#troubleshooting)
- [Related](#related)

<!-- END doctoc -->

## What do you need?

- The patch file: `.ppf`, `.xdelta` (also named `.delta`, `.dat`, or `.vcdiff`), or `.bps`.
- Your own dump of the game the author names, with the same region, revision, and disc layout.
- The disc as a `.cue` sheet (a text file listing the disc's tracks) with every `.bin` track it names, a `.chd`, or a PlayStation 1 `.pbp`. A ZIP or 7z holding the disc works without extracting.
- The author's notes: region, revision, track layout, and a checksum (digital fingerprint) if given.

An M3U playlist only lists discs for an emulator; Apply needs the disc image itself. A PSP `.pbp` is not a PlayStation 1 disc image.

## Patch the disc

1. Open [Apply](https://rom-weaver.com/apply-rom-patches).
2. Drop the disc files and the patch into **Inputs**, or choose **Add files**. For a BIN/CUE disc, include the `.cue` and every `.bin` track it names.
3. Wait for **Reading** and **Checksumming** to finish. If asked, choose the entry or disc the author names. Apply opens a PlayStation 1 `.pbp` like an archive of disc images.
4. Read the patch card's **Properties** line and fix any mismatch before applying.
5. In **Apply**, choose the output format and name. The selector starts on **.chd** for a disc image; keep it or choose uncompressed **.bin/.cue** or another offered format.
6. Open **Options** for compression, **Split BIN by track**, or testing after the run.
7. Choose **Apply & download** and save the result.

Check that your emulator reads CHD before you keep only the CHD.

## Multi-track discs and CHD output

A PlayStation 1 disc often has several tracks: the game data track plus audio tracks. A `.cue` sheet names each track file, and every track is part of the disc.

- Add the `.cue` sheet with all of its `.bin` track files. A missing track, duplicate track name, extra unrelated file, or second `.cue` sheet can prevent CHD output.
- In **Options**, **Split BIN by track** is off by default, so an uncompressed disc saves as one `.bin` file and a matching `.cue` sheet. Turn it on to save one `.bin` per track (single-track discs have no switch).
- **CHD** output packs the whole disc into one file. A CHD holds one disc, so a multi-disc game needs one CHD per disc.
- **.pbp** (PSP/PS1 EBOOT format) is offered for standard PlayStation 1 `.cue`/`.bin` CDs (one data track with optional audio tracks) and can pack up to five discs into one file.

When saving uncompressed files, Apply packages a `.bin/.cue` disc as an uncompressed ZIP. [Choose the output and apply](apply-rom-patches.md#choose-the-output-and-apply) explains each format. To merge or split tracks without patching, use [Merge or split BIN/CUE discs](merge-bin-cue-browser.md); to compress a disc without patching, use [Convert BIN/CUE to CHD](convert-to-chd-browser.md#convert-a-bincue-disc-to-chd).

## Check the disc and patch

A checksum is a digital fingerprint of a file's exact contents. Compressed formats such as `.chd`, `.zip`, and `.7z` change those bytes, so their checksums never match the disc files inside them.

For a BIN/CUE disc, a single merged `.bin` also has a different checksum from separate track `.bin` files. Compare against the layout the patch author used.

- A BPS patch stores built-in checksums and blocks **Apply & download** on the wrong disc.
- A PPF patch stores no source checksum, and some xdelta patches do not check the whole original disc either. If **Properties** says **Ready, not checked**, open **Properties** on the patch card, pick the checksum type from **Add** beside **Input**, and paste the author's value so Apply checks the unpacked disc for you.

A matching disc shows **Matches the ROM**. A mismatch shows **This patch needs a different ROM** and blocks **Apply & download**. [Fix a source ROM checksum mismatch](fix-checksum-errors.md) lists common causes. For a BIN/CUE disc, make sure every track came from the same dump and matches the `.cue` sheet.

## Undo a PPF3 patch

A PPF3 patch can store the original bytes it replaces. Use [PPF Undo](https://rom-weaver.com/ppf-undo) with the patched disc and the exact `.ppf` patch that changed it:

1. Open [PPF Undo](https://rom-weaver.com/ppf-undo).
2. Add the patched disc image or disc files and the original `.ppf` patch. Archives containing either or both work.
3. If an archive holds several candidates, choose the disc and patch to use. Check the **Patched ROM** and **PPF patch** cards and any warnings about ignored inputs.
4. Enter an output filename and choose its format under **Restore**; open **Options** to adjust compression. PPF Undo offers `.pbp` for matching PlayStation 1 CUE disc sets.
5. Select **Restore original ROM** and wait for the result. Save the download.

PPF Undo only works if the patch author saved undo data inside the `.ppf` file. It cannot revert other patch formats or later patches. If the patch lacks undo data, use your clean backup. [Undo a PPF patch](undo-ppf-browser.md#restore-the-saved-bytes) covers each step, and comparing the restored checksum with a known original confirms the result.

## Test the patched game

After Apply finishes, select **Play it** to test the result in the browser Emulator. Set **Open the Emulator after patching** under **Options** to **With a button** or **Automatically**. PlayStation is supported by the browser emulator.

The Emulator reads a `.chd` directly. A multi-track BIN/CUE disc downloads as a ZIP of its `.cue` sheet and track files, which the Emulator needs together for CD music.

A single-disc `.pbp` shares its memory card save with the `.bin` or `.chd` version, while a multi-disc `.pbp` uses a separate save slot. Saves from earlier single-disc sessions need manual export or import.

Use [Make an M3U playlist](make-playlist-browser.md) for a multi-disc game in a desktop emulator. **Verify boot after Apply** (off by default under **Options** or in Settings) checks for a picture and reports **Boots**, **Blank or crashed**, or **Timed out**. [Test an Apply result](test-patched-roms-browser.md#test-an-apply-result) explains what the test proves.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| **No CUE** or **Add the CUE that goes with this BIN.** | Add the `.cue` sheet with its `.bin` track. Keep the sheet's `FILE` names matching the track files. |
| A missing track warning or disabled Apply | Add every track the `.cue` names, restore renamed tracks, or remove extra files the sheet does not name. |
| **This patch needs a different ROM.** | Use the exact region and revision and the same track layout. Compare checksums in the matching merged or split layout. See [Fix a source ROM checksum mismatch](fix-checksum-errors.md). |
| **CHD** is missing from the output formats | For a CD, check the `.cue` sheet and every track. A single `.bin` recognized as a CD image gets CHD output; otherwise add its `.cue` sheet. |
| **PBP** is missing from the output formats | PBP needs one to five standard PlayStation 1 `.cue`/`.bin` CDs (one data track with optional audio tracks). |
| A multi-track disc saved as a ZIP | Uncompressed `.bin/.cue` output downloads as an uncompressed ZIP. Choose **.chd** for one file, or turn on **Split BIN by track** for one `.bin` per track inside the ZIP. |
| PPF Undo says it cannot restore the file | The `.ppf` patch lacks undo data, or the wrong patch was added. Use the exact PPF3 patch with undo data or your clean backup. |
| A multi-disc PBP does not find its save | A multi-disc PBP uses its own save slot rather than sharing one with single-disc formats. Export and import the save manually. |
| The game does not start after patching | Try **Verify boot after Apply**, confirm the output format works in your emulator, and compare the result checksum with the author's. |

## Related

- [Apply patches (browser)](apply-rom-patches.md): every supported patch format, multi-track options, and output choices.
- [Apply a BPS patch](apply-bps-patch-browser.md) and [apply an xdelta patch](apply-xdelta-patch-browser.md): format-specific checks.
- [Undo a PPF patch](undo-ppf-browser.md): restore a disc a PPF3 patch changed.
- [Extract a PS1 EBOOT.PBP](extract-pbp-browser.md): unpack a PBP to BIN and CUE for another tool.
- [Merge or split BIN/CUE discs](merge-bin-cue-browser.md) and [convert to CHD](convert-to-chd-browser.md): adjust the disc layout.
- [Edit PlayStation 1 memory card saves](edit-ps1-saves-browser.md): change a game save on a PS1 card.
- [Apply patches with the CLI](cli-apply.md): the same work from a terminal.
