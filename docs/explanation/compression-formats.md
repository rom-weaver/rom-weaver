# ROM compression formats: CHD, PBP, RVZ, Z3DS, ZIP/7z

Compare ROM compression formats. CHD, PBP, and RVZ suit disc images. Z3DS suits Nintendo 3DS files, and ZIP or 7z suits general archives.

They differ in their inputs, emulator compatibility, and extraction requirements. [Compress](https://rom-weaver.com/compress-files) creates each of them in the browser.

<!-- START doctoc -->
## Table of contents

- [Which format should I choose?](#which-format-should-i-choose)
- [Two kinds of compression](#two-kinds-of-compression)
- [Compressed disc images: CHD, PBP, RVZ, CSO, and ZSO](#compressed-disc-images-chd-pbp-rvz-cso-and-zso)
- [3DS ROM compression: Z3DS](#3ds-rom-compression-z3ds)
- [General archives: ZIP and 7z](#general-archives-zip-and-7z)
- [Trim, compress, or both](#trim-compress-or-both)
- [Compression changes your checksums](#compression-changes-your-checksums)

<!-- END doctoc -->

## Which format should I choose?

Start with what will play the game, then use a format it reads.

| Playing on | Format to use | Good to know |
| --- | --- | --- |
| PPSSPP, the PSP emulator | CHD | Use [PPSSPP 1.18.1](https://github.com/hrydgard/ppsspp/blob/master/history.md) or later. CSO works too and is usually a little larger. |
| A PSP with custom firmware | CSO, or the plain ISO | These are the ones to copy to the console. |
| PCSX2, the PlayStation 2 emulator | CHD | It also reads CSO and ZSO, which are usually larger. |
| A PlayStation 2 with Open PS2 Loader | ZSO, or the plain ISO | ZSO takes little work for the console to read. |
| Dolphin, for GameCube and Wii | RVZ | Dolphin's own format. |
| Azahar, for Nintendo 3DS | Z3DS | Needs Azahar 2123 or later. |
| A PlayStation, Saturn, Sega CD, or Dreamcast emulator that reads CHD | CHD | One file holds the data and audio tracks. |
| A cartridge system emulator | ZIP | Many load a ROM straight from it. |

WBFS, CSO, and ZSO are made with the CLI only. rom-weaver creates the others in the browser too.

The formats differ in what they accept:

| Format | Intended input | Playback and extraction |
| --- | --- | --- |
| [CHD](../how-to/convert-to-chd-browser.md) | Supported CD/DVD disc images (`.cue`/`.gdi`/`.iso`/`.bin`) | Compatible emulators read CHD directly; others need an extracted image. |
| [PBP](../how-to/work-with-archives.md#create-a-playstation-pbp) | One to five raw MODE2/2352 PlayStation 1 discs (`.cue`/`.bin`) | PlayStation 1 emulators and PSP EBOOT readers that accept PBP read it directly. Other tools need an extracted CUE/BIN set. |
| [RVZ](../how-to/convert-to-rvz-browser.md) | GameCube and Wii disc images | Dolphin reads RVZ directly; tools requiring ISO need extraction. |
| [WBFS](../reference/formats.md#container-and-compression-formats) | Wii disc images | Wii USB loaders such as USB Loader GX read WBFS directly. |
| [Z3DS](../how-to/convert-to-z3ds-browser.md) | Supported Nintendo 3DS payloads | Azahar 2123 and later support Z3DS; other tools may require the extracted payload. |
| [CSO and ZSO](../reference/formats.md#cso-and-zso-output) | One disc image with 2048-byte sectors, such as a PSP or PlayStation 2 `.iso` | PSP and PlayStation 2 players read them directly; neither holds audio tracks. |
| ZIP | Any file, including cartridge ROMs | Some emulators load ROMs from ZIP; others need the member extracted first. |
| 7z | Any file, including ROMs and disc images | Direct emulator support is less common than ZIP; extraction is often needed. |

CHD and RVZ are not interchangeable defaults: RVZ serves GameCube and Wii discs in Dolphin, while CHD support depends on the target system and emulator. A smaller file is only useful for playback if that emulator accepts it. There is no single size winner for every input and compression setting.

CHD versus 7z is a choice between a disc container that compatible emulators can read and a general archive. Neither converts a cartridge game into a disc-platform game.

ZIP versus 7z trades broader direct support for the potential of smaller archives. Compression ratio and time depend on the input and settings. For 3DS, Z3DS preserves the payload type; putting a file in ZIP or 7z does not turn it into a `.3ds` ROM.

For the reverse direction, the browser guides cover [RVZ to ISO](../how-to/convert-rvz-to-iso-browser.md), [CHD to ISO, BIN/CUE, or GDI](../how-to/extract-chd-browser.md), and [Z3DS extraction](../how-to/extract-z3ds-browser.md). The [CLI archive guide](../how-to/work-with-archives.md) covers terminal workflows.

## Two kinds of compression

There are two different things people mean by "compressing a ROM," and they behave differently.

A general archive such as ZIP or 7z wraps any file. To play the game, the bytes usually have to come back out first, either by extracting or by an emulator unpacking the archive itself.

A compressed disc image such as CHD or RVZ is a purpose-built container for one disc. Compatible emulators read it directly, without a separate extracted copy. That compatibility depends on the emulator and platform.

## Compressed disc images: CHD, PBP, RVZ, CSO, and ZSO

**CHD** is a purpose-built container for media images. The official [chdman documentation](https://docs.mamedev.org/tools/chdman.html) covers raw, hard-disk, CD, and DVD images. rom-weaver creates CHD from `.cue`, `.gdi`, `.iso`, and `.bin` disc images, and from raw and hard-disk images. A/V CHD creation needs the CLI. The [formats reference](../reference/formats.md) lists the input rules. Use the [browser CHD guide](../how-to/convert-to-chd-browser.md) or the [CLI archive guide](../how-to/work-with-archives.md#compress-a-rom-or-disc-image-instead).

Browser extraction: [Decompress CHD to ISO, BIN/CUE, or GDI](../how-to/extract-chd-browser.md).

**PBP** holds a PlayStation 1 EBOOT disc image. It stores one to five raw MODE2/2352 PlayStation 1 discs with audio in one file. PlayStation 1 emulators and PSP/POPS tools that support PBP can read it directly. Other tools must extract the CUE/BIN files first. The CLI and browser create PBP from PS1 `.cue`/`.bin` sets and reject non-PS1 discs. [Create a PlayStation PBP](../how-to/work-with-archives.md#create-a-playstation-pbp) has the CLI recipe.

**RVZ** is Dolphin's format for GameCube and Wii discs. It understands disc padding, and [Dolphin](https://dolphin-emu.org/docs/faq/) plays it directly.

Browser procedures: [Convert ISO to RVZ](../how-to/convert-to-rvz-browser.md) and [convert RVZ to ISO](../how-to/convert-rvz-to-iso-browser.md).

rom-weaver's parity suite checks that chdman and dolphin-tool can extract its CHD and RVZ outputs byte for byte, and that rom-weaver can extract the reference tools' outputs. The compressed container bytes and sizes may differ.

**CSO** and **ZSO** hold one `.iso` as small blocks, each compressed on its own, so a player can read any sector without decompressing the disc. CSO uses deflate and is common for PSP games; [PPSSPP](https://www.ppsspp.org/) reads it directly. ZSO uses LZ4, which takes more space but needs far less work to read. That suits a PlayStation 2 running [Open PS2 Loader](https://github.com/ps2homebrew/Open-PS2-Loader). Neither has room for audio tracks, so a CD with several tracks belongs in a CHD. CHD usually makes smaller files when the emulator supports it. The CLI creates both; the browser only reads them.

**WBFS** stores one Wii disc without unused zero and junk blocks. USB loaders such as USB Loader GX run it from a USB drive or SD card. WBFS is not compressed. Outputs larger than 4 GiB minus 32 KiB split into `.wbfs`, `.wbf1`, ... for FAT32. Use RVZ instead for Dolphin or GameCube discs. The CLI creates WBFS; the browser only reads it.

**CISO** and **NKit ISO** are other GameCube and Wii containers. GameCube CISO stores a disc in fixed blocks and is read-only here. NKit ISO shrinks a disc for the NKit ecosystem and needs NKit to rebuild the original image; RVZ and WIA can also carry NKit integrity digests. **WBFS** removes unused Wii blocks without compressing them and is created only by the CLI. **RVZ** is Dolphin's own lossless format for both GameCube and Wii discs, and the browser creates it from an ISO.

rom-weaver reads GCZ and WIA but does not create them. [Extract, convert, and compress archives](../how-to/work-with-archives.md) covers conversion to a format the emulator supports.

## 3DS ROM compression: Z3DS

**Z3DS** is a zstd-based, ROM-specific compression format for Nintendo 3DS payloads (`.3ds`, `.cci`, `.cxi`, `.cia`, and `.3dsx`). Its compressed forms (`.z3ds` and friends) are supported by [Azahar 2123 and later](https://github.com/azahar-emu/azahar/discussions/1302); it is not a disc image format.

Browser procedures: [Compress 3DS ROMs to Z3DS](../how-to/convert-to-z3ds-browser.md) and [extract Z3DS files](../how-to/extract-z3ds-browser.md).

## General archives: ZIP and 7z

Many emulators load cartridge ROMs straight from a ZIP, making it a practical default when your emulator supports it. Depending on the data and settings, 7z can produce a smaller archive, but direct emulator support is less consistent, so it fits long-term storage more than a play library. rom-weaver creates both, and the [archive formats guide](../how-to/work-with-archives.md) covers everyday extract and convert workflows.

Double-wrapping adds another extraction step: most setups must unpack a CHD from its surrounding 7z before booting it.

## Trim, compress, or both

Some cartridge and disc formats carry padding rather than useful data. Trimming removes supported padding; compression encodes bytes in less space.

GameCube and Wii discs are not trimmed. Their smaller form is RVZ, written by the Compress workflow, which stores the logical disc bytes intact and saves space through compression. RVZ can be extracted back to the logical disc image.

A trimmed cartridge ROM needs no decompression. It can also be compressed afterward if the output container supports it.

Restoration is a separate capability. Recording the original length and one padding byte cannot preserve every possible padding pattern. The [trim reference](../reference/formats.md#trim-support) lists exact restoration limits.

Procedures: [Trim in the browser](../how-to/trim-roms-browser.md) and [trim or restore from the CLI](../how-to/cli-trim.md).

## Compression changes your checksums

A compressed file does not hash the same as the dump inside it, so a `.chd` will not match a database entry for the `.bin` it was made from. The container and payload are different byte sequences. [Hash the ROM inside an archive](../how-to/identify-and-hash-files.md#hash-the-rom-inside-an-archive) gives the command for checking the payload.

The [Supported formats](../reference/formats.md#container-and-compression-formats) reference is the authoritative table of every container, extension, and codec, including the `--codec` values each output accepts. Back to the [guide index](../README.md).
