# Edit a game save from the CLI

Use the `save` commands to inspect a game save, preview a change, and write an edited copy. The examples below use Pokémon Emerald.

The [Save Editor reference](../reference/save-editor.md) lists every supported game and its editable fields. For browser steps, see [How to use the online game save editor](edit-game-saves.md#use-the-browser).

Keep a backup before you edit. Use the game's in-game save file (such as a `.sav` or `.srm` battery or memory-card save), not an emulator quick-save state.

<!-- START doctoc -->
## Table of contents

- [Identify and inspect the save](#identify-and-inspect-the-save)
- [Read and preview a field change](#read-and-preview-a-field-change)
- [Write and check the edited copy](#write-and-check-the-edited-copy)

<!-- END doctoc -->

## Identify and inspect the save

Identify the file without changing it:

```bash
rom-weaver save identify game.sav
```

If more than one game matches, pick the one you played with `--game`. For Generation III, the IDs are `pokemon-ruby`, `pokemon-sapphire`, `pokemon-emerald`, `pokemon-firered`, and `pokemon-leafgreen`.

A PlayStation 2 memory card stores each game save in a named folder inside the card file. When a card holds more than one save for the same game, `save identify` lists each one as `GAME_ID@FOLDER` (for example `kingdom-hearts-ps2@BESCES-50968-97`). Pass that full value to `--game` to edit that folder, or pass plain `GAME_ID` to edit the first one. An unknown folder name stops with a list of the available folders.

Check which save slot is active, whether its checksums (digital fingerprints) pass, and which fields you can edit:

```bash
rom-weaver save inspect game.sav --game pokemon-emerald
```

Only change fields marked as editable. If the save or its backup copy is damaged, restore a working backup first because the editor cannot repair corrupted saves.

## Read and preview a field change

Read the current money value:

```bash
rom-weaver save get game.sav trainer.money --game pokemon-emerald
```

Preview an edit without writing a file:

```bash
rom-weaver save set game.sav trainer.money=999999 \
  --game pokemon-emerald --dry-run
```

Check the reported field and new value. You can pass several `FIELD=VALUE` pairs at once; the command checks all of them before changing anything.

To print a machine-readable JSON list of every field's ID, data type, and min/max limits (useful for scripts, while `save inspect` is for reading):

```bash
rom-weaver save export-schema game.sav --game pokemon-emerald
```

## Write and check the edited copy

Write to a new file:

```bash
rom-weaver save set game.sav trainer.money=999999 \
  --game pokemon-emerald --output edited.sav
```

If the output file already exists, add `--force` to overwrite it. You cannot write directly over the input file. When you pass `--output`, `rom-weaver` always writes the output file. If you leave out `--output`, it chooses a new file beside the original (such as `game-edited.sav`), and writes nothing if the save already holds those values.

Read the value from the new file to confirm it:

```bash
rom-weaver save get edited.sav trainer.money --game pokemon-emerald
```

Load the edited copy in your emulator or flashcart. Check the changed field in-game before replacing your working save, and keep the original backup.
