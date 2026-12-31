# Weaves from the CLI

Create, inspect, and apply repeatable ROM patch recipes from the terminal with `rom-weaver weave`, including optional cheat codes.

A weave is a saved recipe file (`rom-weaver-weave.json`) that bundles your patch order, expected ROM checksums, and optional cheats so others can apply them in one step.

<a id="bundles-from-the-cli"></a>

<!-- START doctoc -->
## Table of contents

- [Create a weave from local files](#create-a-weave-from-local-files)
- [Include cheats in the weave](#include-cheats-in-the-weave)
- [Write a JSON recipe file instead of flags](#write-a-json-recipe-file-instead-of-flags)
- [Parse and run a weave](#parse-and-run-a-weave)

<!-- END doctoc -->


[What a weave is](../explanation/bundles.md) explains the format. The [weave reference](../reference/cli.md#bundles) lists metadata flags and schema behavior. For browser controls, use [Share multiple ROM patches as one weave](create-bundles.md).

<a id="create-a-bundle-from-local-files"></a>

## Create a weave from local files

The checksums are calculated directly from your input files:

```bash
rom-weaver weave create \
  --input original.sfc \
  --patch translation.bps \
  --patch fixes.ips \
  --output rom-weaver-weave.json
```

To distribute the recipe and patches together, add an archive output and exclude the ROM:

```bash
rom-weaver weave create -i original.sfc --patch translation.bps \
  --output rom-weaver-weave.json --weave release.zip --no-weave-rom
```

This records the expected ROM's checksums without copying the ROM file itself into the archive. For optional patches or release metadata, each `--patch-*` option describes the preceding `--patch`.

<a id="include-cheats-in-the-bundle"></a>

## Include cheats in the weave

Add `--cheat` to record the selection beside the patches, so another machine rebuilds the same cheated ROM:

```bash
rom-weaver weave create \
  --input original.nes \
  --patch fixes.ips \
  --cheat "Infinite lives" \
  --cheat "Start with 9 keys" \
  --output rom-weaver-weave.json
```

Applying the weave bakes those cheats into the output:

```bash
rom-weaver patch apply -i original.nes --weave rom-weaver-weave.json -o patched.nes
```

To run the same weave without its cheats, add `--without-cheats`.

Each entry is looked up in the cheat database. Release binaries have it built in; a source build needs `rom-weaver setup` first. An entry still applies without the database, from the code the weave recorded. To make a cheat optional so applying the weave skips it instead of failing, set `"optional": true` on that entry inside the `cheats` array of `rom-weaver-weave.json` or a JSON recipe file (there is no CLI flag for optional cheats):

```json
{
  "cheats": [
    { "id": "cheat_5a8473f0d9d3ed2c6f75737d", "optional": true }
  ]
}
```

<a id="author-a-spec-instead-of-flags"></a>

## Write a JSON recipe file instead of flags

Write a JSON recipe file (`spec.json`) listing local file paths and optional checksums. Add `$schema` so your code editor catches typos. Then run `weave create --from` to compute and fill in the file checksums:

```json
{
  "$schema": "https://raw.githubusercontent.com/rom-weaver/rom-weaver/main/docs/rom-weaver-weave-v2.schema.json",
  "version": 2,
  "patchBasis": "auto",
  "rom": { "path": "original.sfc" },
  "patches": [
    { "path": "translation.bps", "name": "English translation" },
    { "path": "fixes.ips", "optional": true }
  ],
  "output": { "name": "translated.sfc" }
}
```

```bash
rom-weaver weave create --from spec.json --output rom-weaver-weave.json
```

`--from -` reads the JSON from standard input (`stdin`), resolving relative paths from your current folder; otherwise paths resolve from the spec file's folder. CLI flags override matching fields in the spec, and any `$schema` in the spec is preserved. A `rom` entry can use a local `path` or a `url`; a `rom` entry with only checksums and no `path` or `url` is rejected. Patch entries need local paths unless `--patch` flags replace the spec's patch list.

<a id="parse-and-run-a-bundle"></a>

## Parse and run a weave

Inspect or unpack the recipe, then apply it with your matching ROM:

```bash
rom-weaver weave parse --input release.zip
rom-weaver patch apply -i original.sfc --weave release.zip -o translated.sfc
```

Add `--output extracted` to `weave parse` to extract packaged files into a folder. On apply, use `--with GLOB` to enable optional patches and `--without GLOB` to disable any weave patch. Each matches a patch name, file name, or glob, and fails when nothing matches. Test each combination you publish against the unmodified game ROM you documented.
