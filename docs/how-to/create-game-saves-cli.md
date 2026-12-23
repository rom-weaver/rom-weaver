# Create game saves with the CLI

Use `save create` to write a fresh save or a copy of an existing save template. Fresh saves are available for some profiles; see the [save editor reference](../reference/save-editor.md).

Use a game-made template for Pokémon. The command validates the save structure before it writes the output.

<!-- START doctoc -->
## Table of contents

- [Create a fresh Super Mario World or Zelda save](#create-a-fresh-super-mario-world-or-zelda-save)
- [Use an existing save as a template](#use-an-existing-save-as-a-template)

<!-- END doctoc -->

## Create a fresh Super Mario World or Zelda save

List the supported game IDs and their generation support:

```bash
rom-weaver save list-games
```

Create a file at a new output path:

```bash
rom-weaver save create --game zelda-a-link-to-the-past -o link.srm
```

Inspect the generated file:

```bash
rom-weaver save inspect link.srm
```

The file contains one `LINK` slot with three hearts and no acquired equipment. The other two slots are empty.

`save list-games` marks seven IDs as `fresh or template`. They cover five games:

- Super Mario World: `super-mario-world` or `super-mario-world-schema`
- The Legend of Zelda: A Link to the Past: `zelda-a-link-to-the-past` or `zelda-a-link-to-the-past-file-1-schema`
- Super Mario 64: `super-mario-64-canonical-eeprom-mario-a`
- Mario Kart 64: `mario-kart-64`
- GoldenEye 007: `goldeneye-007-canonical-eeprom-file-1`

The two Super Mario World IDs write identical bytes, and so do the two A Link to the Past IDs. They differ in what later edits can change. Use the File 1 ID, the one that ends in `-schema`, to edit only File 1 and its backup and preserve the other files. For A Link to the Past, the File 1 ID takes raw numeric codes and name glyphs instead of named equipment and inventory choices. The [save generation reference](../reference/save-editor.md#save-generation) compares both choices. Every other ID requires a template.

Create a fresh Super Mario World file with its checked initial overworld state:

```bash
rom-weaver save create --game super-mario-world -o mario.srm
```

## Use an existing save as a template

Create a validated copy without changing any properties:

```bash
rom-weaver save create --template game.sav -o copy.sav
```

Add `--game GAME_ID` if the template matches more than one game. For example:

```bash
rom-weaver save create --template red.sav --game pokemon-red -o copy.sav
```

Preview a field change before creating the output:

```bash
rom-weaver save create --template game.sav trainer.money=999999 --dry-run
```

Create the edited file:

```bash
rom-weaver save create --template game.sav trainer.money=999999 -o rich.sav
```

The output must differ from the template. A container wrapper stays in place; use the template's extension for the output. `--force` permits replacement of an existing output file. It never permits replacement of the template.

Inspect the output, then import it through the emulator's battery-save import control and load the game to check the result.

The [support reference](../reference/save-editor.md) lists the games and fields. For the browser procedure, use [Create saves in the browser](create-game-saves-browser.md).
