# Merge or split BIN/CUE disc images online

Merge multi-track BIN and CUE disc files into one BIN, or split a disc into one BIN per track in your browser without uploads.

Some CD games come as multiple `.bin` track files with one `.cue` file. Some emulators and patches expect one combined `.bin` file, while others—like some Dreamcast emulators—need one file per track.

Use **Split BIN by track** in Convert, Compress, or Extract. Off, a multi-track disc is written as one `.bin` and one rewritten `.cue`. On, it is written as one `.bin` per track. A single-track disc or a `.chd` output has no switch.

<!-- START doctoc -->
## Table of contents

- [Merge or split in Convert](#merge-or-split-in-convert)
- [Merge or split in Compress with ZIP or 7z](#merge-or-split-in-compress-with-zip-or-7z)
- [Merge or split in Extract from CHD](#merge-or-split-in-extract-from-chd)
- [If the conversion fails](#if-the-conversion-fails)
- [Check the result](#check-the-result)

<!-- END doctoc -->

## Merge or split in Convert

1. Open [Convert](https://rom-weaver.com/convert-files), or if you are reading this guide on rom-weaver, select **Choose an ISO or CUE/BIN disc** (it accepts `.cue` and `.bin` files) or drop them onto this page.
2. Under **ROMs and files**, add the `.cue` file and every `.bin` track file that goes with it.
3. In **Output**, choose **.bin/.cue**.
4. Open **Options**. Leave **Split BIN by track** off to merge tracks into one `.bin`, or turn it on to write one `.bin` per track. This also works when the `.cue` names one multi-track `.bin`.
5. Select **Convert & download**. The `.cue` and `.bin` files download together as one ZIP. If it did not save, select the download button (or **Download** on a phone). Select **Download again** for another copy.

The output `.cue` takes its name from the input `.cue`. Convert handles one disc per run; process several discs in separate runs.

## Merge or split in Compress with ZIP or 7z

1. Open [Compress](https://rom-weaver.com/compress-files).
2. Add the `.cue` or `.gdi` file together with every `.bin` or track file it names.
3. In **Output**, choose `.zip` or `.7z`. These rewrite a multi-track CUE or GDI disc by default into one `.bin` and one `.cue`.
4. Open **Options**. Leave **Split BIN by track** off for one `.bin` and one `.cue`, or turn it on for one `.bin` per track. A `.gdi` then stays a `.gdi` with its track files.
5. Select **Compress & download** and save the archive when it downloads. Unpack it before opening the disc.

If the input already has the chosen layout, Compress keeps its filenames.

`.chd` output keeps the disc tracks as they are and has no split switch. An extra `.cue` or `.gdi` file, a missing `.bin` track, or an extra unreferenced file can remove `.chd`. The [CHD converter guide](convert-to-chd-browser.md#convert-a-bincue-disc-to-chd) explains those checks. In an archive, each `.bin` sits beside the `.cue` or `.gdi` inside the ZIP or 7z.

## Merge or split in Extract from CHD

1. Open [Extract](https://rom-weaver.com/extract-files).
2. Add one CD or Dreamcast GD-ROM `.chd` file under **Archive**, or drop it here.
3. Wait for **Files**. With **Split BIN by track** off, a CD extracts as one `.bin` and one `.cue`.
4. Open **Options** in **Files**. Leave **Split BIN by track** off to merge, or turn it on to write one `.bin` per track. Extract rewrites the files (or keeps any that already match). For a Dreamcast GD-ROM, splitting writes a `.gdi` with track files.
5. In **Files**, all files are checked by default. Choose **Download N files as ZIP**, then unpack the ZIP.

Extract can also merge or split a loose `.cue`/`.gdi` set or a PlayStation `.pbp`. For a loose `.cue` or `.gdi` set, Extract may ask **What do you want to do with this disc?** and say this page can't use these files—that is normal because loose discs usually open in Convert, so choose **Stay on Extract files** (**Open it here anyway.**) to merge or split them here. See [Extract files](extract-files-browser.md) and [Extract CHD](extract-chd-browser.md).

A disc with one track has no **Split BIN by track** switch. Keep the `.cue` (or `.gdi`) file in the same folder as its `.bin` files using their original names.

## If the conversion fails

| What you see | What to do |
| --- | --- |
| **No CUE** and **Add the CUE that goes with this BIN.** | Add the `.cue` file that goes with the `.bin` track. Convert checks the `.cue` and every file it names. |
| **Needs every track first.** or **Needs the CUE first.** | Add the missing track files or `.cue` file. The switch stays disabled until the disc is complete, and a `.bin/.cue` conversion waits for it too. |
| The switch is missing | A one-track disc has one `.bin` either way. A `.chd` output has no `.bin` files, so it has no split switch. |
| Some Dreamcast emulators may only load a GDI with one file per track | Turn on **Split BIN by track** with a `.gdi` input. The `.gdi` stays a `.gdi` with one file per track, whereas a merged `.gdi` becomes a `.cue`. |
| A warning that the CUE does not mark where the audio gap starts | This only matters if you need exact preservation fingerprints (like Redump); most emulators still play the game normally. To match those fingerprints, keep the merged layout or use a `.cue` with `INDEX 00` gap markers. |
| The result did not save | Select the download button showing the filename and size (or **Download `<name>.zip`** in Extract). For another Convert result, select **Download again**. |

## Check the result

A merged `.bin` puts all tracks in order into one file, and a split output creates one `.bin` per track. If you open the `.cue` file in a text editor, every filename listed inside it should match a `.bin` file you saved.

Compare digital fingerprints (checksums) only between matching layouts, because a merged `.bin` has a different fingerprint from separate track files. Add the `.bin` file to [Checksum file](https://rom-weaver.com/file-checksum) (not the `.cue` or ZIP), and paste an expected value into **Compare with an expected checksum**.

Test the `.cue` and its `.bin` files in your emulator before deleting the source. [Extract CHD](extract-chd-browser.md) and [Convert files](convert-files-browser.md) cover the surrounding conversions.
