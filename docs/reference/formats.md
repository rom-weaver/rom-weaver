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

> ¹ Single-file `HDIFF13` and `HDIFFSF20` patches (`.hdiff`, `.hpatchz`) are supported, with raw, zstd, zlib, bz2, lzma, and lzma2 data. rom-weaver recognizes but does not support `HDIFFW26` windowed patches, `ENDSLEY/BSDIFF43` patches, `HDIFF19` directory diffs, and patches whose data is compressed with lz4, brotli, lzham, tuz, or 7zXZ. These fail with an unsupported-operation error (exit code 2) rather than a corrupt-patch error.
>
> ² DCP requires a Dreamcast disc and must be applied alone. The CLI takes a `.cue` or `.gdi` input; browser Apply also takes a GD-ROM CHD or an archive of the disc. Byte-level patch flags and checksum checks do not apply to this filesystem rebuild.
>
> ³ MOD patches target Paper Mario (USA) v1.0: 41,943,040 bytes, CRC32 `A7F5CD7E`. Browser Create in **Modified ROM** mode and the CLI format recommendation offer MOD only for that Original and only when the Modified ROM is not smaller. The combined patch in Create's **Patches & cheats** mode and Apply's **Download a combined patch** do not list MOD. CLI `patch create --format mod` accepts another Original with a warning. A MOD patch made from another Original applies in the CLI only with `--ignore-checksum-validation`.
>
> ⁴ The native CLI creates this format. Browser Create does not offer it. Browser Apply supports it.

PPF, EBP, MOD, and IPS32 cannot encode a target smaller than the Original. Browser Create hides PPF, EBP, and MOD for smaller targets (IPS32 is CLI-only). CLI `patch create` and `patch create --plan` reject or omit all four.

BSP scripts with nonempty menus fail during apply or validation in the browser and CLI. Interactive choices are unsupported; no branch is selected automatically. Scripts without menus and empty menus remain supported.

Messages a BSP script prints appear as warnings in the apply report, numbered in print order, up to 64 of them. When the script fails, they are appended to the error message.

Other apply behavior by format:

- **RUP:** A patch with several file entries applies them in order. After the first matching entry, each later entry whose source MD5 matches the previous output applies too; the report reads `chained N file entries`. Undo walks the entries in reverse.
- **APSGBA:** A block checksum that covers only the bytes present in a block cut short by the end of the file is accepted, as older rom-weaver versions wrote it.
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

