# Apply patches from the CLI

Apply one patch or an ordered chain in the terminal, handle headers and byte order, verify checksums, and validate patches without keeping an output ROM.

New to the CLI? Start with [your first apply](../tutorials/cli-first-weave.md). Each recipe uses only the flags its task needs; the [patching flags](../reference/cli.md#patching) are catalogued in the reference.

<!-- START doctoc -->
## Table of contents

- [Apply one or more patches](#apply-one-or-more-patches)
- [Patch one track of a disc](#patch-one-track-of-a-disc)
- [Apply a Dreamcast DCP patch](#apply-a-dreamcast-dcp-patch)
- [Pipe the patched ROM to another program](#pipe-the-patched-rom-to-another-program)
- [Pick one patch out of an archive](#pick-one-patch-out-of-an-archive)
- [Verify the ROM before and after](#verify-the-rom-before-and-after)
- [Apply a patch made for a headerless ROM](#apply-a-patch-made-for-a-headerless-rom)
- [Remove, add, or repair a ROM header](#remove-add-or-repair-a-rom-header)
- [Apply an N64 patch regardless of byte order](#apply-an-n64-patch-regardless-of-byte-order)
- [Validate a patch chain](#validate-a-patch-chain)
- [Bring an MSU-1 audio pack along](#bring-an-msu-1-audio-pack-along)
- [Undo a PPF patch](#undo-a-ppf-patch)
- [Where next](#where-next)

<!-- END doctoc -->

## Apply one or more patches

Apply one patch, or several in order, each on the result of the last:

```bash
rom-weaver patch apply \
  --input original.sfc \
  --patch translation.bps \
  --output translated.sfc

rom-weaver patch apply \
  --input original.sfc \
  --patch base.ips \
  --patch fixes.ups \
  --output patched.zip
```

`patch apply` is the canonical spelling; `weave` remains accepted for compatibility.

An output extension matching the ROM file inside your input or archive writes a plain ROM, so `translated.sfc` needs no `--no-compress`. Ambiguous disc-image extensions such as `.bin` still require `--no-compress` or `--compress-format`. A registered container extension such as `.zip` still compresses the result. Use `--no-compress` to force raw bytes. The [output reference](../reference/cli.md#output-and-compression) lists compression overrides and aliases.

For an ordinary file apply, omit `--output` to write a new file in the same folder, such as `original-patched.sfc`. Existing names are preserved by adding a numeric suffix. Applying a weave (a saved recipe file, `rom-weaver-weave.json`) uses the output file name stored in the weave; a weave without one still requires `--output`.

Formats that carry their own checksums are verified strictly, so a wrong original ROM stops the run - see [Fix a checksum error](fix-checksum-errors.md) when that happens.

## Patch one track of a disc

Pass the `.cue` or `.gdi` sheet (small index file listing the disc's `.bin` track files) as the input. Keep every track it names beside it. With several tracks, the patch may not pick one by checksum. Then name the track with `--target`:

```sh
rom-weaver patch apply --input game.cue --patch translation.ppf \
  --target '*Track 2*' --output patched.chd
```

The pattern matches track file names and must hit exactly one. The other tracks are carried over unchanged.

## Apply a Dreamcast DCP patch

1. Keep the Dreamcast `.gdi` or `.cue` sheet (index file listing the disc's `.bin` track files) in the same folder as every track file it lists.
2. Check that your disc matches the DCP author's required release before applying, for example with `rom-weaver checksum --input track03.bin` (check the track files listed in your sheet). DCP apply cannot verify it for you.
3. Apply the `.dcp` alone, using the sheet as the input:

```sh
rom-weaver patch apply --input game.gdi --patch hack.dcp --output patched.chd
```

For a CUE-based disc, replace `game.gdi` with the `.cue` path. DCP rebuilds the high-density data track's filesystem and selects that track automatically.

DCP cannot run in a patch chain or with cheats, an explicit `--target`, header changes, internal checksum repair, or N64 byte-order flags. It also rejects checksum guards (`--expect-in`, `--expect-out`, `--patch-input-check`, `--patch-output-check`) and stops before writing output. It rejects a `.gdi` sheet whose data track has a non-zero start offset; remove any extra bytes from the start of that track file and set its offset to `0` in the `.gdi` file.

The rebuilt track uses standard raw 2352-byte disc sectors (`MODE1/2352`), and the output sheet updates its track format entry automatically when needed.

A weave's optional cheats are skipped with a warning; its required cheats fail the apply unless you pass `--without-cheats`.

Test the resulting CHD in a compatible Dreamcast emulator. Keep the original disc and tracks until you check the result.

## Pipe the patched ROM to another program

Use `--output -` and `--no-compress` to send the patched ROM to a compressor:

```bash
rom-weaver patch apply \
  --input original.sfc \
  --patch translation.bps \
  --no-compress --output - | gzip > translated.sfc.gz
```

To have rom-weaver produce the archive itself, replace `--no-compress` with `--compress-format zip` and redirect stdout to a ZIP file. The operation finishes in temporary storage before it writes stdout. See the [binary pipeline reference](../reference/cli.md#binary-pipelines) for storage requirements and restrictions.

## Pick one patch out of an archive

Point `--patch` at an archive and `--patch-select` at the file inside it:

```bash
rom-weaver patch apply \
  --input game.chd \
  --select '*.bin' \
  --patch quality-of-life.7z \
  --patch-select 'Game (USA)/Quality of Life.ppf' \
  --no-compress \
  --output patched.bin
```

`--select` chooses the payload inside the input, `--patch-select` the file inside the patch archive. Without the second flag, `--select` applies to both, and no single pattern can match a `.bin` in the input and a `.ppf` in the patch.

Match on the path when the archive nests its patches in folders: `'*USA*/*.ppf'` works, a bare `'*USA*'` does not.

Repeat `--patch-select` once per `--patch`, in order; each binds to the `--patch` before it:

```bash
rom-weaver patch apply \
  --input game.sfc \
  --patch base.zip --patch-select base-v2.bps \
  --patch extras.zip --patch-select widescreen.bps \
  --output patched.sfc
```

## Verify the ROM before and after

When a patch page publishes the expected checksums, pin them so the run fails loudly instead of producing a broken ROM:

```bash
rom-weaver patch apply \
  --input original.sfc \
  --patch translation.bps \
  --output translated.sfc \
  --expect-in crc32=ABCD1234 \
  --expect-out sha1=0123456789abcdef0123456789abcdef01234567
```

`--expect-in` stops before patching unless the input matches; `--expect-out` fails the run unless the finished ROM matches.

## Apply a patch made for a headerless ROM

Some old cartridge dumps include a small 512-byte copier header added by backup hardware, and patches often expect it either kept or removed. By default (`--patch-header auto`), `rom-weaver` uses available checksums and the first patch to pick headered or headerless input, keeping your input's layout if unsure. `--output-header auto` keeps any required format headers and recognized SNES dump metadata. Override these defaults when the patch author specifies a layout, and add `--repair-checksum` only when the output needs its internal cartridge checksum updated:

```bash
rom-weaver patch apply \
  --input game.smc \
  --patch hack.ips \
  --output patched.sfc \
  --patch-header strip \
  --output-header strip \
  --repair-checksum
```

## Remove, add, or repair a ROM header

To change a header without patching, use the `header` commands. Each writes a new ROM and leaves the input as it is:

```bash
rom-weaver header remove -i game.smc -o game.sfc
rom-weaver header add -i game.sfc --from game.smc -o game-headered.smc
rom-weaver header repair -i game.sfc -o game-repaired.sfc
```

`header add --from` copies the header of another ROM. Use `--blank snes` or `--blank pce` instead for a 512-byte copier header of zeros. [Header commands](../reference/cli.md#header-commands) lists the flags and limits.

## Apply an N64 patch regardless of byte order

N64 ROMs come in three byte orders (`.z64` big-endian, `.v64` byte-swapped, and `.n64` little-endian), which differ in how N64 files store their bytes. A patch only applies to the byte order it was made for. The default `--n64-byte-order auto` matches your ROM to the patch's expected CRC32 checksum and converts the result back to your input's byte order, so usually there is nothing to do. Since an IPS patch carries no checksum, `auto` checks where the patch writes bytes and reports when that settles the order. Set a specific patch-input order only when the author documents it:

```bash
rom-weaver patch apply \
  --input game.n64 \
  --patch fix.bps \
  --output fixed.n64 \
  --n64-byte-order big-endian
```

The output keeps the input's byte order. The `.n64` extension above reflects that; `--n64-byte-order big-endian` selects the patch input, not the output format.

An APS (N64) patch rejects an input whose `.v64` byte-swapping differs from the ROM it was made from; see [Checksum flags](../reference/cli.md#checksum-flags).

<a id="check-patches-without-writing-anything"></a>

## Validate a patch chain

`patch validate` checks the chain without keeping an output ROM. It can create temporary files while applying the patches:

```bash
rom-weaver patch validate \
  --input original.sfc \
  --patch base.ips \
  --patch fixes.ups
```

By default, `rom-weaver` checks checksums automatically to decide which ROM each patch expects. Pass `--default-patch-basis base` if all patches were made for the unmodified game, or `previous` if each patch builds on the last one. To treat one patch differently, add `--patch-basis` after its `--patch`. The others keep the shared rule.

Pass `--independent` to check each patch separately and report every verdict. The command exits `1` if any patch fails. Use `--expect-in ALGO=HEX` to check the ROM itself.

To check a weave before you share or apply it, pass the weave in place of the patches:

```bash
rom-weaver patch validate --input original.sfc --weave rom-weaver-weave.json
```

A weave that holds its own ROM needs only `--input release.zip`. Add `--with "Name"` to include an optional patch.

## Bring an MSU-1 audio pack along

An MSU-1 audio pack (CD-quality replacement soundtrack files for Super Nintendo games) plays only when its files follow the ROM's name. Pass the pack folder with `--msu1`. The copies go beside the patched ROM as `Game (Hack).msu`, `Game (Hack)-1.pcm`, and so on:

```sh
rom-weaver patch apply -i "Game.sfc" --patch hack.bps -o "Game (Hack).sfc" --msu1 "Game MSU-1 pack/"
```

To rename a pack for a ROM you already have:

```sh
rom-weaver rename -i "Game MSU-1 pack/" --rom "Game (Hack).sfc" -o .
```

Both warn on missing tracks and bad tracks. `rename` moves the pack files; add `--mode copy` to keep them (`.zip` and `.msu1` archive inputs require `--mode copy`). [`rename`](../reference/cli.md#rename) lists the flags and checks.

## Undo a PPF patch

Use the patched ROM and the exact PPF3 patch that changed it. The patch must include undo data. Create one with `rom-weaver patch create --original original.bin --modified modified.bin -o change.ppf --ppf-undo`.

```sh
rom-weaver patch undo -i patched.bin --patch change.ppf -o restored.bin --no-compress
```

To restore from archived ROM and patch inputs and compress the result:

```sh
rom-weaver patch undo \
  -i patched.zip --select game.bin \
  --patch change.zip --patch-select change.ppf \
  -o restored.zip
```

See [compression overrides](../reference/cli.md#output-and-compression) for other formats and codecs.

Compare the restored file with the original's known checksum before you use it. If the patch lacks undo data, restore your backup instead.

The [`patch undo` reference](../reference/cli.md#undo-a-ppf3-patch) lists the inputs and limits.

## Where next

- A checksum mismatch is almost always a wrong starting file; see [Fix a checksum error](fix-checksum-errors.md).
- Record a finished run as a shareable recipe with [Weaves from the CLI](cli-bundles.md).
- Bake cheat codes into a ROM with `--code`.
- Write a weave alongside the patched ROM with `--emit-weave rom-weaver-weave.json` (warns and omits any options a weave cannot record).
- Create `rom-weaver-weave.json` with an interactive terminal wizard using `--tui` (requires an interactive terminal and rejects `--code`, `--cheat`, `--repair-checksum`, non-auto `--n64-byte-order`, `--emit-weave`, and weave inputs).
- Patch straight from a `rom-weaver-weave.json`.

The [patching flags](../reference/cli.md#patching) cover every option. `rom-weaver patch apply --help` is authoritative.
