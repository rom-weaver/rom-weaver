# Extract PS1 EBOOT.PBP to BIN and CUE online

Extract single-disc and multi-disc PlayStation 1 `EBOOT.PBP` files to `.bin` and `.cue` in your browser. Files stay on your device.

A PlayStation 1 `.pbp` bundles one or more PS1 discs into a single file. Extract unpacks each disc into a `.cue` index file and `.bin` disc file. PSP PBPs are a different format and do not hold PS1 discs.

<!-- START doctoc -->
## Table of contents

- [Extract a PS1 PBP](#extract-a-ps1-pbp)
- [Split tracks or convert to CHD](#split-tracks-or-convert-to-chd)
- [Play the PBP directly](#play-the-pbp-directly)
- [If the extraction fails](#if-the-extraction-fails)
- [Check the result](#check-the-result)

<!-- END doctoc -->

## Extract a PS1 PBP

1. Open [Extract](https://rom-weaver.com/extract-files).
2. Add one `.pbp` file to **Archive**. Use **Choose an archive or disc image** on this page, or drop it here.
3. Wait for **Files**. A single-disc PBP extracts to `<name>.cue` and `<name>.bin`. A multi-disc PBP numbers each disc's files: `<name>.disc01.cue` and `<name>.disc01.bin`, then `disc02`, and so on.
4. Keep the files checked (they are selected by default, or uncheck any discs you do not want).
5. Select **Download N files as ZIP**, wait for the ZIP, and save it. Unzip the archive before using the files.

Keep each `.cue` sheet (the text index file that tells your emulator how to load the `.bin` tracks) with its `.bin` files, using their original names. For a multi-disc game, keep every disc together. The [Extract files guide](extract-files-browser.md) covers downloads and other archives. For a multi-disc game in a desktop emulator, [make an M3U playlist](make-playlist-browser.md).

Extract opens one file per run. Add another file only after the download finishes. Extract accepts PS1 PBPs; a PSP PBP stops with a message instead of writing files.

A supported PSP PBP plays directly on the Emulator page. The [format reference](../reference/formats.md#pbp-disc-images) explains supported PSP PBP layouts.

## Split tracks or convert to CHD

- For one `.bin` file per audio or data track, open **Options** in **Files** and turn on **Split BIN by track**. A single-track disc has no switch.
- To compress an extracted disc to `.chd`, follow [Convert BIN/CUE to CHD](convert-to-chd-browser.md#convert-a-bincue-disc-to-chd). One `.chd` holds one disc, so make one `.chd` for each disc of a multi-disc game.
- Convert also unpacks a PS1 PBP. Add the `.pbp` to **Inputs** (under **ROMs and files**), keep **.bin/.cue**, and select **Convert & download** (or **Convert**). Unzip the downloaded archive before using the files.

## Play the PBP directly

You do not need to extract a PS1 PBP to play it. Open [ROM Emulator](https://rom-weaver.com/rom-emulator) and add the `.pbp`. The page checks every disc and sets up disc-swap controls in the emulator menu for multi-disc games.

[Play and test ROMs](test-roms-in-browser.md) covers the browser controls.

A single-disc PBP uses the same in-game save slot as its extracted `.bin` or `.chd`. A multi-disc PBP uses its own save slot for the combined file. If you started playing on Disc 1 alone, export and import your save in **Settings** → **Saves & storage** under **Emulator saves**.

Preparing a PS1 PBP stores its expanded discs and ZIP in browser storage, and the player loads the bundle into memory. Large multi-disc games can exceed browser storage or memory.

## If the extraction fails

| What you see | What to do |
| --- | --- |
| **no extractable PS1 disc; keep the PBP intact for a PSP emulator** | This is a PSP PBP, not a PS1 disc image. Play it directly on the Emulator page with the PSP core. |
| **is too small to be a pbp container** | The file is incomplete or not a PBP. Compare its size with the source, then copy or download it again. |
| Extract reports a damaged table of contents (TOC) or an incomplete (truncated) PBP | The PBP is incomplete or damaged. Get a fresh copy from the source. |
| You expected one disc but got `.disc01` and `.disc02` files | The PBP holds several discs. Keep each disc's `.cue` with its `.bin` files. Use [Make an M3U playlist](make-playlist-browser.md) for a desktop emulator, or let the Emulator page switch discs. |
| The page runs out of memory or storage | Close other heavy tabs and free disk space. Large multi-disc games can exceed browser limits. See [native extraction](work-with-archives.md#extract-a-playstation-pbp). |

## Check the result

Add each extracted `.bin` to [Checksum file](https://rom-weaver.com/file-checksum) and paste the expected PS1 dump checksum (digital fingerprint) into **Compare with an expected checksum**. Match the same layout: a single merged `.bin` has a different checksum from split per-track `.bin` files.

Keep each `.cue` sheet with its `.bin` files. If you open the `.cue` in a text editor, check that the filenames listed inside match your `.bin` filenames.

Test the `.cue` and `.bin` files in a PlayStation emulator before removing the original PBP. A single-disc PBP shares the same save slot as its extracted `.bin` and `.chd`, so your progress appears for either. The [PBP format support notes](../reference/formats.md#pbp-disc-images) and [Emulator support](../reference/emulator-support.md#disc-images-archives-and-compressed-roms) list the extraction and emulator limits.