> ¹ XISO extraction rebuilds the detected XDVDFS filesystem as a normalized ISO. Detailed `probe` reports are not supported. `compress` writes an XISO from one Xbox disc image. The input can be a full dump with a video partition or an existing XISO. It rebuilds the files into a new XDVDFS filesystem, so the video partition and unused space are dropped. The run warns you to keep the original.
>
> It takes no codec or level. For a disc inside an archive or another container, use [`convert`](cli.md#convert). `trim` writes an XISO too. `patch apply` rebuilds an `.xiso` output the same way unless you pass `--no-compress`. An XISO is not accepted as CHD input. `compress --format chd` and the browser Compress and Trim pages reject or omit CHD for it. The browser pages do not offer XISO from Compress.
>
> ² The native CLI reads and writes differential CHDs with `--parent` on `probe`, `extract`, `convert`, `verify`, and `compress`. See [the CLI reference](cli.md#reaching-inside-archives). The browser does not offer them. `extract --split-bin` applies to CHDs that hold a CD ([details](cli.md#reaching-inside-archives)). Browser procedure: [merge or split BIN/CUE disc images](../how-to/merge-bin-cue-browser.md).
>
> ³ CSO v1 (raw-deflate blocks) and v2 images extract, including `maxcso --format=cso2` output (deflate, bare LZ4 from `--only-lz4`, and raw blocks) and the `ciso` crate's length-prefixed LZ4 layout. As in maxcso, a v2 block with the high index bit clear whose stored length reaches the header block size is raw (a block with the bit set and such a length is rejected), and a final partial block is read as a block padded to the block size and then truncated. Support for maxcso output is tested against images generated to maxcso's documented layout, not against output from a maxcso build. GameCube `.ciso` files share the extension but use a different layout; they are detected from the header and read as GameCube CISO (see ⁵), not as CSO.
>
> ⁴ WBFS holds one disc per file. The native CLI creates `.wbfs` from one Wii disc. Inputs: `.iso`, `.rvz`, `.wia`, `.gcz`, `.wbfs`, `.ciso`, or `.nfs`. It omits unused zero and Wii junk 2 MiB blocks. Blocks in a partition's FST or system area are kept. The output is uncompressed and takes no `--codec` or `--level`. It splits at 4 GiB minus 32 KiB (`4,294,934,528` bytes). Parts are `.wbfs`, `.wbf1`, `.wbf2`, ... so each fits FAT32. GameCube discs and non-Wii inputs are refused. The browser reads WBFS but does not offer it as an output.
>
> The native CLI reads split sets written for FAT32 (`.wbfs` plus `.wbf1`, `.wbf2`, ...) when every part sits beside the first, and rejects a set with a missing part as an invalid file size. Whole WBFS drive images that hold several games are not supported and fail with "Only single WBFS discs are supported". Discs over 4 GiB are read with 64-bit offsets.
>
> `compress` to RVZ or WBFS reads every part from the first. ZIP and 7z store only the files passed as `--input`, so `compress` to them fails unless every part (`.wbfs`, `.wbf1`, ...) is passed. CHD and z3ds take one input, so they refuse a split set.
>
> Browser Extract reads a split set when every part is added in the same selection or drop; other browser workflows take a single `.wbfs` file. In the browser, ZIP and 7z refuse a split set that is missing parts, the same way the CLI does. The check also compares the parts' total size with the size the WBFS header declares, since the browser only has the files it was handed. A complete set archives, and extracting that archive writes the ISO. CHD and z3ds in the browser take a single file, so they cannot be given a split set.
>
> The browser does not check free storage before writing a disc, and extraction does not request persistent storage, so a large extraction that exceeds the browser's storage quota fails with the write error. An opt-in browser test (`npm --prefix packages/rom-weaver-webapp run test:browser:wasm:stress:wbfs-4gb`, not part of CI) extracts a sparse dual-layer-sized WBFS to an ISO over 4 GiB and compares it byte for byte.
>
> `probe` reports the platform, disc format, container entry, game ID, and title, plus each Wii partition's kind and data size. A title that is not valid UTF-8, such as a Shift-JIS title on a Japanese disc, is left out. Browser procedures: [decompress WBFS, GCZ, WIA, or CISO to ISO](../how-to/convert-wbfs-to-iso-browser.md) and [compress ISO to RVZ](../how-to/convert-to-rvz-browser.md).
>
> ⁵ GameCube CISO shares the `CISO` magic and `.ciso` extension with PSP CSO. The value at bytes 4..8 separates them: 24 (any version) or 0 (v1 and earlier) is PSP CSO, a non-zero multiple of 32 KiB is the GameCube block size. GameCube CISO is extract-only, decoded by the same disc reader as GCZ and WBFS; extract writes an ISO, which `compress` accepts for RVZ, ZIP, or 7z. Creating `.ciso` is not supported. Browser procedure: [decompress WBFS, GCZ, WIA, or CISO to ISO](../how-to/convert-wbfs-to-iso-browser.md).
>
> ⁶ ECM (Error Code Modeler) CD images, usually named `.bin.ecm`, extract to the original `.bin`, byte for byte the same as `unecm` output. Extract rebuilds the sync, mode byte, EDC, and ECC of mode 1 sectors, the first subheader copy, EDC, and ECC of mode 2 form 1 sectors, and the first subheader copy and EDC of mode 2 form 2 sectors. Mode 2 sectors are written as 2336-byte sectors without the sync and header, as `unecm` writes them. Extract fails when the decoded data does not match the checksum stored in the file. Other commands read the image inside a `.ecm` file directly. Creating `.ecm` is not supported. Browser procedure: [decode ECM to BIN](../how-to/convert-ecm-to-bin-browser.md).
>
> ⁷ The CLI `extract` and `convert` commands write a decrypted CIA as a CCI cartridge image. The browser Convert page does the same. See [CIA to CCI](#cia-to-cci). Browser Extract does not take a `.cia`; it offers to open the file in Convert. `probe`, `checksum`, `compress`, and patching read the `.cia` file itself.
>
> ⁸ The CLI creates CSO and ZSO. The browser reads both but does not offer them as outputs. See [CSO and ZSO output](#cso-and-zso-output). Browser procedure: [decompress CSO or ZSO to ISO](../how-to/convert-cso-to-iso-browser.md).

Archive member names keep their exact Unicode spelling. A name that is not valid UTF-8 and carries no charset marker, as in older ZIP and tar files, is decoded as Shift-JIS when it reads as Japanese text, otherwise as CP437 for ZIP, RAR, CAB, and LHA and as Windows-1252 for tar and other Unix formats. For ZIP and tar, the result does not depend on the platform, locale, or code page. RAR5 stores names as UTF-8 and always reads them that way, so a RAR5 member name that is not valid UTF-8 is rejected as invalid data, except for a skipped link, whose name is only logged.

When `compress` creates a CHD from a `.bin` or extensionless file, recognized disk headers take precedence. Other inputs use the CD layout only on content evidence: a whole number of 2352-byte sectors that starts with the CD sync header or has an ISO9660 descriptor at sector 16, or a whole number of 2048-byte sectors, at most 450,000 of them, with an ISO9660 descriptor at sector 16 and no UDF descriptor. A whole number of 2048-byte sectors with a UDF `NSR02` or `NSR03` descriptor in sectors 16 to 31, or with an ISO9660 descriptor and more than 450,000 sectors, uses the DVD layout. `chav` streams use A/V CHD layout; remaining files use raw CHD layout. An `.iso` with a UDF descriptor also uses the DVD layout at any size.

The browser's Compress page offers CHD for optical inputs under the following rules. It offers **CHD** for exactly one `.cue` or `.gdi` sheet whose referenced tracks are all supplied, with no unreferenced extra file and no duplicate track base names, or for a single `.iso` whose size is a whole number of 2048- or 2352-byte sectors, or a single `.bin` that passes the content check above (the browser reads the header through the engine; a size-aligned `.bin` without that evidence, such as a cartridge dump, is offered only ZIP and 7z). On Apply and Weave, the output format of a `.bin` defaults to CHD only under the same content check or when a supplied `.cue` or `.gdi` names it; otherwise it defaults to the input's own extension. A second sheet, a missing or extra file, or duplicate track names leaves only ZIP and 7z. RVZ has no size check. It is offered for a single `.gcm` input by extension, and for a single `.iso` or `.bin` input only when the disc probe identifies a GameCube or Wii disc; without a probe verdict RVZ is not offered. The probe reads every `.iso`, so a trimmed `.iso` whose size is not sector-aligned still gets RVZ; it reads a `.bin` only when the size is a whole number of sectors. A `.wbfs` is opened as an archive, not staged as a single input, so its extracted disc image is offered RVZ through the same probe rather than by extension. A `.cue` becomes a GD-ROM CHD when a sibling `.gdi` supplies its layout, density markers identify its high-density area, or track content contains a valid ISO9660 root using the GD-ROM LBA 45000 bias; other cues become CD CHDs. A Dreamcast platform header alone does not identify GD-ROM media. A `.gdi` becomes a GD-ROM CHD, and an `.iso` a CD CHD up to 450,000 sectors of 2048 bytes (about 921 MB) or a DVD CHD above that or when it carries a UDF descriptor. A hard-disk or raw image without optical evidence is not offered CHD automatically.

Explicit CHD output on Apply and Weave accepts raw and hard-disk inputs. Valid disk headers take precedence over CD signatures, including inside archives. Raw and disk inputs use generic codecs from the DVD codec setting. A `.bin` name or sector alignment alone does not select CD codecs.

A/V CHD creation needs the native CLI.

### WIA and RVZ payload integrity

WIA and RVZ store SHA-1 hashes for the file header, disc header, and partition table. Opening verifies those hashes. Header or partition-table SHA-1 mismatches fail extraction. Decoder errors, invalid table bounds, and crafted-input bounds violations also fail extraction. Raw-data and group tables contain offsets and sizes without separate payload hashes.

Extraction verifies Wii partition H0, H1, H2, and H3 hashes where present. Only real sectors are checked; synthesized tail sectors have no mastered hashes. WIA and RVZ rebuild sector hashes and apply stored hash exceptions. The original H3 table supplies the final comparison. Verification reads H3 directly without parsing apploader, DOL, or filesystem metadata.

Wii hash mismatches are warnings. Extraction writes the decoded ISO as-is and exits with status 0. Each affected partition produces one summary with the first failing group and partition-relative sector, the first hash error, and counts of failed hash comparisons, affected sectors, and affected groups. For example:

```text
wia partition 0 hash mismatch: first group 0, sector 0: Invalid H3 hash! (group 0); 4 hashes in 4 sectors across 1 groups; ISO extracted as-is; source-disc errors and payload corruption cannot be distinguished (output `disc.iso`)
```

RVZ summaries use the `rvz` prefix. Optional NKit image digests are also checked: CRC32 and XXH64 when the image stores either, otherwise MD5 and SHA-1. Each checked digest that mismatches produces this warning, with the format, algorithm, and output file name substituted. The output file name keeps warnings from several discs in one command distinct:

```text
wia NKit SHA-1 checksum mismatch; ISO extracted as-is; source-disc errors and payload corruption cannot be distinguished (output `disc.iso`)
```

Warnings appear on stderr as `warning:` lines in human-readable output and in the command report's `details.warnings` in JSON and JSONL output. JSON also includes a top-level `warnings` array. This applies to explicit extraction, automatic extraction by other commands, and nested archives. Hash mismatches cannot distinguish source-disc errors from payload corruption. These mismatches appear in warnings while extraction succeeds; exit status alone does not identify them.

Verification runs during the single output copy: each hashed partition's H3 table is read and checked against the partition size before the output is created, the decoder checks each sector group's hashes before re-encrypting it, and NKit digests are computed over the bytes as they are written. Warnings are reported after the copy finishes. Errors found during the copy remove the partial ISO. With `--force`, this also deletes any pre-existing file at that output path. Valid-file output bytes remain unchanged.

GameCube data and raw Wii regions have no default payload checksum. Uncompressed (`none`) and raw LZMA/LZMA2 payloads can decode after a bit flip and produce a different ISO with exit status 0 and no warning when no NKit digest covers them. Successful decoding alone does not establish integrity. Purge compression is unsupported and fails when opening the image.

Commands with `--no-extract`, such as `checksum --no-extract`, read the raw WIA or RVZ container and bypass ISO extraction and its source-hash warnings.

### CSO and ZSO output

CSO and ZSO hold one disc image with 2048-byte sectors, such as a PSP or PlayStation 2 `.iso`. PPSSPP and PCSX2 read CSO; PCSX2 and Open PS2 Loader read ZSO. `compress` accepts one file whose size is a whole number of 2048-byte sectors and refuses a raw 2352-byte CD track. [`convert`](cli.md#convert) also takes a CUE or BIN with one data track and writes its user data.

| Property | CSO | ZSO |
| --- | --- | --- |
| Magic and version | `CISO`, version 1 | `ZISO`, version 1 |
| Codec | `deflate`, levels 0 to 9 | `lz4`, levels 1 to 12 |
| Default level | 9 | 12 |
| Block size | 2048 bytes; 16,384 bytes for an image of 2 GiB or more | 2048 bytes at every size |
| Index alignment | 1 byte while an image of uncompressed blocks would end below 2 GiB, then doubled as often as the 31-bit block positions need | Same as CSO |

The layout follows [maxcso](https://github.com/unknownbrackets/maxcso), which uses the same header, alignment, and CSO block sizes. ZSO differs from it at 2 GiB: maxcso changes to 16,384-byte blocks, which Open PS2 Loader does not read.

A block is stored uncompressed when compression and alignment padding would not make it smaller. A last block shorter than the block size is padded with zeros. rom-weaver compresses each block once, so its files can be larger than maxcso files made with several compressors. The bytes do not depend on `--threads`. CSO version 2 and custom block sizes are not written.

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

- NCSD becomes `.cci`.
- NCCH becomes `.cxi`.
- CIA becomes `.cia`.
- 3DSX becomes `.3dsx`.
- An unrecognized payload becomes `.3ds`.

Compression writes the payload type into the Z3DS header as `NCSD`, `NCCH`, `CIA\0`, or `3DSX`, as Azahar does, recognizing NCSD and NCCH at offset `0x100` and a CIA by its `0x2020` header size. A `.z3ds` written by an earlier rom-weaver release stored the payload's first four bytes instead, so only its CIA payloads still extract as `.cia`; NCSD and NCCH payloads extract as `.3ds`.

Z3DS compression accepts an input only when it has `NCSD` or `NCCH` at offset `0x100`, or at offset 0 has the `NCSD`, `NCCH`, `CIA\0`, or `3DSX` magic or the CIA header size `0x2020`. Any other input fails with the `container.not_3ds` error before anything is written, whether it comes from `compress`, `patch apply`, or `patch undo` with a Z3DS output; a dry run reports the same error for a plain input file, while an archive or disc input is checked only when the real run resolves it. Z3DS compression and extraction preserve the payload bytes. They do not decrypt files or convert between cartridge images, CIA packages, and homebrew executables. [A CIA converts to a CCI separately](#cia-to-cci).

Browser procedures: [compress Nintendo 3DS files](../how-to/convert-to-z3ds-browser.md) and [extract Z3DS files](../how-to/extract-z3ds-browser.md).

### CIA to CCI

The CLI `extract` and [`convert`](cli.md#convert) commands, and the browser Convert page, turn one `.cia` into one `.cci`. The conversion copies each NCCH partition unchanged and writes a new NCSD header.

| Input | Result |
| --- | --- |
| Decrypted game, demo, download play child, or homebrew | Converts. Contents 0 to 7 become the partitions with the same number. |
| CIA with a content encrypted by its title key, or with an encrypted NCCH partition | Fails with `cia.encrypted`. rom-weaver ships no console keys. |
| Update, downloadable content, DSi title, or system title | Fails with `cia.unsupported_title`. |
| Truncated or malformed file | Fails. No output is left behind. |
| Content whose bytes do not match its SHA-256 in the title metadata | Converts with a warning. Some decryption tools keep the old hash. |

The new header has no signature. It declares the smallest game card that fits, from 128 MiB to 8 GiB. The file ends after the last partition. It always declares a Card1 game card, whose save is outside the image.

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

The `checksum` command also accepts `--algo ra`, the [RetroAchievements](https://retroachievements.org) hash. No other command accepts it. The browser Checksum page lists it as **RA**. Browser procedure: [calculate and compare a RetroAchievements hash](../how-to/retroachievements-hash-browser.md).

The hash depends on the detected platform. It is never a default algorithm.

A report carries an `ra_hash` field when the platform is detected and has a hash rule. The `checksum` command writes `ra_hash` for every file input. It does so even when `ra` is not requested. It omits `ra_hash` when `--start` or `--length` is set. It omits `ra_hash` for a streamed input, such as a gzip file, unless `--algo` includes `ra`. It never writes `ra_hash` for a streamed disc image, because disc hashing needs a seekable file. Cartridge images up to 64 MiB are hashed in memory. Nintendo DS is read by offset.

Streamed input skips a Nintendo DS image over 512 MiB. File input is read by offset with no such cap.

Cartridge rules other than Nintendo DS read only the first 64 MiB of the file.

They strip any header from that 64 MiB buffer before hashing.

The hash therefore covers the bytes from the end of the header to 64 MiB.

The `identify` command also hashes a headerless cartridge image. Every database match must name the same platform. It then adds a warning that the platform came from the database and not from the file.

Archives and other payloads that are not the file on disk skip this fallback.

File input hashes a Nintendo DS image by offset reads, not whole.

Checksums can target source bytes, selected container payloads, or byte ranges (`--start`/`--length`). Known header and byte-order compatibility transforms appear as `checksum_variants`, including raw, headerless, repaired-header, and N64 byte orders. `--no-trim-fix` disables automatic trim-boundary variants.

## Trim support

`trim` supports:

- NDS-family ROMs (`.nds`, `.dsi`, `.srl`)
- GBA ROMs (`.gba`)
- 3DS images (`.3ds`, `.cci`, `.cxi`) with validated NCSD/NCCH partition extents, including inside `.z3ds`, `.zcci`, `.zcxi`, ZIP, and 7z; CIA and 3DSX files have no cartridge padding and are not trimmed
- XISO images (`.xiso`, `.xiso.iso`, and probed XDVDFS `.iso` files)

GameCube and Wii discs are not trim inputs. They are detected by content in any supported disc container (`.iso`, `.gcm`, `.rvz`, `.wbfs`, `.wia`, `.gcz`, `.ciso`, `.tgc`, `.nfs`); other non-XISO `.iso` files (for example PS2 images) are skipped as unsupported. A lone disc, or a lone archive holding only discs, given to `trim` fails with a validation error that names the input and points to `rom-weaver compress`, which writes RVZ. In a folder or multi-file run a disc is counted in `skipped_unsupported` and also in `skipped_gamecube_wii`, discs inside archives are never decoded, and the report carries a warning that points to `compress`.

A single XISO trim reports `output_format` (`"xiso"`, or the container's name when it is packed into a `.zip` or `.7z`). Batches, in-place archive repacks, and the other trim kinds report neither field.

`--in-place` rewrites the source file; `--output` or `--extension` write the trimmed copy elsewhere instead, and `-n`/`--dry-run` reports what would change without writing anything. For an archive, `--in-place` repacks it; see [Trim a ROM from the CLI](../how-to/cli-trim.md).

A `--output` or `--extension` name that ends in a container extension packs the trimmed file inside it: `.zip` and `.7z` for every input, `.z3ds` for 3DS (`.zcci` is accepted for a cartridge image (NCSD) and `.zcxi` for an NCCH image, while `.zcia`, `.z3dsx`, and a descriptor that does not match the file's payload are rejected), and `.xiso` and `.xiso.iso` for XISO (the rebuilt XISO itself). Any other container extension is rejected with nothing written. A `.chd` output for an XISO is rejected with nothing written, and so is `compress --format chd` on an XISO: CHD is never offered for Xbox images. See [choose the output format](../how-to/cli-trim.md#choose-the-output-format).

`--revert` pads a trimmed file back out, and works for NDS, GBA, and 3DS. XISO trimming does not support this operation. It also answers to `--untrim` and `--restore`.

`--revert-marker` (also `--reversible`) records the original length and one padding byte in a footer for NDS-family, GBA, and 3DS ROMs. XISO rejects this option and cannot be reverted, even when a footer is present. Exact restoration requires unchanged retained data and uniformly padded removed bytes. The fill byte is recorded before trimming, including in-place operations. See the [footer format and limits](../development/trim-revert-footer.md).

## Header detection and repair

Probe, checksum, and patch apply recognize headers for A78, LNX, NES/FDS, SNES copier and SMC variants, PCE copier formats, Game Boy/GBA, Mega Drive, SMS/Game Gear, all N64 byte orders, NDS, Neo Geo Pocket, and MSX.

`patch apply --repair-checksum` can repair SNES, NES, Game Boy/GBA, Mega Drive, SMS/Game Gear, N64, Atari 7800/Lynx, PCE/TurboGrafx-16, Virtual Boy, MSX, and NDS compatibility fields. It validates but does not rewrite FDS, Neo Geo Pocket, Atari Jaguar, ColecoVision, Watara Supervision, or Intellivision headers. The PCE/TurboGrafx-16 repair removes the 512-byte copier header. An SNES header is read from the HiROM offset `0xFFC0`. The LoROM offset `0x7FC0` wins only with better evidence: its map mode byte, its ROM size byte, and a checksum and complement that add up to `0xFFFF`. A header needs a printable title, or all three of those, as with a Japanese title; the first two are enough when the only other candidate is text with none of them. In an image past 4 MiB, the ExHiROM offset `0x40FFC0` wins when it has two or more of them and no other offset has more. An NES header with text over all of bytes 7 to 15, such as `DiskDude!`, is cleared from byte 7. Any other iNES header is cleared from byte 11, which keeps the upper mapper number in byte 7. An NES 2.0 header is left unchanged. A Satellaview `.bs` dump is left unchanged, because its checksum covers different bytes. It writes no SNES or MSX values into a ROM that its header or file extension identifies as another system. It writes no Mega Drive checksum into a disc image such as Sega CD. It leaves an N64 ROM unchanged when its boot chip (CIC) is 6103, 6105, or 6106, and says so.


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

**GameCube.** The core is Dolphin built for EmulatorJS. It accepts these inputs:

- `.iso` and `.gcm` discs. No file extension selects the core; rom-weaver's platform detection does.
- `.dol` executables, which select the core by extension.
- `.rvz`, `.wia`, `.gcz`, and `.ciso` containers, which reach the core without extraction when the probe reports a GameCube or Wii disc.

The core reads the disc on demand in 1 MiB pieces, so no whole copy of it is held in memory. EmulatorJS keeps no cache copy of it.

A GameCube disc skips the whole-disc SHA-1, in a container or not. [Its save ID](#browser-save-ids) comes from samples of the decoded disc instead.

The core needs the system zip `dolphin-sys.zip` for its fonts, settings, and shaders. rom-weaver serves it from its own origin. EmulatorJS unpacks it into the core's system folder before start.

The core needs WebGL 2, like every core. It runs threaded, so it needs a cross-origin isolated page (`SharedArrayBuffer`). Without isolation, loading a ROM fails with the runtime error "requires SharedArrayBuffer and cross-origin isolation".

The core is GPL-2.0-or-later. Its source and licence notices are linked from the [core notice](https://rom-weaver.com/emulatorjs/NOTICE) and [About](../legal/about.md).

When the core cannot boot a disc, it reports a failure message and shuts itself down. The Apply boot check shows that message under its **Blank or crashed** result. The boot check gives a GameCube disc 45 seconds to draw a picture, instead of the usual 15. Homebrew and one commercial game have been tested; other commercial games may not run.

PBP boot is verified with the real cores on legal homebrew: single-disc and two-disc PS1 PBPs (including disc switching through the core's disc menu) and an empty-`DATA.PSAR` PSP `EBOOT.PBP`. The run used headless Chromium on Linux. [PBP emulator verification](../development/emulator-pbp-verification.md) lists the fixtures, revisions, and observed limits.

A PlayStation PBP is opened like an archive of disc images. A single-disc PBP extracts to `<name>.cue` and `<name>.bin`; a multi-disc PBP extracts every disc as `<name>.disc01.cue` and `<name>.disc01.bin`, `<name>.disc02.cue`, and so on. BIN sizing depends on the producer's TOC convention. Browser procedure: [extract a PS1 EBOOT.PBP](../how-to/extract-pbp-browser.md).

Audio beyond the ISO volume is retained when the TOC describes audio, its first track starts at `00:00:00`, and the leadout fits the ISO volume and validated index table. This follows PSXPackager's full-BIN leadout convention. Other layouts use the ISO volume.

The populated index count must cover the block count required by the selected disc extent; missing blocks are rejected. Surplus blocks past the extent are ignored with a warning. Each decoded block must cover its own extent; the final block may be short or padded.

`checksum` and `identify` hash one extracted file, so they need `--select <name>.bin`, or `--select <name>.discNN.bin` for a multi-disc PBP. A CHD holds a single disc, so CHD conversion takes one disc's cue sheet per run. Multiple discs can be packed into one PBP, up to five discs. A ZIP or 7z archive holds every selected cue and bin file.

`compress --format pbp`, browser Compress, and browser Convert create PlayStation 1 PBP files. They take one to five MODE2/2352 `.cue` disc sets. One raw `.bin` needs MODE2/2352 and PlayStation 1 identification. Each CUE needs a MODE2/2352 track 1 followed only by AUDIO tracks. Every referenced track is required, with no extra files. Multi-disc inputs keep their added order. Creation writes `PARAM.SFO` and stores audio tracks. Other disc formats fail with `disc.not_ps1`. For one complete MODE2/2352 `.cue` disc, Compress offers PBP beside CHD. A bare PlayStation 1 `.bin` with a Mode 2/2352 first sector also gets PBP. For two to five discs, Compress offers PBP beside ZIP and 7z. Convert offers PBP for loose or unpacked CUE disc sets too. Apply and PPF Undo offer PBP for matching PS1 CUE disc sets. MODE1/2352 `.cue` discs, `.gdi`, and Dreamcast high-density CUE sheets are not offered PBP. The CLI `compress` command does not open an existing PBP as a disc. When archiving, it stores the `.pbp` file as is.

For a selected PS1 `.pbp`, including one inside nested archives, the Emulator page validates every disc. The Emulator page extracts every cue and bin file from every validated PS1 PBP, regardless of compression or index layout, then prepares a ZIP with an M3U playlist through the existing playlist command. The bundle retains every extracted disc and track, within the sizing rules above.

EmulatorJS unpacks the ZIP and exposes its native disc controls when the core reports multiple discs. Temporary bundle members use a fixed ASCII basename so original filenames cannot become playlist comments. The metadata probe reports the disc count, stored-block count, and whether every disc has a validated end-offset marker in its first unused index slot.

A single-disc PBP shares [its save ID](#browser-save-ids) with the disc's BIN and CHD. Multi-disc PBP saves use the SHA-1 of the complete PBP; saves from earlier first-disc Emulator sessions require manual export/import. Preparing any PS1 PBP bundle temporarily keeps the expanded discs and ZIP in browser storage, and EmulatorJS unpacks the bundle into memory. Large multi-disc games can exceed browser storage or memory. The Emulator page retains the selected inner PBP while opening outer archives, so its save identity is independent of outer archive bytes and names. Other workflows continue recursive extraction by default. For multi-disc games in general, use [Make an M3U playlist](../how-to/make-playlist-browser.md). Compatibility with commercial games and in-game requests to change discs has not been verified.

A PSP PBP stays byte-identical for `checksum`, `identify`, ingest, and nested archives; the Emulator page passes it unchanged to the PSP core. Supported layouts are:

- An empty `DATA.PSAR` section (the existing PSP homebrew path).
- `DATA.PSAR` beginning with `NPUMDIMG` and containing at least its 256-byte header.
- A nonempty asset `DATA.PSAR` with a recognized `DATA.PSP` executable: a complete 52-byte ELF32 little-endian version-1 MIPS header (machine 8, ELF version 1, header size 52), or `~PSP` with at least its 336-byte PRX header.

All eight PBP section offsets must be nondecreasing, start at or after the 40-byte PBP header, and remain within the file. Executable headers must fit entirely inside `DATA.PSP`. The PS1 `PSISOIMG` and `PSTITLEIMG` prefixes take precedence over PSP executable recognition; their supported `PSISOIMG0000` and `PSTITLEIMG000000` signatures retain disc validation, and unknown versions are rejected. A truncated `NPUMDIMG` header is rejected even with a recognized executable. Unknown PSAR data without a recognized executable is rejected. These checks classify containers; they do not authenticate encrypted content or prove an executable boots. rom-weaver does not decrypt or extract PSP PSAR content. `probe` distinguishes the supported PSP layouts; direct `extract` explains that there is no extractable PS1 disc and keeps the PBP intact.

The [PBP format specification](https://www.psdevwiki.com/ps3/PBP) describes the section table. Header sizes and executable recognition follow [PPSSPP’s PBP reader](https://github.com/hrydgard/ppsspp/blob/master/Core/ELF/PBPReader.h), [loader](https://github.com/hrydgard/ppsspp/blob/master/Core/Loaders.cpp), [NPUMDIMG reader](https://github.com/hrydgard/ppsspp/blob/master/Core/FileSystems/BlockDevices.cpp), and [PRX header](https://github.com/hrydgard/ppsspp/blob/master/Core/ELF/PrxDecrypter.h).

The Emulator page passes recognized `.chd` files to the emulator core without extraction. These are PlayStation, PlayStation 2, and Mega Drive or Genesis discs. rom-weaver reads the platform and [the save ID](#browser-save-ids) from the CHD, without extracting the file. Every other CHD is extracted first, including a Saturn CHD (the Saturn core cannot read one). A CHD inside a ZIP or 7z archive is also extracted, except a PlayStation 2 one.

A disc image keeps its real extension (`.iso`, `.cue`, `.img`, `.mds`, `.mdf`, `.ccd`, `.gdi`, `.toc`, `.cso`, `.pbp`, `.m3u`, `.zip` bundles, and `.bin` on PlayStation and Saturn) when it reaches the emulator, so EmulatorJS and the core can tell the format apart. A core can still lack an extension: the Saturn core does not list `.bin`, `.img`, or `.mdf`, so EmulatorJS treats those as raw 2352-byte tracks and invents a cue sheet. The one exception is a `.bin` whose cue sheet lists a single file with one `MODE1/2048` or `MODE2/2048` track: that `.bin` reaches the emulator as `.iso`, because its sectors are plain ISO data.

An extracted PlayStation or Saturn disc with more than one track reaches the emulator as a `.zip` of its cue sheet and track files. Those cores read the track layout, CD audio included, from the cue sheet.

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

Two ROMs with different save IDs can be versions of one game. The Emulator page [offers to copy a save](../how-to/test-roms-in-browser.md#start-a-hack-with-the-original-games-save) between them when their ROMs name the same game:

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
- A save from before rom-weaver recorded these names matches after you load its own ROM once.
- PlayStation 2 games need no copy, because all of them share one memory card.
- The offer does not cover GameCube, whose saves stay on the player's own memory card.

### Platforms without a browser core

rom-weaver does not bundle EmulatorJS cores for these platforms:

- Sega CD
- Sega Dreamcast
- NEC PC Engine CD

[Load and test a ROM](../how-to/test-roms-in-browser.md) covers the browser controls. Patch and container support do not imply emulator support.
