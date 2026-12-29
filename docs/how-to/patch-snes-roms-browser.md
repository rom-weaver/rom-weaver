# How to patch Super Nintendo ROMs online

Patch a Super Nintendo (SNES) ROM in your browser with rom-weaver's [Apply](https://rom-weaver.com/apply-rom-patches) page. Load `.sfc` or `.smc` ROMs with BPS or IPS patches.

The ROM and patch stay on your device, and the original ROM is never changed.

<!-- START doctoc -->
## Table of contents

- [What do you need?](#what-do-you-need)
- [Patch the ROM](#patch-the-rom)
- [Check the ROM and patch](#check-the-rom-and-patch)
- [Copier headers and checksums](#copier-headers-and-checksums)
- [Rename an MSU-1 audio pack](#rename-an-msu-1-audio-pack)
- [Test the patched ROM](#test-the-patched-rom)
- [Troubleshooting](#troubleshooting)
- [Related](#related)

<!-- END doctoc -->

## What do you need?

- The `.bps` or `.ips` patch. Use `.ips32` if an IPS patch needs an offset at or beyond 16 MiB.
- Your own copy of the SNES ROM the author names, as `.sfc` or `.smc`, with the same region and revision.
- The author's notes: region, revision, checksum when published, and whether the ROM has a 512-byte copier header.
- A ZIP or 7z archive holding the ROM, the patch, or both works without extracting.

## Patch the ROM

1. Open [Apply](https://rom-weaver.com/apply-rom-patches).
2. Drop the `.sfc` or `.smc` ROM and the patch into **Inputs**, or choose **Add files**.
3. Wait for **Reading** and **Checksumming** to finish. If asked, choose the entry the author names.
4. Read the patch card's **Checks** line and resolve any mismatch before applying.
5. In **Apply**, check the output format and name. Open **Options** for compression, **Output Header**, or testing after the run.
6. Choose **Apply & download** and save the patched ROM.

Your original ROM stays unchanged. [Choose the output and apply](apply-rom-patches.md#choose-the-output-and-apply) explains the filename, archive output, and other options.

## Check the ROM and patch

- A BPS patch stores CRC32 checksums of the source ROM, the patched ROM, and the patch itself. Apply compares them and blocks **Apply & download** on a mismatch.
- An IPS patch stores no checksum. The patch card shows **Ready, not checked** for any ROM. Open **Checks**, then **Input** → **Add**, and paste the author's CRC32, MD5, or SHA-1 to make Apply compare it. When the author gives no checksum, match the region and revision by their notes and test the result.

When Apply reports **This patch needs a different ROM**, check the region and revision first. A copier header, an already patched copy, or the wrong file inside an archive also changes the checksum. [Fix a source ROM checksum mismatch](fix-checksum-errors.md) walks through each cause. Do not bypass the check to repair a mismatch.

## Copier headers and checksums

SNES dumps come with or without a 512-byte copier header. An `.smc` file often has one and an `.sfc` file often does not, but the extension alone is not proof.

Apply checks the headered and headerless forms when the patch evidence permits, so keep the automatic choice unless the author says otherwise. The patch card may have its own header control, and **Output Header** under **Apply** → **Options** sets whether the downloaded ROM carries a copier header. **Automatic** keeps headers emulators require and drops redundant copier headers; you can also choose **keep** or **strip**. A headered output uses `.smc`, while a headerless output uses `.sfc`. Input handling and the downloaded output's header are separate choices.

To change a ROM's header outside Apply, open [Identify](https://rom-weaver.com/identify-rom), add the ROM, and open **ROM header**. You can select **Remove 512-byte header**, **Add a blank copier header**, or **Fix the checksum** there. [Edit ROM headers](edit-rom-headers-browser.md) covers each control. Setting **Repair the header checksum** in Settings (off by default) also corrects the checksum stored inside the patched game for supported systems. Fixing a header checksum does not turn one region or revision into another.

## Rename an MSU-1 audio pack

A hack that adds CD-quality music uses an MSU-1 audio pack. The pack plays only when its `.msu` and `.pcm` files follow the patched ROM's name.

1. Under the **Apply** step, open **Rename an MSU-1 audio pack**.
2. Select **Choose pack folder** or **Choose pack files** and add the pack's `.msu` and `.pcm` files.
3. Read the track list. The drawer names the pack after the output filename and lists any track numbers with no file and any track that lacks the `MSU1` signature.
4. Select **Download renamed pack** and unzip the ZIP beside the patched ROM.

The [Apply guide](apply-rom-patches.md#rename-an-msu-1-audio-pack) describes the same step. [Play with an MSU-1 audio pack](test-roms-in-browser.md#play-with-an-msu-1-audio-pack) explains how the Emulator attaches the pack and what its warnings mean.

## Test the patched ROM

After Apply finishes, select **Play it** to test the result in the browser Emulator. Set **Open the Emulator after patching** under **Options** to **With a button** or **Automatically** to choose when the button appears. For a SNES ROM, the Emulator also accepts an MSU-1 pack under **Play** → **Add MSU-1 pack**: add the `.msu` data file and `.pcm` tracks together, or one ZIP or `.msu1` archive. Wait for **MSU-1 pack attached**, then play to a scene that uses a track from the pack.

**Verify boot after Apply** under **Options** or in Settings checks only that the game draws a picture and reports **Boots**, **Blank or crashed**, or **Timed out**. [Test an Apply result](test-roms-in-browser.md#test-an-apply-result) explains what the test does and does not prove.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| **This patch needs a different ROM.** | Check that the ROM has the region, revision, and header state the author names. Try the other header form only when the author allows it; see [Fix a source ROM checksum mismatch](fix-checksum-errors.md#cartridge-header-differences). |
| **Ready, not checked** on an IPS patch | The patch carries no checksum. Add the author's CRC32, MD5, or SHA-1 under **Checks** → **Input** → **Add**, or confirm the region and revision yourself. |
| **Patch file is damaged.** | Download the patch again, then use **Patch actions** → **Replace patch**. |
| The output extension is not the one you expected | **Output Header** controls the copier header and its extension. Choose **keep** or **strip** under **Apply** → **Options**, or set **Automatic** to let Apply decide. |
| The MSU-1 pack is silent or the Emulator warns about it | Check that the `.msu` file is present, that the pack was renamed to the output ROM's name, and that the listed tracks have the `MSU1` signature and valid audio. |
| **Apply & download** is disabled | Wait for checksumming to finish and resolve the warning beside the button. Fix the source ROM or replace the patch first. |
| The game does not start after patching | Try **Verify boot after Apply**, check the output header, and compare the result checksum with the author's value. Use a clean source ROM for another try. |

## Related

- [Apply patches (browser)](apply-rom-patches.md): every supported format, output options, and MSU-1 pack renaming.
- [Apply a BPS patch](apply-bps-patch-browser.md) and [apply an IPS patch](apply-ips-patch-browser.md): format-specific checks.
- [Fix a source ROM checksum mismatch](fix-checksum-errors.md) and [edit ROM headers](edit-rom-headers-browser.md): headers, checksums, and revisions.
- [Edit Super Nintendo saves](edit-snes-saves-browser.md): change a Super Nintendo save file.
- [Play and test ROMs](test-roms-in-browser.md): Emulator controls and MSU-1 packs.
- [Apply patches with the CLI](cli-apply.md): the same work from a terminal.
