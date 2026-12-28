# Extract PS1 EBOOT.PBP to BIN and CUE online

Extract single-disc and multi-disc PlayStation 1 EBOOT.PBP files to BIN and CUE in your browser, without uploading the game.

A PlayStation 1 `.pbp` holds one or more PS1 discs. Extract writes a CUE sheet and BIN for each disc, and you can split each disc into one BIN per track. PSP PBPs are a different container and do not hold PS1 disc images.

<!-- START doctoc -->
## Table of contents

- [Extract a PS1 PBP](#extract-a-ps1-pbp)
- [Split tracks or convert to CHD](#split-tracks-or-convert-to-chd)
- [Play the PBP directly](#play-the-pbp-directly)
- [Why a PSP PBP does not extract](#why-a-psp-pbp-does-not-extract)
- [If the extraction fails](#if-the-extraction-fails)
- [Check the result](#check-the-result)

<!-- END doctoc -->

## Extract a PS1 PBP

1. Open [Extract](https://rom-weaver.com/extract-files).
2. Add one `.pbp` file to **Archive**, or choose it with **Choose an archive or disc image** on this page, or drop it here.
3. Wait for **Files**. A single-disc PBP extracts to `<name>.cue` and `<name>.bin`. A multi-disc PBP extracts every disc as `<name>.disc01.cue` and `<name>.disc01.bin`, then `<name>.disc02.cue` and `<name>.disc02.bin`, and so on.
4. Select the sheet and BIN files you need.
5. Choose **Download N files as ZIP**, wait for the ZIP, and save it. Unpack it before using the files.

Keep each `.cue` sheet with the BIN files it names, using the original filenames. For a multi-disc game, keep every disc together. The [Extract files guide](extract-files-browser.md) covers downloads and other archives. For a multi-disc game in a desktop emulator, [make an M3U playlist](make-playlist-browser.md).

Extract opens one file per run. Add another file only after the download finishes. Extract accepts PS1 PBPs; a PSP PBP stops with a message instead of writing files.

## Split tracks or convert to CHD

- For one BIN per track, open **Options** in **Files** and turn on **Split BIN by track**. Extract then writes one BIN per track for each disc. A single-track disc has no switch.
- To compress one extracted disc to CHD, follow [Convert BIN/CUE to CHD](convert-to-chd-browser.md#convert-a-bincue-disc-to-chd). A CHD holds one disc, so make one CHD for each disc of a multi-disc game.
- Convert also reads a PS1 PBP. Add the `.pbp` under **ROMs and files** and keep **.bin/.cue** to download its CUE and BIN files.

## Play the PBP directly

You do not need to extract a PS1 PBP to play it. Open [ROM Emulator](https://rom-weaver.com/rom-emulator) and add the `.pbp`. The page validates every disc, prepares its disc files and playlist, and exposes the core's disc controls for a multi-disc game. [Play and test ROMs](test-roms-in-browser.md) covers the browser controls.

A single-disc PBP shares its save ID with the disc's BIN and CHD. A multi-disc PBP saves under the SHA-1 of the complete PBP, so saves from earlier first-disc sessions need manual export or import. Preparing a PS1 PBP keeps expanded discs and a ZIP in browser storage and unpacks the bundle into memory, so large multi-disc games can exceed browser storage or memory.

## Why a PSP PBP does not extract

A PSP PBP stores a PSP program or homebrew in its `DATA.PSAR` section, not PS1 disc sectors. rom-weaver does not decrypt or extract PSP PSAR content. Extract stops with a message ending `no extractable PS1 disc; keep the PBP intact for a PSP emulator`, and the `.pbp` stays unchanged.

You can still play a supported PSP PBP directly on the Emulator page, which passes it unchanged to the PSP core. Supported layouts include an empty `DATA.PSAR` homebrew, an `NPUMDIMG` image, and an asset `DATA.PSAR` with a recognized `DATA.PSP` executable. The [format reference](../reference/formats.md#browser-emulator-support) lists the exact checks.

## If the extraction fails

| What you see | What to do |
| --- | --- |
| **no extractable PS1 disc; keep the PBP intact for a PSP emulator** | This is a PSP PBP, not a PS1 disc image. Play it directly on the Emulator page with the PSP core. |
| **is too small to be a pbp container** | The file is incomplete or not a PBP. Compare its size with the source, then copy or download it again. |
| Extract reports a damaged TOC or a truncated PBP | The PBP is incomplete or malformed. Get a fresh copy from the source. |
| You expected one disc but got `.disc01` and `.disc02` files | The PBP holds several discs. Keep each disc's CUE with its BIN files. Use [Make an M3U playlist](make-playlist-browser.md) for a desktop emulator, or let the Emulator page switch discs. |
| The page runs out of memory or storage | Close other heavy tabs and free disk space. Large multi-disc games can exceed browser limits; see [native extraction](work-with-archives.md#extract-a-playstation-pbp). |

## Check the result

Compare each extracted BIN with the expected PS1 dump checksum in [Checksum file](https://rom-weaver.com/file-checksum). Use the matching layout: a merged BIN differs from a per-track BIN. Keep each CUE sheet with its BIN files, and check the sheet's `FILE` names match the BIN names.

Test the CUE and BIN files in a PlayStation emulator before removing the original PBP. A single-disc PBP shares its save ID with its extracted BIN and CHD, so the same save appears for either. The [PBP format support notes](../reference/formats.md#browser-emulator-support) list the extraction and emulator limits.
