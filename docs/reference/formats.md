# Supported formats

This reference lists patch formats, containers, codecs, checksums, trim support, header handling, and browser emulators.

The [feature map](features.md) explains the capabilities in plain words. [Cheat systems](cheat-database.md) and [editable game saves](save-editor.md) have separate support tables.

<!-- START doctoc -->
## Table of contents

- [Legend](#legend)
- [Patch formats](#patch-formats)
- [Container and compression formats](#container-and-compression-formats)
  - [WIA and RVZ payload integrity](#wia-and-rvz-payload-integrity)
  - [CSO and ZSO output](#cso-and-zso-output)
  - [Z3DS filename variants](#z3ds-filename-variants)
  - [CIA to CCI](#cia-to-cci)
- [Create-time codecs](#create-time-codecs)
- [Checksum support](#checksum-support)
- [Trim support](#trim-support)
- [Header detection and repair](#header-detection-and-repair)
- [Browser emulator support](#browser-emulator-support)
  - [Technical details for GameCube and PBP files](#technical-details-for-gamecube-and-pbp-files)
  - [Browser save IDs](#browser-save-ids)
  - [Versions of a game](#versions-of-a-game)
  - [Platforms without a browser core](#platforms-without-a-browser-core)

<!-- END doctoc -->

## Legend

Every support table uses these three marks. Each mark has its own shape and colour, so the tables still read without colour vision.

| Mark | Meaning |
| :---: | --- |
| ✅ | Supported. |
| ⚠️ | Partly supported. The limit appears beside the mark or in a numbered note. |
| ❌ | Not supported. |

## Patch formats

Every supported Apply entry also supports probe/parse, except DCP. DCP uses a specialized Dreamcast apply workflow rather than the general single-file parser.

| Format | Aliases | Extensions | Apply | Create |
| --- | --- | --- | :---: | :---: |
| IPS | none | `.ips` | ✅ | ✅ |
| IPS32 | none | `.ips32` | ✅ | ⚠️ ⁴ |
| SOLID | `solidpatch`, `solid-patch` | `.solid` | ✅ | ⚠️ ⁴ |
| BPS | none | `.bps` | ✅ | ✅ |
| UPS | none | `.ups` | ✅ | ✅ |
| VCDIFF | `vcdiff` | `.vcdiff` | ✅ | ⚠️ ⁴ |
| xdelta | `xdelta3` | `.xdelta`, `.delta`, `.dat` | ✅ | ✅ |
| GDIFF | `gdiff` | `.gdiff`, `.gdf` | ✅ | ⚠️ ⁴ |
| HDiffPatch/HPatchZ | `hdiffpatch`, `hdiff`, `hpatch`, `hpatchz` | `.hdiff`, `.hpatchz` | ⚠️ ¹ | ❌ |
| APS (N64) | none | `.aps` | ✅ | ✅ |
| APSGBA | `aps-gba` | `.apsgba` | ✅ | ⚠️ ⁴ |
| RUP | none | `.rup` | ✅ | ✅ |
| PPF | none | `.ppf` | ✅ | ✅ |
| PAT | `ffp`, `fireflower` | `.pat`, `.ffp` | ✅ | ⚠️ ⁴ |
| EBP | none | `.ebp` | ✅ | ✅ |
| BDF/BSDIFF40 | `bdf`, `bsdiff`, `bsdiff40` | `.bdf`, `.bsdiff`, `.bsdiff40` | ✅ | ✅ |
| BSP | `bspatch` | `.bsp`, `.bspatch` | ✅ | ❌ |
| MOD | `pmsr` | `.mod`, `.pmsr` | ✅ | ⚠️ ³ |
| DLDI | none | `.dldi` | ✅ | ⚠️ ⁴ |
| DPS | none | `.dps` | ✅ | ⚠️ ⁴ |
| DCP | none | `.dcp` | ⚠️ ² | ❌ |

> ¹ Most single-file HDiffPatch patches (`.hdiff`, `.hpatchz`) work. Specifically, single-file `HDIFF13` and `HDIFFSF20` patches with raw, zstd, zlib, bz2, lzma, or lzma2 data are supported. Directory patches (`HDIFF19`), windowed patches (`HDIFFW26`), `ENDSLEY/BSDIFF43`, and patches compressed with lz4, brotli, lzham, tuz, or 7zXZ fail with an unsupported-operation error (exit code 2) instead of a corrupt-patch error.
>
> ² DCP requires a Dreamcast disc and must be applied alone. The CLI takes a `.cue` or `.gdi` input; browser Apply also takes a GD-ROM CHD or an archive of the disc. Byte-level patch flags and checksum checks do not apply to this filesystem rebuild.
>
> ³ MOD patches target Paper Mario (USA) v1.0: 41,943,040 bytes, CRC32 `A7F5CD7E`. Browser Create in **Modified ROM** mode and the CLI format recommendation offer MOD only for that Original and only when the Modified ROM is not smaller. The combined patch in Create's **Patches & cheats** mode and Apply's **Combined patch** do not list MOD. CLI `patch create --format mod` accepts another Original with a warning. A MOD patch made from another Original applies in the CLI only with `--ignore-checksum-validation`.
>
> ⁴ The native CLI creates this format. Browser Create does not offer it. Browser Apply supports it.

PPF, EBP, MOD, and IPS32 cannot encode a target smaller than the Original. Browser Create hides PPF, EBP, and MOD for smaller targets (IPS32 is CLI-only). CLI `patch create` and `patch create --plan` reject or omit all four.

BSP scripts with nonempty menus fail during apply or validation in the browser and CLI. Interactive choices are unsupported; no branch is selected automatically. Scripts without menus and empty menus remain supported.

Messages a BSP script prints appear as warnings in the apply report, numbered in print order, up to 64 of them. When the script fails, they are appended to the error message.

Other apply behavior by format:

- **RUP:** A patch with several file entries applies them in order. After the first matching entry, each later entry whose source MD5 matches the previous output applies too; the report reads `chained N file entries`. Undo walks the entries in reverse.
- **APSGBA:** A block checksum that covers only the bytes present in a block cut short by the end of the file is accepted, as older ROM Weaver versions wrote it.
- **PAT:** A line that looks like a record but is damaged, such as one with a bad offset, is skipped and listed by line number in a warning. Titles and other text lines are ignored.
- **IPS32 and EBP:** Bytes after the IPS32 end marker are ignored with a warning. EBP metadata that is not a JSON object of strings is ignored with a warning; the records still apply.
- **PPF2:** The check of the source size against the size stored in the patch is skipped by `--ignore-checksum-validation`.
- **MOD:** A Yay0-compressed `.mod` file is decompressed before it is read.
- **DPS:** A patch flagged as unstable applies with a warning.

NINJA1 headers can be detected but not applied. PDS is unsupported.

## Container and compression formats

For everyday extract, convert, and compress steps, see [Extract, convert, and compress archives](../how-to/work-with-archives.md). The CLI reference lists [what `convert` writes from each input](cli.md#convert).

| Format | Aliases | Extensions | Probe | Extract | Create |
| --- | --- | --- | :---: | :---: | :---: |
| ZIP | none | `.zip` | ✅ | ✅ | ✅ |
| ZIPX | none | `.zipx` | ✅ | ✅ | ❌ |
| 7z | `7zip` | `.7z` | ✅ | ✅ | ✅ |
| RAR | none | `.rar` | ✅ | ✅ | ❌ |
| TAR | none | `.tar` | ✅ | ✅ | ❌ |
| TAR.GZ | `tgz` | `.tar.gz`, `.tgz` | ✅ | ✅ | ❌ |
| TAR.BZ2 | `tbz2` | `.tar.bz2`, `.tbz2` | ✅ | ✅ | ❌ |
| TAR.XZ | `txz` | `.tar.xz`, `.txz` | ✅ | ✅ | ❌ |
| Gzip | `gzip` | `.gz` | ✅ | ✅ | ❌ |
| Bzip2 | `bzip2` | `.bz2` | ✅ | ✅ | ❌ |
| XZ | `lzma`, `lzma2` | `.xz` | ✅ | ✅ | ❌ |
| Zstandard | `zstd`, `zstandard` | `.zst` | ✅ | ✅ | ❌ |
| LZ4 frame | none | `.lz4` | ✅ | ✅ | ❌ |
| ECM | none | `.ecm` | ✅ | ✅ ⁶ | ❌ |
| CSO | `ciso` | `.cso`, `.ciso` | ✅ | ✅ ³ | ✅ ⁸ |
| ZSO | `ziso` | `.zso` | ✅ | ✅ | ✅ ⁸ |
| PBP | none | `.pbp` | ✅ | ✅ | ✅ |
| CHD | `chd-cd`, `chd-gd`, `chd-dvd`, `chd-raw`, `chd-hd`, `chd-av`, `chd-ld` | `.chd` | ✅ | ✅ ² | ✅ ² |
| GameCube CISO | `gc-ciso` | `.ciso` | ✅ | ✅ ⁵ | ❌ |
| GCZ | none | `.gcz` | ✅ | ✅ | ❌ |
| WIA | none | `.wia` | ✅ | ✅ | ❌ |
| TGC | none | `.tgc` | ✅ | ✅ | ❌ |
| NFS | none | `.nfs` | ✅ | ✅ | ❌ |
| WBFS | none | `.wbfs` | ✅ | ✅ ⁴ | ✅ ⁴ |
| RVZ | none | `.rvz` | ✅ | ✅ | ✅ |
| Z3DS | `3ds` | `.z3ds`, `.zcci`, `.zcxi`, `.zcia`, `.z3dsx` | ✅ | ✅ | ✅ |
| CIA | none | `.cia` | ❌ | ⚠️ ⁷ | ❌ |
| XISO | none | `.xiso`, `.xiso.iso` | ❌ | ⚠️ ¹ | ✅ ¹ |

Contents decide the format of a gzip, bzip2, or XZ file whose name matches none. It is read as a compressed TAR when it starts with a valid `ustar` header.

> ¹ XISO extraction rebuilds the Xbox disc filesystem (XDVDFS) as a normalized ISO. Detailed `probe` reports are not supported. `compress` writes an XISO from one Xbox disc image (either a full dump with its non-game video partition or an existing XISO) by rebuilding the files into a new XDVDFS filesystem, which drops the video partition and unused padding. The run warns you to keep the original.
>
> It takes no codec or level. For a disc inside an archive or another container, use [`convert`](cli.md#convert). `trim` writes an XISO too. `patch apply` rebuilds an `.xiso` output the same way unless you pass `--no-compress`. An XISO is not accepted as CHD input: `compress --format chd` and the browser **Compress files** and **Trim ROM** pages reject or omit CHD for it, and the browser does not offer XISO from **Compress files**.
>
> ² The native CLI reads and writes differential CHDs with `--parent` on `probe`, `extract`, `convert`, `verify`, and `compress`. See [the CLI reference](cli.md#reaching-inside-archives). The browser does not offer them. `extract --split-bin` applies to CHDs that hold a CD ([details](cli.md#reaching-inside-archives)). Browser procedure: [merge or split BIN/CUE disc images](../how-to/merge-bin-cue-browser.md).
>
> ³ CSO v1 (raw-deflate blocks) and v2 PSP disc images extract, including `maxcso --format=cso2` output (deflate, bare LZ4 from `--only-lz4`, and uncompressed blocks) and the `ciso` library's length-prefixed LZ4 layout. As in maxcso, a v2 uncompressed block whose stored length reaches the block size is read as raw data (unless its compressed-layout bit is also set), and a short final block is padded to block size and then truncated. Support for maxcso output is tested against images generated to maxcso's documented layout, not against output from a maxcso build. GameCube `.ciso` files share the extension but use a different layout; they are detected from the header and read as GameCube CISO (see ⁵), not as CSO.
>
> ⁴ WBFS holds one Wii disc per file. The native CLI creates `.wbfs` from one Wii disc (`.iso`, `.rvz`, `.wia`, `.gcz`, `.wbfs`, `.ciso`, or `.nfs`), omitting unused zero and random padding ("Wii junk") 2 MiB blocks while keeping blocks in a partition's file table (FST) or system area. The output is uncompressed, takes no `--codec` or `--level`, and splits at 4 GiB minus 32 KiB (`4,294,934,528` bytes) into `.wbfs`, `.wbf1`, `.wbf2`, ... so each part fits FAT32. GameCube discs and non-Wii inputs are refused. The browser reads WBFS but does not offer it as an output.
>
> The native CLI reads split sets written for FAT32 (`.wbfs` plus `.wbf1`, `.wbf2`, ...) when every part sits beside the first, and rejects a set with a missing part as an invalid file size. Whole WBFS drive images that hold several games are not supported and fail with "Only single WBFS discs are supported". Discs over 4 GiB are read with 64-bit offsets.
>
> `compress` to RVZ or WBFS reads every part from the first. ZIP and 7z store only the files passed as `--input`, so `compress` to them fails unless every part (`.wbfs`, `.wbf1`, ...) is passed. CHD and z3ds take one input, so they refuse a split set.
>
> Browser **Extract files** reads a split set when every part is added in the same selection or drop; other browser workflows take a single `.wbfs` file. In the browser, ZIP and 7z refuse a split set that is missing parts, the same way the CLI does. The check also compares the parts' total size with the size the WBFS header declares, since the browser only has the files it was handed. A complete set archives, and extracting that archive writes the ISO. CHD and z3ds in the browser take a single file, so they cannot be given a split set.
>
> The browser does not check free storage before writing a disc, and extraction does not request persistent storage, so a large extraction (such as a dual-layer Wii disc over 4 GiB) that exceeds the browser's storage quota fails with a write error.
>
> `probe` reports the platform, disc format, container entry, game ID, and title, plus each Wii partition's kind and data size. A title that is not valid UTF-8, such as a Shift-JIS title on a Japanese disc, is left out. Browser procedures: [decompress WBFS, GCZ, WIA, or CISO to ISO](../how-to/convert-wbfs-to-iso-browser.md) and [compress ISO to RVZ](../how-to/convert-to-rvz-browser.md).
>
> ⁵ GameCube CISO shares the `CISO` magic and `.ciso` extension with PSP CSO. The value at bytes 4..8 separates them: 24 (any version) or 0 (v1 and earlier) is PSP CSO, a non-zero multiple of 32 KiB is the GameCube block size. GameCube CISO is extract-only, decoded by the same disc reader as GCZ and WBFS; extract writes an ISO, which `compress` accepts for RVZ, ZIP, or 7z. Creating `.ciso` is not supported. Browser procedure: [decompress WBFS, GCZ, WIA, or CISO to ISO](../how-to/convert-wbfs-to-iso-browser.md).
>
> ⁶ Turns `.ecm` CD images (usually `.bin.ecm`) back into a normal `.bin` disc image by restoring error-correction data, matching `unecm` output byte for byte; creating `.ecm` is not supported. Extract rebuilds the sync, mode byte, EDC, and ECC of mode 1 sectors, the first subheader copy, EDC, and ECC of mode 2 form 1 sectors, and the first subheader copy and EDC of mode 2 form 2 sectors (writing mode 2 sectors as 2336-byte sectors without sync and header, as `unecm` does). Extract fails when the decoded data does not match the checksum stored in the file; other commands read the image inside a `.ecm` directly. Browser procedure: [decode ECM to BIN](../how-to/convert-ecm-to-bin-browser.md).
>
> ⁷ The CLI `extract` and `convert` commands write a decrypted CIA as a CCI cartridge image. The browser **Convert files** page does the same. See [CIA to CCI](#cia-to-cci). Browser **Extract files** does not take a `.cia`; it offers to open the file in **Convert files**. `probe`, `checksum`, `compress`, and patching read the `.cia` file itself.
>
> ⁸ The CLI and the browser read and create CSO and ZSO. See [CSO and ZSO output](#cso-and-zso-output). Browser procedure: [decompress CSO or ZSO to ISO](../how-to/convert-cso-to-iso-browser.md).

Archive member names keep their exact Unicode spelling. A name that is not valid UTF-8 and carries no charset marker, as in older ZIP and tar files, is decoded as Shift-JIS when it reads as Japanese text, otherwise as CP437 for ZIP, RAR, CAB, and LHA and as Windows-1252 for tar and other Unix formats. For ZIP and tar, the result does not depend on the platform, locale, or code page. RAR5 stores names as UTF-8 and always reads them that way, so a RAR5 member name that is not valid UTF-8 is rejected as invalid data, except for a skipped link, whose name is only logged.

**Compress files** offers **CHD** for CD, DVD, and Dreamcast disc images, and **RVZ** for GameCube and Wii discs. The engine inspects disc headers and sector structure rather than trusting file extensions alone, and falls back to **ZIP** and **7z** if a disc sheet is incomplete or ambiguous. A/V CHD creation needs the native CLI.

How **CHD** and **RVZ** are chosen:

- **CLI `compress`:** Recognized disk headers take precedence for `.bin` or extensionless files. CD CHD requires a whole number of 2352-byte sectors with a CD sync header or an ISO9660 descriptor at sector 16, or at most 450,000 2048-byte sectors with an ISO9660 descriptor and no UDF descriptor. DVD CHD is used for 2048-byte sector images with a UDF `NSR02`/`NSR03` descriptor in sectors 16–31, `.iso` files with a UDF descriptor at any size, or ISO9660 images over 450,000 sectors. `chav` streams use A/V CHD; other inputs use raw CHD.
- **Browser Compress files (CHD):** Offered for one `.cue` or `.gdi` sheet whose referenced tracks are all present (with no extra unreferenced files or duplicate track base names), one `.iso` with a whole number of 2048- or 2352-byte sectors, or one `.bin` that passes the optical content check above (a cartridge `.bin` without optical evidence gets only ZIP and 7z). A `.gdi` becomes a GD-ROM CHD; a `.cue` becomes a GD-ROM CHD when a sibling `.gdi`, density markers, or an ISO9660 root using GD-ROM's LBA 45000 offset identifies it (a Dreamcast platform header alone does not), and a CD CHD otherwise; an `.iso` becomes a CD CHD up to 450,000 2048-byte sectors (~921 MB) or a DVD CHD above that or with a UDF descriptor. A second sheet, missing/extra track, or duplicate track name leaves only ZIP and 7z.
- **Browser Compress files (RVZ):** Offered for a single `.gcm` by extension, and for a single `.iso` or `.bin` (or a `.wbfs` opened as an archive) when the disc probe identifies a GameCube or Wii disc. The probe reads every `.iso` (including trimmed ones), and reads `.bin` when its size is a whole number of sectors.
- **Browser Apply and Weave defaults:** A `.bin` output defaults to CHD only when it passes the optical content check above or is named by a supplied `.cue`/`.gdi` (otherwise it keeps its extension). Choosing CHD explicitly accepts raw and hard-disk inputs (valid disk headers override CD signatures, even inside archives) and uses the DVD codec setting.

### WIA and RVZ payload integrity

Wii disc data errors produce a warning while extraction still finishes with the decoded ISO, whereas corrupt file headers or partition tables stop extraction with an error. Note that GameCube discs and uncompressed Wii areas have no built-in data checksums, so silent corruption there cannot be detected.

WIA and RVZ files store SHA-1 checksums for the file header, disc header, and partition table; opening the file checks these and stops on any mismatch, decoder error, or invalid table bound. Raw-data and group tables store offsets and sizes without separate payload hashes.

For Wii partitions, extraction verifies Wii disc block integrity hashes (`H0`, `H1`, `H2`, and `H3`) on real sectors (synthesized tail sectors have no mastered hashes), rebuilding sector hashes and comparing against the original `H3` table directly without parsing the Wii boot loader (apploader), main executable (DOL), or filesystem metadata. Optional NKit image digests (CRC32 and XXH64 when stored, otherwise MD5 and SHA-1) are checked as bytes are written. Note that `Purge` compression is unsupported and fails when opening the image.

Wii `H0`–`H3` or NKit mismatches emit a warning while writing the decoded ISO as-is and exiting with status 0:

```text
wia partition 0 hash mismatch: first group 0, sector 0: Invalid H3 hash! (group 0); 4 hashes in 4 sectors across 1 groups; ISO extracted as-is; source-disc errors and payload corruption cannot be distinguished (output `disc.iso`)
```

RVZ summaries use the `rvz` prefix, and NKit mismatches emit:

```text
wia NKit SHA-1 checksum mismatch; ISO extracted as-is; source-disc errors and payload corruption cannot be distinguished (output `disc.iso`)
```

Warnings appear on stderr as `warning:` lines in human-readable output and in `details.warnings` (plus a top-level `warnings` array in JSON) for explicit extraction, automatic extraction, and nested archives. Hash mismatches cannot tell source-disc errors apart from payload corruption, so exit status 0 alone does not guarantee an error-free disc. Verification runs during the single output copy; errors found mid-copy remove any partial ISO (and with `--force`, delete any pre-existing file at that path), while valid-file bytes stay unchanged.

Because GameCube data and raw Wii regions lack default payload checksums, uncompressed (`none`) and raw LZMA/LZMA2 payloads can decode after a bit flip with exit status 0 and no warning when no NKit digest covers them. Commands with `--no-extract`, such as `checksum --no-extract`, read the raw WIA or RVZ container directly and bypass ISO extraction and its warnings.

### CSO and ZSO output

CSO and ZSO hold one disc image with 2048-byte sectors, such as a PSP or PlayStation 2 `.iso`. PPSSPP and PCSX2 read CSO; PCSX2 and Open PS2 Loader read ZSO. `compress` accepts one file whose size is a whole number of 2048-byte sectors and refuses a raw 2352-byte CD track. [`convert`](cli.md#convert) also takes a CUE or BIN with one data track and writes its user data. Both the CLI and browser (**Compress files** and **Convert files**) read and create CSO and ZSO.

| Property | CSO | ZSO |
| --- | --- | --- |
| Magic and version | `CISO`, version 1 | `ZISO`, version 1 |
| Codec | `deflate`, levels 0 to 9 | `lz4`, levels 1 to 12 |
| Default level | 9 | 12 |
| Block size | 2048 bytes; 16,384 bytes for an image of 2 GiB or more | 2048 bytes at every size |
| Index alignment | 1 byte while an image of uncompressed blocks would end below 2 GiB, then doubled as often as the 31-bit block positions need | Same as CSO |

The layout follows [maxcso](https://github.com/unknownbrackets/maxcso), which uses the same header, alignment, and CSO block sizes. ZSO differs from it at 2 GiB: maxcso changes to 16,384-byte blocks, which Open PS2 Loader does not read.

A block is stored uncompressed when compression and alignment padding would not make it smaller. A last block shorter than the block size is padded with zeros. ROM Weaver compresses each block once, so its files can be larger than maxcso files made with several compressors. The bytes do not depend on `--threads`. CSO version 2 and custom block sizes are not written.

The output is tested against a decoder written from the layout maxcso documents. It is not tested against a maxcso build, PPSSPP, or a console.

### Z3DS filename variants

The browser's Z3DS output option selects the compressed extension from the source filename. Each subtype stores one Nintendo 3DS file.

| Source extension | Compressed extension | Extracted extension |
| --- | --- | --- |
| `.3ds`, `.cci` | `.zcci` | `.cci` |
| `.cxi`, `.app` | `.zcxi` | `.cxi` |
| `.cia` | `.zcia` | `.cia` |
| `.3dsx` | `.z3dsx` | `.3dsx` |

A `.3ds` compresses to `.zcci`. The reason is that Azahar 2127.1.1 leaves `.z3ds` out of its game list and **Load File** dialog. A cartridge image named `.z3ds` works in Azahar once renamed to `.zcci`.

When `patch apply` names its own output, it names a `.3ds` source by its content so that it extracts under its own type: `.zcci` for a cartridge image, `.zcxi` for NCCH, `.zcia` for CIA, and `.z3dsx` for 3DSX. The browser app picks the extension from the filename alone.

`.z3ds` files still extract. The payload signature determines the extracted extension:

- `NCSD` (3DS cartridge image) becomes `.cci`.
- `NCCH` (single 3DS game partition) becomes `.cxi`.
- `CIA` becomes `.cia`.
- `3DSX` becomes `.3dsx`.
- An unrecognized payload becomes `.3ds`.

Compression writes the payload type into the Z3DS header as `NCSD`, `NCCH`, `CIA\0`, or `3DSX`, as Azahar does, recognizing `NCSD` and `NCCH` at byte offset `0x100` and a CIA by its `0x2020`-byte header size. A `.z3ds` written by an earlier ROM Weaver release stored the payload's first four bytes instead, so only its CIA payloads still extract as `.cia`; NCSD and NCCH payloads extract as `.3ds`.

Z3DS compression accepts an input only when it has `NCSD` or `NCCH` at offset `0x100`, or at offset 0 has the `NCSD`, `NCCH`, `CIA\0`, or `3DSX` magic or the CIA header size `0x2020`. Any other input fails with the `container.not_3ds` error before anything is written, whether it comes from `compress`, `patch apply`, or `patch undo` with a Z3DS output; a dry run reports the same error for a plain input file, while an archive or disc input is checked only when the real run resolves it. Z3DS compression and extraction preserve the payload bytes. They do not decrypt files or convert between cartridge images, CIA packages, and homebrew executables. [A CIA converts to a CCI separately](#cia-to-cci).

Browser procedures: [compress Nintendo 3DS files](../how-to/convert-to-z3ds-browser.md) and [extract Z3DS files](../how-to/extract-z3ds-browser.md).

### CIA to CCI

The CLI `extract` and [`convert`](cli.md#convert) commands, and the browser **Convert files** page, turn one `.cia` into one `.cci`. The conversion copies each NCCH game partition unchanged and writes a new NCSD cartridge header.

| Input | Result |
| --- | --- |
| Decrypted game, demo, download play child, or homebrew | Converts. Contents 0 to 7 become the partitions with the same number. |
| CIA with a content encrypted by its title key, or with an encrypted NCCH partition | Fails with `cia.encrypted`. ROM Weaver ships no console keys. |
| Update, downloadable content, DSi title, or system title | Fails with `cia.unsupported_title`. |
| Truncated or malformed file | Fails. No output is left behind. |
| Content whose bytes do not match its SHA-256 in the title metadata | Converts with a warning. Some decryption tools keep the old hash. |

The new header has no signature. It declares the smallest game card that fits, from 128 MiB to 8 GiB, and ends right after the last partition. It always marks the image as a standard Card1 cartridge, which stores save data outside the ROM image.

A `.cia` inside an archive, or one restored from `.zcia`, stays a `.cia`. To get a CCI, run [`convert`](cli.md#convert) on the archive with a `.cci` output.

Browser procedure: [convert CIA to CCI](../how-to/convert-cia-to-cci-browser.md). Terminal procedure: [Convert a 3DS CIA to CCI](../how-to/work-with-archives.md#convert-a-3ds-cia-to-cci).

## Create-time codecs

| Output | Supported `--codec` values |
| --- | --- |
| ZIP | `store`, `deflate`, `zstd` |
| 7z | `lzma2` |
| RVZ | `zstd` |
| Z3DS | `zstd` |
| CSO | `deflate` |
| ZSO | `lz4` |
| PBP | `deflate` |
| CHD | `store`, `zlib`, `zstd`, `lzma`, `huff`, `flac`, `cdlz`, `cdzl`, `cdzs`, `cdfl`, `avhuff` |

`huffman` aliases `huff`; `avhu` aliases `avhuff`. CHD accepts repeated codec options for MAME-style codec lists.

Compression levels use these codec-aware profiles:

- `min`
- `very-low`
- `low`
- `medium`
- `high`
- `very-high`
- `max`

An explicit `codec:level` value overrides the global profile.

## Checksum support

Supported algorithms are `crc32`, `md5`, `sha1`, `sha256`, `blake3`, `crc32c`, `crc16`, and `adler32`.

The `checksum` command also accepts `--algo ra`, the [RetroAchievements](https://retroachievements.org) hash. No other command accepts it. The browser **Checksum file** page lists it as **RA**. Browser procedure: [calculate and compare a RetroAchievements hash](../how-to/retroachievements-hash-browser.md).

The RA hash depends on the detected console and is never included by default, though `checksum` adds an `ra_hash` field for any file input whose platform has a rule (omitting it when `--start` or `--length` is set, for streamed inputs unless `--algo ra` is requested, and for streamed disc images because disc hashing needs a seekable file).

How ROM Weaver reads and hashes ROMs for RetroAchievements:

- **Cartridge images (non-DS):** File inputs up to 64 MiB are hashed in memory; larger cartridge rules read only the first 64 MiB and strip any copier or format header before hashing (covering bytes from the end of the header up to 64 MiB).
- **Nintendo DS:** File inputs are hashed by offset reads with no size cap; streamed inputs skip DS images over 512 MiB.
- **Headerless cartridge fallback:** `identify` can also hash a headerless cartridge image on disk when every database match names the same platform, adding a warning that the platform came from the database rather than the file (skipped for archives and streamed payloads).

Checksums can target source bytes, selected container payloads, or byte ranges (`--start`/`--length`). Known header and byte-order compatibility transforms appear as `checksum_variants` (checksums calculated with and without copier headers, repaired headers, or swapped Nintendo 64 byte orders). `--no-trim-fix` disables automatic trim-boundary variants (checksums with or without unused trailing padding).

## Trim support

Trimming removes unused empty padding at the end of a supported cartridge ROM (or rebuilds an Xbox disc without padding) to shrink the file; `--revert` puts cartridge padding back.

`trim` supports:

- NDS-family ROMs (`.nds`, `.dsi`, `.srl`)
- GBA ROMs (`.gba`)
- 3DS images (`.3ds`, `.cci`, `.cxi`) with validated cartridge (`NCSD`) or game-partition (`NCCH`) data bounds, including inside `.z3ds`, `.zcci`, `.zcxi`, ZIP, and 7z; CIA and 3DSX files have no cartridge padding and are not trimmed
- XISO images (`.xiso`, `.xiso.iso`, and probed Xbox disc filesystem (`XDVDFS`) `.iso` files)

GameCube and Wii discs are not trim inputs. They are detected by content in any supported disc container (`.iso`, `.gcm`, `.rvz`, `.wbfs`, `.wia`, `.gcz`, `.ciso`, `.tgc`, `.nfs`); other non-XISO `.iso` files (for example PS2 images) are skipped as unsupported. A lone disc, or a lone archive holding only discs, given to `trim` fails with a validation error that names the input and points to `rom-weaver compress`, which writes RVZ. In a folder or multi-file run a disc is counted in `skipped_unsupported` and also in `skipped_gamecube_wii`, discs inside archives are never decoded, and the report carries a warning that points to `compress`.

A single XISO trim reports `output_format` (`"xiso"`, or the container's name when it is packed into a `.zip` or `.7z`). Batches, in-place archive repacks, and the other trim kinds report neither field.

`--in-place` rewrites the source file; `--output` or `--extension` write the trimmed copy elsewhere instead, and `-n`/`--dry-run` reports what would change without writing anything. For an archive, `--in-place` repacks it; see [Trim a ROM from the CLI](../how-to/cli-trim.md).

A `--output` or `--extension` name that ends in a container extension packs the trimmed file inside it: `.zip` and `.7z` for every input, `.z3ds` for 3DS (`.zcci` is accepted for a cartridge image (NCSD) and `.zcxi` for an NCCH image, while `.zcia`, `.z3dsx`, and a descriptor that does not match the file's payload are rejected), and `.xiso` and `.xiso.iso` for XISO (the rebuilt XISO itself). Any other container extension is rejected with nothing written. A `.chd` output for an XISO is rejected with nothing written, and so is `compress --format chd` on an XISO: CHD is never offered for Xbox images. See [Trim](cli.md#trim) for each output name.

`--revert` pads a trimmed file back out, and works for NDS, GBA, and 3DS. XISO trimming does not support this operation. It also answers to `--untrim` and `--restore`.

`--revert-marker` (also `--reversible`) records the original length and one padding byte in a footer for NDS-family, GBA, and 3DS ROMs. XISO rejects this option and cannot be reverted, even when a footer is present. Exact restoration requires unchanged retained data and uniformly padded removed bytes. The fill byte is recorded before trimming, including in-place operations. See the [footer format and limits](../development/trim-revert-footer.md).

## Header detection and repair

Probe, checksum, and patch apply recognize extra cartridge backup headers (copier headers) and format headers for A78, LNX, NES/FDS, SNES copier and SMC variants, PCE copier formats, Game Boy/GBA, Mega Drive, SMS/Game Gear, all N64 byte orders, NDS, Neo Geo Pocket, and MSX.

`patch apply --repair-checksum` repairs internal ROM checksums and compatibility header fields for SNES, NES, Game Boy/GBA, Mega Drive, SMS/Game Gear, N64, Atari 7800/Lynx, PCE/TurboGrafx-16, Virtual Boy, MSX, and NDS. It validates without rewriting FDS, Neo Geo Pocket, Atari Jaguar, ColecoVision, Watara Supervision, or Intellivision headers. On PCE/TurboGrafx-16, repair removes the 512-byte copier header.

System-specific repair rules:

- **SNES:** Reads the internal header at HiROM (`0xFFC0`), switching to LoROM (`0x7FC0`) only when it has stronger evidence (valid map mode byte, ROM size byte, and checksum + complement equal to `0xFFFF`, plus a printable title or all three checks together), and to ExHiROM (`0x40FFC0`) past 4 MiB when it matches two or more checks without being outscored. Satellaview `.bs` dumps are left unchanged.
- **NES:** Standard `iNES` headers with leftover text across bytes 7–15 (such as `DiskDude!`) are cleared from byte 7; other iNES headers clear only from byte 11 to preserve the upper mapper number in byte 7. NES 2.0 headers are left unchanged.
- **N64:** ROMs using security boot chips (`CIC`) 6103, 6105, or 6106 are left unchanged with a notice.
- **Cross-system safety:** Never writes SNES or MSX values into a ROM identified as another system, and never writes a Mega Drive checksum into a disc image such as Sega CD.


For format specifications and upstream implementations, see [`references.md`](../development/references.md).

## Browser emulator support

The Emulator page supports these platforms:

- Atari 2600
- Atari 7800
- Atari Lynx
- Bandai WonderSwan and WonderSwan Color
- NEC PC Engine, TurboGrafx-16, and SuperGrafx
- Nintendo Entertainment System
- Nintendo Famicom Disk System (runs with the bundled [FreeDiskSysROM](https://github.com/rom-weaver/FreeDiskSysROM) BIOS)
- Nintendo Game Boy
- Nintendo Game Boy Color
- Nintendo Game Boy Advance
- Nintendo Virtual Boy
- Nintendo 3DS (beta; Azahar 2127.1.1 core rebuilt for EmulatorJS from [rom-weaver/azahar](https://github.com/rom-weaver/azahar); needs a decrypted ROM). The player reads `.zcci`, `.zcxi`, and `.z3dsx` files compressed. A `.cia` or `.zcia` is an install package and cannot be played.
- Nintendo GameCube (runs with the self-hosted [Dolphin](https://github.com/rom-weaver/dolphin) core and its bundled system files)
- Nintendo 64
- Nintendo DS
- Super Nintendo Entertainment System
- Sega Game Gear
- Sega Master System
- Sega Mega Drive or Genesis
- Sega 32X
- Sega Saturn (runs with the bundled [SaturnOpenBios](https://github.com/rom-weaver/saturn-open-bios) BIOS)
- SNK Neo Geo Pocket and Neo Geo Pocket Color
- Sony PlayStation
- Sony PlayStation 2 (beta; runs with the bundled [OpenPS2BIOS](https://github.com/rom-weaver/OpenPS2BIOS) BIOS; no save states)
- Sony PSP

**Wii (beta).** A Wii disc in any of the GameCube disc formats below runs on the Dolphin core. The on-screen controls are an upright Wii Remote, with no pointer, Nunchuk, or Classic Controller. Saves cannot be loaded or imported. No Wii game has been tested yet.

**GameCube.** The Dolphin core accepts `.iso`, `.gcm`, `.dol`, and compressed `.rvz`, `.wia`, `.gcz`, and `.ciso` discs (streaming 1 MiB pieces on demand without unpacking the whole disc into memory). GameCube discs skip the whole-disc SHA-1 and need WebGL 2 plus a browser tab that supports threaded WebAssembly. When the core cannot boot a disc, the Apply boot check reports the error under **Blank or crashed** (with a 45-second timeout instead of 15 seconds). Homebrew and one commercial game have been tested; other commercial games may not run.

**PlayStation 1 and PSP (`.pbp`).** A PlayStation 1 PBP opens like a disc archive: single-disc PBPs extract to `<name>.cue` and `<name>.bin`, and multi-disc PBPs extract as `<name>.disc01.cue` / `<name>.disc01.bin`, `<name>.disc02.cue`, and so on. Browser procedure: [extract a PS1 EBOOT.PBP](../how-to/extract-pbp-browser.md). On the Emulator page, ROM Weaver extracts and bundles up to 5 discs into an M3U playlist ZIP so you can switch discs in the emulator menu, though large multi-disc games can exceed browser storage or memory.

`compress --format pbp`, browser **Compress files**, and browser **Convert files** create PlayStation 1 PBPs from 1 to 5 Mode 2/2352 `.cue` disc sets (or a single raw PlayStation 1 Mode 2/2352 `.bin`), keeping CD audio tracks (**Compress files**, **Convert files**, **Apply Patches**, and **PPF undo** offer PBP for matching PS1 discs, while Mode 1/2352 `.cue`, `.gdi`, and Dreamcast discs fail with `disc.not_ps1`). A PSP PBP stays untouched and is passed straight to the PSP core without extracting its `DATA.PSAR` contents.

**CHD and multi-track discs.** The Emulator page passes PlayStation, PlayStation 2, and Mega Drive/Genesis `.chd` files directly to the core without unpacking them (PS2 CHDs stay packed inside ZIP/7z too), while other `.chd` files (including Saturn) are unpacked first. Multi-track PlayStation or Saturn discs are sent as a `.zip` containing the cue sheet and track files so CD audio works, and single-track `MODE1/2048` or `MODE2/2048` `.bin` discs are passed as `.iso`.

### Technical details for GameCube and PBP files

- **GameCube runtime requirements:** Dolphin needs `dolphin-sys.zip` (served from ROM Weaver's own origin and unpacked before start) and a cross-origin isolated page (`SharedArrayBuffer`); without isolation, loading a ROM fails with `"requires SharedArrayBuffer and cross-origin isolation"`. The core is GPL-2.0-or-later ([core notice](https://rom-weaver.com/emulatorjs/NOTICE), [About](../legal/about.md)).
- **PBP boot verification:** Verified on Linux headless Chromium with legal homebrew single-disc and two-disc PS1 PBPs (including core disc switching) and an empty-`DATA.PSAR` PSP `EBOOT.PBP` ([verification notes](../development/emulator-pbp-verification.md)); commercial multi-disc games and in-game disc-swap prompts are unverified.
- **PS1 PBP audio and block sizing:** Audio beyond the ISO volume is kept when the TOC describes audio, track 1 starts at `00:00:00`, and the leadout fits the ISO volume and validated index table (PSXPackager's full-BIN leadout convention); other layouts use the ISO volume. Populated blocks must cover the disc extent (surplus blocks warn and are ignored; the final block may be short or padded). `checksum` and `identify` require `--select <name>.bin` (or `<name>.discNN.bin` for multi-disc). Single-disc PBPs share [their save ID](#browser-save-ids) with BIN and CHD; multi-disc PBPs use the full PBP SHA-1 and retain the inner PBP identity across outer archives.
- **PSP PBP container checks:** Accepted layouts are an empty `DATA.PSAR`, `DATA.PSAR` starting with `NPUMDIMG` (at least its 256-byte header), or a nonempty `DATA.PSAR` paired with a `DATA.PSP` executable having a 52-byte ELF32 little-endian version-1 MIPS header (machine 8, version 1, header size 52) or `~PSP` with at least its 336-byte PRX header. All eight section offsets must be nondecreasing, start at or after byte 40, and stay within the file. `PSISOIMG0000` and `PSTITLEIMG000000` prefixes take precedence as PS1 discs; unknown versions, truncated `NPUMDIMG` headers, or unrecognized PSAR data are rejected. `probe` identifies the layout while direct `extract` leaves PSP PBPs intact; `checksum`, `identify`, loading into workflows, and nested archives keep them byte-identical. Format references: [PBP format specification](https://www.psdevwiki.com/ps3/PBP), [PPSSPP PBP reader](https://github.com/hrydgard/ppsspp/blob/master/Core/ELF/PBPReader.h), [loader](https://github.com/hrydgard/ppsspp/blob/master/Core/Loaders.cpp), [NPUMDIMG reader](https://github.com/hrydgard/ppsspp/blob/master/Core/FileSystems/BlockDevices.cpp), and [PRX header](https://github.com/hrydgard/ppsspp/blob/master/Core/ELF/PrxDecrypter.h).
- **Emulator extension mapping:** Disc images keep their real extension (`.iso`, `.cue`, `.img`, `.mds`, `.mdf`, `.ccd`, `.gdi`, `.toc`, `.cso`, `.pbp`, `.m3u`, `.zip`, and `.bin` on PlayStation/Saturn); for Saturn `.bin`, `.img`, and `.mdf`, EmulatorJS synthesizes a raw 2352-byte track cue sheet.

### Browser save IDs

The Emulator page stores a save under a 40-digit ID, not under the file name. For most games it is the SHA-1 of the ROM. An archive does not change it, because the page hashes the ROM inside. These games have an ID that several formats share:

| System | Formats that share a save | What the ID covers |
| ------ | ------------------------- | ------------------ |
| PlayStation, Saturn | Track 1 BIN, one BIN of all tracks, CHD with compressed hunks, single-disc PBP, and an archive of any of these | Every whole 8-sector hunk of the first track, up to the end of its ISO volume. Audio tracks are not covered. |
| GameCube | ISO, GCM, RVZ, WIA, GCZ, CISO, and an ISO in an archive | The disc header, the main executable, the file table, and 8 evenly spaced 128 KiB pieces of the file data. |
| PSP | ISO, CSO, and CHD | The SHA-1 of the ISO. |
| Nintendo 3DS | CCI or `.3ds` and its `.zcci` or `.z3ds`; CXI and its `.zcxi`; 3DSX and its `.z3dsx` | The SHA-1 of the uncompressed file. |
| PlayStation 2 | Every game | None. All games share one memory card. |

A patch gives a disc another ID when it changes a covered byte. A GameCube patch that keeps the executable and the file table, and changes only file data between the pieces, shares the original's save.

These files keep an ID of their own, so another format does not find their save:

- A CHD without compression, a CHD of version 4 or older, a CHD that needs a parent, and a CHD with stored subcode or an unusual hunk size.
- An image with 2048-byte sectors, such as an ISO of a PlayStation disc. It lacks bytes that the BIN has.
- A PBP with more than one disc.
- A CXI and a CCI of one 3DS game. They are different files, and a CIA does not play.

A save from before formats shared an ID moves to the shared ID the next time you load the file it belongs to. It moves only if it is that file's only such save and the shared ID has no save yet. When two formats of one disc already have different saves, neither is replaced. Each file keeps its own save until you delete one of them.

### Versions of a game

Two ROMs with different save IDs can be versions of one game. The Emulator page [offers to copy a save](../how-to/emulator-saves-browser.md#start-a-hack-with-the-original-games-save) between them when their ROMs name the same game:

| System | What names the game |
| ------ | ------------------- |
| Game Boy Advance, Nintendo DS, Nintendo 64 | The game code without its region letter, so regions match |
| Game Boy, Game Boy Color | The header title and, when present, the maker's code without its region letter |
| Super Nintendo | The header title |
| Mega Drive, Genesis, 32X | The serial number without its revision |
| Master System, Game Gear | The product code |
| PlayStation | The program name in `SYSTEM.CNF`, such as `SLUS_005.94`. Regions have different ones. |
| Saturn | The product number |

- A ROM that you patched on Apply also matches the save of the ROM it was made from. A PlayStation or Saturn disc with raw CD tracks shares one save ID across its formats, so it usually matches through the table only.
- A hack that changes the name in the table does not match. Neither does a PlayStation PBP, or a ROM that you load from a file for a system that the table leaves out, such as the NES.
- A save from before ROM Weaver recorded these names matches after you load its own ROM once.
- PlayStation 2 games need no copy, because all of them share one memory card.
- The offer does not cover GameCube, whose saves stay on the player's own memory card.

### Platforms without a browser core

ROM Weaver does not bundle EmulatorJS cores for these platforms:

- Sega CD
- Sega Dreamcast
- NEC PC Engine CD

[Load and test a ROM](../how-to/test-roms-in-browser.md) covers the browser controls. Patch and container support do not imply emulator support.
