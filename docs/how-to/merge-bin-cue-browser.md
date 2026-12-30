# Merge or split BIN/CUE disc images online

Merge multi-track BIN and CUE files into one BIN and CUE. Or split a disc into one BIN per track in your browser. Files stay on your device.

Use **Split BIN by track** in Convert, Compress, or Extract. Off, a multi-track disc is written as one BIN and a rewritten CUE. On, it is written as one BIN per track. A single-track disc has no switch, and CHD output has no switch.

<!-- START doctoc -->
## Table of contents

- [Merge or split in Convert](#merge-or-split-in-convert)
- [Merge or split in Compress with ZIP or 7z](#merge-or-split-in-compress-with-zip-or-7z)
- [Merge or split in Extract from CHD](#merge-or-split-in-extract-from-chd)
- [If the conversion fails](#if-the-conversion-fails)
- [Check the result](#check-the-result)

<!-- END doctoc -->

## Merge or split in Convert

1. Open [Convert](https://rom-weaver.com/convert-files).
2. Under **ROMs and files**, add the `.cue` sheet and every `.bin` track it names. Or use **Choose an ISO or CUE/BIN disc** on this page. You can also drop them here.
3. In **Output**, choose **.bin/.cue**.
4. Open **Options**. Leave **Split BIN by track** off to merge BIN tracks into one BIN. Leave it on to write one BIN per track. This also works when the `.cue` names one multi-track BIN.
5. Select **Convert & download**. The CUE and BIN files download together as one ZIP. If it did not save, select the **Download** button. Select **Download again** for another copy.

The output sheet takes its name from the input CUE. Convert writes one loose disc per run; process several discs in separate runs.

## Merge or split in Compress with ZIP or 7z

1. Open [Compress](https://rom-weaver.com/compress-files).
2. Add the `.cue` or `.gdi` sheet with every track file it names.
3. In **Output**, choose `.zip` or `.7z`. These rewrite a multi-track CUE or GDI disc by default. The default layout is one BIN and a CUE.
4. Open **Options**. Leave **Split BIN by track** off for one BIN and a CUE. Turn it on for one BIN per track. A GDI then stays a GDI with its track files.
5. Select **Compress & download** and save the archive when it downloads. Unpack it before opening the disc.

If the input already has the chosen layout, Compress keeps its file names.

`.chd` output reads the disc as it is and has no split switch. A second sheet, a missing track, or an unreferenced file can remove `.chd`. The [CHD converter guide](convert-to-chd-browser.md#convert-a-bincue-disc-to-chd) explains those checks. In an archive, each BIN sits beside the sheet inside the ZIP or 7z.

## Merge or split in Extract from CHD

1. Open [Extract](https://rom-weaver.com/extract-files).
2. Add one CD or GD-ROM `.chd` file to **Archive**, or drop it here.
3. Wait for **Files**. With the switch off, a CD comes out as one BIN and a CUE.
4. Open **Options** in **Files** and turn on **Split BIN by track**. Extract writes one BIN per track. It rewrites the files; a file already in the chosen layout stays as it is. For a Dreamcast GD-ROM, the split output is a GDI with track files.
5. Select the sheet and all its track files. Choose **Download N files as ZIP**, then unpack the ZIP.

Extract also merges or splits a loose `.cue` or `.gdi` set and a PS1 `.pbp`. See [Extract files](extract-files-browser.md) and [Extract CHD](extract-chd-browser.md).

Extract may ask **What do you want to do with this disc?**. If it says this page can't use these files, choose **Stay on Extract files**. That button also reads **Open it here anyway.**. Continue to merge or split them here.

A disc with one track has no switch. Keep the sheet with its BIN files and their original names.

## If the conversion fails

| What you see | What to do |
| --- | --- |
| **No CUE** and **Add the CUE that goes with this BIN.** | Add the `.cue` sheet with the BIN track. Convert checks the sheet and every file it names. |
| **Needs every track first.** or **Needs the CUE first.** | Add the missing track files or CUE sheet. The switch stays disabled until the disc is complete. A `.bin/.cue` conversion also waits for it. |
| The switch is missing | A one-track disc has one BIN either way. A `.chd` output has no BIN files, so it has no split switch. |
| Some Dreamcast emulators may only load a GDI with one file per track | Turn on **Split BIN by track** with a GDI input. The GDI stays a GDI with one file per track. A merged GDI becomes a CUE. |
| A warning that the CUE does not mark where the audio gap starts | Keep the merged layout or use a CUE with `INDEX 00` lines. Without them each gap stays at the end of the previous track. Split BINs may then not match Redump checksums. |
| The result did not save | Select the **Download** or **Download `<name>.zip`** button. For another Convert result, select **Download again**. |

## Check the result

A merged BIN contains every track in order, and its CUE names one `FILE`. A split output has one BIN per track. Its rewritten CUE names each track file. Check that every `FILE` line names a file you saved.

Compare checksums only in matching layouts. A merged BIN's checksum differs from the separate track checksums. Add the `.bin` to [Checksum file](https://rom-weaver.com/file-checksum), not the CUE or ZIP.

After the two patches in [the compressed disc tutorial](../tutorials/patch-compressed-disc.md), the merged BIN is 32,768 bytes. Its SHA-1 is `ebce631d802abe7c450e3f6cb658f9679701fdd6` when **Split BIN by track** is off. The unpatched sample disc has SHA-1 `ba1af47af57aed5590c30358f4b7dc247cf26e94`.

Test the CUE and its BIN files in your emulator before deleting the source. Some Dreamcast emulators may require a split GDI, and some tools require a merged BIN. [Extract CHD](extract-chd-browser.md) and [Convert files](convert-files-browser.md) cover the surrounding conversions.
