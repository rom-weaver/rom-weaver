# Bake cheat codes into a ROM

Write supported cheat-device codes permanently into a ROM with `rom-weaver patch apply --code`. The effect needs no cheat device or emulator cheat list.

Only codes that rewrite game data or instructions in the ROM can be baked permanently. Codes that alter live memory while you play (such as infinite health or live timers) only work while running in an emulator or cheat device.

To share the same change as a patch file instead, see [Share a cheat as a patch](#share-a-cheat-as-a-patch).

<!-- START doctoc -->
## Table of contents

- [Bake one code](#bake-one-code)
- [Bake several codes](#bake-several-codes)
- [Say which console or scheme a code is for](#say-which-console-or-scheme-a-code-is-for)
- [Combine codes with a patch](#combine-codes-with-a-patch)
- [Share a cheat as a patch](#share-a-cheat-as-a-patch)
- [Use the cheat database instead of typing codes](#use-the-cheat-database-instead-of-typing-codes)
- [Build a patch from database cheats](#build-a-patch-from-database-cheats)
- [Prove what you produced](#prove-what-you-produced)
- [Related](#related)

<!-- END doctoc -->

## Bake one code

```bash
rom-weaver patch apply --input game.nes --code SXIOPO --output game-coded.nes
```

`--code` is treated as a patch: the codes are applied to the ROM and the result is written to `--output`. Your input file is not changed.

## Bake several codes

Repeat the flag:

```bash
rom-weaver patch apply \
  --input game.nes \
  --code SXIOPO \
  --code AEKPTZ \
  --output game-coded.nes
```

One flag also takes a list. Codes joined with `+`, commas, or newlines are split into single codes, so a saved list works as it is:

```bash
rom-weaver patch apply --input game.nes --code "$(cat codes.txt)" --output game-coded.nes
```

## Say which console or scheme a code is for

rom-weaver works both out from the ROM header and the code's shape. Pin them when it cannot:

```bash
rom-weaver patch apply \
  --input game.bin \
  --code 00A2-01F5 \
  --code-system genesis \
  --code-kind game-genie \
  --no-compress --output game-coded.bin
```

`--code-system` accepts `nes`, `snes`, `genesis`, `32x`, `sms`, `gamegear`, `sg1000`, `gameboy`, `gameboy-color`, `gba`, and `psx`. `psx` and `sg1000` have no built-in cheat database, so pass their codes with `--code` or inside a weave that saves the raw code. `--code-kind` accepts `auto` (the default), `game-genie`, `gameshark`/`par`, `xploder`, `pro-action-rocky`, `gold-finger`, `game-shark-v1`, `game-shark-v1-raw`, `action-replay-v3`, and `action-replay-v3-raw`.

A Master System Game Genie code works the same way:

```bash
rom-weaver patch apply \
  --input game.sms \
  --code 00A-1FA \
  --code-system sms \
  --output game-coded.sms
```

Use `--code-system gba --code-kind xploder` for raw Xploder Advance codes. Only GBA codes that patch the ROM itself can be baked (live memory/RAM writes cannot). GBA ROM-patch codes use four 8-digit hex blocks inside one `--code` value:

```bash
rom-weaver patch apply \
  --input game.gba \
  --code "00000000 18000004 0000ABCD 00000000" \
  --code-system gba \
  --code-kind xploder \
  --output game-coded.gba
```

Select `--code-kind pro-action-rocky` explicitly for NES or Famicom codes, because its eight hex digits look like other NES formats.

Use `game-shark-v1` for encrypted GameShark or Action Replay v1/v2 code blocks, and `action-replay-v3` for encrypted Action Replay or GameShark v3 blocks. Only use the matching `-raw` kind when the code block is already decrypted. Keep every line of a multi-line code block inside one `--code` value; `rom-weaver` rejects the block unless its writes land inside the cartridge ROM.

SNES Gold Finger codes use `--code-kind gold-finger`, which auto-detection recognizes from their 14-character format (`XX` marks an unused byte). Codes that target save memory (SRAM) are rejected.

Use `--code-system psx --code-kind xploder` for plain PlayStation constant-write codes. The input must be an uncompressed PlayStation executable (`PS-X EXE`) so `rom-weaver` can map memory addresses to file offsets. Encrypted and conditional ("if/when") codes only work at runtime.

## Combine codes with a patch

`--code` works alongside `--patch`, so a hack and a code can land in one run:

```bash
rom-weaver patch apply \
  --input game.nes \
  --patch translation.bps \
  --code SXIOPO \
  --output game-final.nes
```

The codes are applied after the last patch. A patch that carries a source checksum still sees the ROM it was built for, and a code wins over a patch that changes the same byte. Code offsets are computed against the input ROM, so `--code` cannot be combined with `--patch-header strip` or `--n64-byte-order`.

## Share a cheat as a patch

`patch create` accepts the same `--code`, `--code-system`, and `--code-kind` flags in place of `--modified`. The result is an ordinary patch that holds only the cheat's byte writes, so it can be shared without the ROM and applied by a patcher that supports its format:

```bash
rom-weaver patch create \
  --original game.nes \
  --code SXIOPO \
  --output infinite-lives.ips
```

The format follows the output extension, or `--format`. Applying the patch to the clean ROM gives the same bytes as baking the code directly.

An extended SOLID header records the codes in its comment when you do not write one, so the patch says what it does:

```bash
rom-weaver patch create \
  --original game.nes \
  --code SXIOPO \
  --solid-game "Example Game" \
  --solid-hack "Infinite lives" \
  --solid-extended \
  --output infinite-lives.solid
```

## Use the cheat database instead of typing codes

Release binaries have the cheat database built in. With a source build such as `cargo install`, install the built-in cheat lists (`cheats` shards beside the game-identify packs) once:

```bash
rom-weaver setup
```

Every cheat flag finds the built-in or installed cheat lists by default. `--cheat-database DIR` and `$ROM_WEAVER_CHEAT_DATABASE` point somewhere else.

See what the database has for a ROM:

```bash
rom-weaver cheat list --input game.nes
```

Each row shows an ID, whether it can be baked (`rom` works, `unsupported` cannot), the raw code, and a description.

Bake the entries you want:

```bash
rom-weaver patch apply \
  --input game.nes \
  --cheat "Infinite lives" \
  --cheat cheat_5a8473f0d9d3ed2c6f75737d \
  --output game-coded.nes
```

Select by ID when a description names more than one entry; the run fails rather than guessing. Selecting an `unsupported` entry fails and names it.

If two `rom` cheats try to write different values to the same byte, the run stops with a conflict error (`cheat_write_conflict`). Add `--allow-cheat-conflicts` to let the last one win.

## Build a patch from database cheats

```bash
rom-weaver patch create --original game.nes --cheat "Infinite lives" --output cheats.ips
```

Only `rom` entries can go in a patch. Select each entry with `--cheat`; repeat the flag for several entries. Plain CLI output reports how many selected entries were skipped in its summary message, while `--json` lists their descriptions under `details.skipped_cheats`. Without `--cheat`, provide `--modified`, `--patch`, or `--code`.

## Prove what you produced

Hash the result so you can tell the baked ROM apart from the clean one later:

```bash
rom-weaver checksum --input game-coded.nes --algo sha256
```

Keep the clean ROM. A later patch may expect the unmodified ROM. If it carries that source checksum, it will reject a changed file.

## Related

- [CLI reference](../reference/cli.md#cheats): the `cheat` command and the shared cheat flags.
- [CLI reference](../reference/cli.md#extras): `--code` beside the other patching extras.
- [Create patches from the CLI](cli-create.md): the rest of the create workflow.
- [Cheat database reference](../reference/cheat-database.md): the directory layout, delivery classes, and match classes.
- [Apply patches from the CLI](cli-apply.md): the rest of the apply workflow.
- [How patching works](../explanation/how-patching-works.md): why the exact starting bytes matter.
