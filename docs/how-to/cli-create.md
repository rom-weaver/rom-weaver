# Create patches from the CLI

Build a patch from an original ROM and a modified one, or convert a patch to another format, and test the result before publishing it. New to the CLI? Start with [your first apply](../tutorials/cli-first-weave.md).

<!-- START doctoc -->
## Table of contents

- [Create a patch](#create-a-patch)
- [Convert a patch to another format](#convert-a-patch-to-another-format)
- [Pipe the patch to another program](#pipe-the-patch-to-another-program)
- [Test what you built](#test-what-you-built)
- [Where next](#where-next)

<!-- END doctoc -->

## Create a patch

Build a patch from an original ROM and a changed one:

```bash
rom-weaver patch create \
  --original original.gba \
  --modified modified.gba \
  --format bps \
  --output release.bps
```

For a SOLID patch with game and author metadata:

```bash
rom-weaver patch create \
  --original original.sfc \
  --modified translated.sfc \
  --output translation.solid \
  --solid-system SNES \
  --solid-game "Example Game" \
  --solid-hack "English Translation" \
  --solid-version 1.0 \
  --solid-author "Example Team"
```

To create a patch from cheat codes instead of a changed ROM, see [Share a cheat as a patch](bake-cheat-codes.md#share-a-cheat-as-a-patch).

## Convert a patch to another format

Pass the patch and the clean ROM it was made for. The output extension picks the new format:

```bash
rom-weaver convert release.ips \
  --original original.gba \
  --output release.bps
```

To merge several patches into one, use `patch create` and repeat `--patch` in the order they apply:

```bash
rom-weaver patch create \
  --original original.gba \
  --patch translation.ips \
  --patch bugfix.ips \
  --output combined.bps
```

`patch create` also has the format options, such as `--ppf-undo`, and works with a single `--patch` too. Apply both the old and the new patch to the clean ROM and [compare the results](#test-what-you-built).

IPS records nothing about the ROM it expects, so converting from IPS with the wrong ROM can succeed and produce a broken patch. Check the ROM against the author's checksum first.

## Pipe the patch to another program

Set the patch format explicitly and use `--output -`:

```bash
rom-weaver patch create \
  --original original.gba \
  --modified modified.gba \
  --format bps --output - | gzip > release.bps.gz
```

The [binary pipeline reference](../reference/cli.md#binary-pipelines) lists storage requirements and incompatible options.

## Test what you built

Apply the created patch to the clean Original, then compare the rebuilt file with Modified:

```bash
rom-weaver patch apply -i original.gba --patch release.bps -o rebuilt.gba
rom-weaver checksum -i rebuilt.gba --algo sha256
rom-weaver checksum -i modified.gba --algo sha256
```

The SHA-256 values must match. Test the rebuilt file in the emulator or hardware you support. `patch validate` checks the values stored in the patch. It cannot compare with a separate Modified file, so keep the reconstruction check above.

## Where next

- Unsure which format to publish in? [Pick a patch format](../explanation/patch-formats.md).
- Ship several patches with checksums and ordering as one file: [Weaves from the CLI](cli-bundles.md).
- Run `rom-weaver patch create --help` for every flag; the [CLI reference](../reference/cli.md) covers shared behavior.
