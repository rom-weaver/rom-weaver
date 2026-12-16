# ROM patch and disc format specifications: BPS, IPS, CHD

This page lists the ROM patch and disc format specifications, reference implementations, and compatibility test sources used to check rom-weaver.

<a id="references"></a><a id="rom-patch-and-disc-format-specifications-bps-ips-xdelta-ppf-and-chd"></a> Where a format has no stable specification, the linked implementation and compatibility tests define the behavior rom-weaver follows.

<!-- START doctoc -->
## Table of contents

- [Patch format specifications](#patch-format-specifications)
- [Patch reference implementations](#patch-reference-implementations)
  - [Upstream and external](#upstream-and-external)
  - [In-repository (`rom-weaver`) implementations](#in-repository-rom-weaver-implementations)
- [Container and compression specifications](#container-and-compression-specifications)
- [Quick mapping for `rom-weaver` patch families](#quick-mapping-for-rom-weaver-patch-families)
- [BPS comparison: MultiPatch and Flips](#bps-comparison-multipatch-and-flips)
- [PPF comparison: MultiPatch and ApplyPPF](#ppf-comparison-multipatch-and-applyppf)
- [Notes](#notes)

<!-- END doctoc -->

## Patch format specifications

- IPS: <https://zerosoft.zophar.net/ips.php> (informal; it omits the `EOF`-offset quirk, the truncation extension, and size limits that Flips defines)
- BPS (Beat Patching System): <https://floating.muncher.se/byuu/bps/bps_spec.html>
- UPS: byuu's "UPS File Format Specification" (2008-04-18). It does not say how to handle hunks past the output size; byuu's `nall/ups.hpp` and Flips drop those bytes.
- VCDIFF: RFC 3284 <https://www.rfc-editor.org/rfc/rfc3284.html>. The xdelta app header, window Adler32, secondary compressors (DJW, LZMA, FGK), and BLAKE3 "armor" are xdelta3 extensions that RFC 3284 does not define.
- GDIFF: W3C Note "Generic Diff Format Specification" <https://www.w3.org/TR/NOTE-gdiff-19970901>
- PPF: `PPF3.txt` in the Icarus/Paradox PPF 3.0 distribution <https://github.com/meunierd/ppf>. PPF1 and PPF2 layouts are defined only by `ApplyPPF3.c` in the same distribution.
- APS (N64): `aps.txt` (APS draft 1.2) in Silo and Fractal's `bb-aps12.zip`, mirrored at <http://n64.icequake.net/mirror/www.dextrose.com/files/n64/ips_tools/bb-aps12.zip>
- RUP: Sobodash's NINJA 2.0 file format specification (`filespec20.txt`, 2006), quoted in a UniPatcher wiki fork <https://github.com/Destitute-Streetdwelling-Guttersnipe/UniPatcher/wiki/RUP-(NINJA2)>
- BSP: `specification.md` in <https://github.com/aaaaaa123456789/bsp>
- SOLID: the author's v4 structure page <https://rgcorp.ucoz.net/Info/sp_struct.html>
- DLDI (Dynamically Linked Device Interface): <https://www.chishm.com/DLDI/>
- BSDIFF family background paper: <https://www.daemonology.net/papers/bsdiff.pdf>; the `BSDIFF40` layout is defined by bsdiff 4.3 <https://www.daemonology.net/bsdiff/>
- DCP (Universal Dreamcast Patcher): no formal spec - a ZIP of per-file xdelta3/VCDIFF deltas applied inside a GD-ROM ISO9660 filesystem; convention documented from the UDP source (see implementations below).
- ISO9660 / ECMA-119 (volume descriptors, directory records, path tables): <https://wiki.osdev.org/ISO_9660>
- CD-ROM sector layout + EDC/ECC (ECMA-130, `MODE1/2352`): <https://www.ecma-international.org/wp-content/uploads/ECMA-130_2nd_edition_june_1996.pdf>

## Patch reference implementations

### Upstream and external

- RomPatcher.js format modules (many ROM patch families):
  - <https://github.com/marcrobledo/RomPatcher.js/tree/master/rom-patcher-js/modules>
  - BPS: <https://github.com/marcrobledo/RomPatcher.js/blob/master/rom-patcher-js/modules/RomPatcher.format.bps.js>
  - IPS/IPS32/EBP: <https://github.com/marcrobledo/RomPatcher.js/blob/master/rom-patcher-js/modules/RomPatcher.format.ips.js>
  - UPS: <https://github.com/marcrobledo/RomPatcher.js/blob/master/rom-patcher-js/modules/RomPatcher.format.ups.js>
  - VCDIFF/xdelta: <https://github.com/marcrobledo/RomPatcher.js/blob/master/rom-patcher-js/modules/RomPatcher.format.vcdiff.js>
  - APS (N64): <https://github.com/marcrobledo/RomPatcher.js/blob/master/rom-patcher-js/modules/RomPatcher.format.aps_n64.js>
  - APSGBA: <https://github.com/marcrobledo/RomPatcher.js/blob/master/rom-patcher-js/modules/RomPatcher.format.aps_gba.js>
  - RUP: <https://github.com/marcrobledo/RomPatcher.js/blob/master/rom-patcher-js/modules/RomPatcher.format.rup.js>
  - PPF: <https://github.com/marcrobledo/RomPatcher.js/blob/master/rom-patcher-js/modules/RomPatcher.format.ppf.js>
  - PMSR/MOD: <https://github.com/marcrobledo/RomPatcher.js/blob/master/rom-patcher-js/modules/RomPatcher.format.pmsr.js>
  - BDF/BSDIFF40: <https://github.com/marcrobledo/RomPatcher.js/blob/master/rom-patcher-js/modules/RomPatcher.format.bdf.js>
- Floating IPS / Flips (IPS/BPS creation quality reference):
  - <https://github.com/Alcaro/Flips>
  - IPS delta creator: <https://github.com/Alcaro/Flips/blob/master/libips.cpp>
  - BPS suffix-array delta creator: <https://github.com/Alcaro/Flips/blob/master/libbps-suf.cpp>
- MultiPatch (macOS reference app; BPS routes through vendored Flips):
  - <https://github.com/Sappharad/MultiPatch>
  - BPS adapter snapshot: <https://github.com/Sappharad/MultiPatch/blob/b047dd325f5d37fd3cc920433080e27af779cf47/adapters/BPSAdapter.mm>
  - PPF adapter: <https://github.com/Sappharad/MultiPatch/blob/master/adapters/PPFAdapter.m>
  - PPF apply implementation: <https://github.com/Sappharad/MultiPatch/blob/master/ppfdev/applyppf3_linux.c>
  - PPF create implementation: <https://github.com/Sappharad/MultiPatch/blob/master/ppfdev/makeppf3_linux.c>
  - Vendored Flips snapshot: <https://github.com/Alcaro/Flips/tree/5a3d2012b8ea53ae777c24b8ac4edb9a6bdb9761>
- xdelta3 (VCDIFF-compatible toolchain): <https://github.com/jmacd/xdelta>
- open-vcdiff (RFC 3284 implementation): <https://github.com/google/open-vcdiff>
- higan `nall/beat` (byuu's BPS apply and create code): <https://github.com/higan-emu/higan>
- Atmosphère IPS32 patcher (`libraries/libstratosphere/source/patcher/patcher_api.cpp`): <https://github.com/Atmosphere-NX/Atmosphere>
- EBPatcher and CoilSnake (EBP metadata): <https://github.com/Lyrositor/EBPatcher>, <https://github.com/pk-hack/CoilSnake>
- javaxdelta (third-party GDIFF patcher): <https://sourceforge.net/projects/javaxdelta/>
- A-Ptch (APSGBA; VB6 source): <https://github.com/Gamer2020/Unofficial-A-ptch>
- UniPatcher (APS, APSGBA, RUP): <https://github.com/btimofeev/UniPatcher>
- NINJA 2.0 `ninja2.php` (RUP and FireFlower `PAT` apply): <https://github.com/vector-man/ninja2>
- dlditool v1.25 in devkitPro dstools: <https://github.com/devkitPro/dstools>
- `dpspatcher.c` (DPS), as embedded in android-rom-patcher: <https://github.com/xperia64/android-rom-patcher>
- Star Rod Classic (MOD/PMSR writer and Yay0 compression): <https://github.com/z64a/star-rod-classic>
- HDiffPatch (`libHDiffPatch/HPatch/patch.c`; no separate specification exists): <https://github.com/sisong/HDiffPatch>
- Universal Dreamcast Patcher (the `.dcp` reference; GPL-3.0, study only - do not copy): <https://github.com/DerekPascarella/UniversalDreamcastPatcher>
  - GD-ROM ISO9660 build/extract (DiscUtilsGD, MIT) used by it and by `buildgdi`: <https://github.com/Sappharad/GDIbuilder>
- CD-ROM EDC/ECC reference and ECM format (Neill Corlett's ECM; basis for `rom-weaver-containers`' `cd_sector` module, used by the `mode1` re-encoder and the `.ecm` decoder): ECM 1.03 is hosted at [ecm-tools](https://github.com/alucryd/ecm-tools) and widely mirrored as `ecm.c`/`unecm.c` (ECMA-130 P/Q Reed-Solomon product code over GF(2⁸), primitive poly `0x11D`, EDC poly `0x8001801B`).

### In-repository (`rom-weaver`) implementations

- Patch registry: [`crates/rom-weaver-patches/src/lib.rs`](../../crates/rom-weaver-patches/src/lib.rs)
- Handlers directory: [`crates/rom-weaver-patches/src/`](../../crates/rom-weaver-patches/src/)
- DCP format core: [`crates/rom-weaver-cli/src/dcp/`](../../crates/rom-weaver-cli/src/dcp/) (zip, manifest, apply, rebuild)
- GD-ROM filesystem read/write: [`crates/rom-weaver-cli/src/gdrom/`](../../crates/rom-weaver-cli/src/gdrom/) (sector, iso9660, gdrom, iso_writer, mode1)
- DCP CLI path: [`crates/rom-weaver-cli/src/patch_apply_dcp.rs`](../../crates/rom-weaver-cli/src/patch_apply_dcp.rs)

## Container and compression specifications

- ZIP APPNOTE (PKWARE): <https://support.pkware.com/pkzip/appnote>
- zlib format: RFC 1950 <https://www.rfc-editor.org/rfc/rfc1950>
- DEFLATE format: RFC 1951 <https://www.rfc-editor.org/rfc/rfc1951>
- gzip format: RFC 1952 <https://www.rfc-editor.org/rfc/rfc1952.html>
- XZ format specification: <https://tukaani.org/xz/format.html>
- Zstandard format: RFC 8878 <https://datatracker.ietf.org/doc/html/rfc8878>
- CHD tooling/docs (`chdman`): <https://docs.mamedev.org/tools/chdman.html>
- Z3DS (no formal spec; the Azahar implementation defines the header): the compression CLI at <https://github.com/azahar-emu/azahar/blob/master/src/citra_cli/compression_cli.cpp> and the loaders that report `underlying_magic` (`NCSD`, `NCCH`, `CIA\0`, `3DSX`) in <https://github.com/azahar-emu/azahar/tree/master/src/core/loader>

## Quick mapping for `rom-weaver` patch families

The first reference in each row is the complete one: the format author's specification or the original tool, which decides behavior when implementations disagree. RomPatcher.js is a cross-check only; it is not complete for any of these formats.

| `rom-weaver` format | Primary references |
| ------------------- | ------------------ |
| `IPS` | Flips `libips.cpp` (records, RLE, `EOF` offset, truncation, create limits), IPS spec |
| `IPS32` | Atmosphère `patcher_api.cpp` (`IPS32` header, `EEOF` footer, 32-bit offsets) |
| `EBP` | EBPatcher and CoilSnake (IPS records plus a JSON metadata trailer with lowercase keys) |
| `BPS` | byuu BPS spec, Flips `libbps.cpp` (strict apply and check order), higan `nall/beat`, MultiPatch |
| `UPS` | byuu UPS spec and `nall/ups.hpp`, Flips `libups.cpp` |
| `VCDIFF`, `xdelta` | RFC 3284 (core format), xdelta3 (app header, window Adler32, secondary compressors, armor), open-vcdiff |
| `GDIFF` | W3C GDIFF note, javaxdelta |
| `APS` | `aps.txt`, `n64aps.c`, and `n64caps.c` from `bb-aps12.zip` |
| `APSGBA` | A-Ptch source (no author spec exists), UniPatcher |
| `RUP` | NINJA 2.0 spec, `ninja2.php` |
| `PPF` | `PPF3.txt`, `ApplyPPF3.c`, `MakePPF3.c`; MultiPatch wraps the same C code |
| `PAT` / `FFP` | `ninja2.php` FireFlower reader (no public spec exists) |
| `BDF/BSDIFF40` | bsdiff 4.3 `bspatch.c` and `bsdiff.c`, BSDIFF paper |
| `BSP` | BSP `specification.md` and `bsppatch.js` |
| `MOD` / `PMSR` | Star Rod Classic `Patcher.java` and `Yay0Helper.java` |
| `DLDI` | dlditool v1.25, Chishm DLDI page |
| `DPS` | `dpspatcher.c` |
| `SOLID` | Author's v4 structure page and "Solid patch apply demo.c" |
| `HDiffPatch` | HDiffPatch `patch.c` |
| `NINJA1` | No public spec or source found |
| `DCP` (Dreamcast) | UniversalDreamcastPatcher (format oracle), DiscUtilsGD/buildgdi (GD-ROM layout), ECMA-130 (EDC/ECC), RFC 3284 (per-file deltas) |

## BPS comparison: MultiPatch and Flips

Comparison target: MultiPatch `b047dd325f5d37fd3cc920433080e27af779cf47`, whose `flips` submodule is `Alcaro/Flips` `5a3d2012b8ea53ae777c24b8ac4edb9a6bdb9761`. MultiPatch's BPS adapter calls Flips `ApplyPatch`, `CreatePatch(... ty_bps_linear)`, and `CreatePatch(... ty_bps)`.

| Area | MultiPatch / Flips | `rom-weaver` |
| ---- | ------------------ | ------------ |
| Format grammar | Uses the standard `BPS1` header, source/target sizes, metadata length, four action kinds (`SourceRead`, `TargetRead`, `SourceCopy`, `TargetCopy`), and CRC32 footer. | Parses and writes the same BPS grammar in [`crates/rom-weaver-patches/src/bps.rs`](../../crates/rom-weaver-patches/src/bps.rs). |
| Apply execution | Flips reads the input patch and ROM into memory, applies to an output buffer, then MultiPatch writes the result. | Uses an in-memory fast path for small files, a streaming sequential path for large files, and a parallel source/literal write path when a patch has no `TargetCopy`. `TargetCopy` stays sequential because it depends on previously produced output. |
| Checksum policy | Flips validates patch/input/output CRCs, but MultiPatch passes `verifyinput = NO`; a wrong-input BPS can still produce an output with a warning. | Defaults to strict patch, input, and output CRC validation. The shared checksum-validation override can skip CRC checks, but input and output sizes are still enforced. |
| Metadata / manifests | Flips can carry BPS metadata and its app wrapper has manifest plumbing. | Reads and skips metadata during parse/apply, reports sizes/checksums/action count, and currently creates zero-length metadata. |
| Patch creation modes | MultiPatch exposes both Flips linear BPS and delta BPS. Flips delta creation uses suffix sorting over target/source data, target-window growth near the current output offset, and cost thresholds before emitting copy actions. | Exposes one copy-aware BPS create path. It mirrors the Flips target-window growth and copy-cost threshold shapes, emits source reads/copies, target reads/copies, and repeated-byte `TargetCopy`, but does not expose a separate linear mode. |
| Header handling | Flips has legacy SMC/SFC 512-byte header removal unless exact handling is requested. MultiPatch inherits that behavior through Flips. | The BPS handler treats inputs as exact byte streams. The CLI applies its separate header-resolution policy before calling the handler; see [Architecture](ARCHITECTURE.md#patch-apply-rom-copier-headers). |
| Limits | Flips is bounded by host `size_t`/`off_t` and allocation success; delta creation can use more memory for reverse indexes in some modes. | BPS create is intentionally in-memory and copy-aware only under the repo memory limits, including the current suffix-index budget and 32-bit suffix-array range. The budget caps the combined original and target size (`BPS_CREATE_MAX_COMBINED_INPUT_BYTES` in `crates/rom-weaver-patches/src/bps.rs`); the CLI checks it with `bps_create_inputs_fit`, reports it in the plan's `limits.bps_max_combined_input_bytes`, and the webapp format list reads it from the generated create-format policy. |

Use MultiPatch/Flips as a behavioral oracle for applying BPS patches and for creation heuristics, not as a byte-for-byte creation oracle. Different valid creators can emit different action streams for the same source/target pair.

## PPF comparison: MultiPatch and ApplyPPF

Comparison target: MultiPatch `master`, whose PPF path wraps Icarus/Paradox `ApplyPPF3.c` and `MakePPF3.c`.

| Area | MultiPatch / ApplyPPF | `rom-weaver` |
| ---- | --------------------- | ------------ |
| Apply mode | GUI apply calls `applyPPF`, which always uses APPLY mode. PPF3 undo data is skipped unless the separate command-line undo mode is used. | Normal apply always writes forward patch bytes. PPF3 undo data is parsed and reported, but not auto-applied. |
| Validation | PPF2 validates original size and the block at `0x9320`; PPF3 validates `0x9320` for BIN and `0x80A0` for GI when blockcheck is enabled. A mismatch prompts the user to continue. | Uses the same size check and validation offsets under strict checksum validation; the shared ignore mode skips the PPF2 size check and the blockcheck bytes. |
| File IDs | Supports PPF2/PPF3 `file_id.diz` trailers when the footer magic/length marker is present. | Skips PPF2 and PPF3 trailers during file parsing, including the 2-byte PPF3 trailer and padded 4-byte variant. |
| Create | Creates PPF3 with BIN image type, blockcheck enabled by default, no undo by default, and optional CLI switches for undo, validation, image type, description, and file ID. | Creates PPF3 forward patches with BIN-style blockcheck when the source is large enough. `--ppf-undo` adds undo data; there are no file-id or image-type options. |

## Notes

- If you add a new patch format, append at least one spec link (if available) and one implementation link.
- For formats without a reliable formal spec, capture behavior with cross-implementation tests and cite those implementation sources here.
