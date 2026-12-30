# Create game saves with the CLI

Use `save create` to write a brand-new save or a validated copy of an existing save file. Only a few games can be created from scratch; see the [save editor reference](../reference/save-editor.md).

For Pokémon, start from an existing save file created in the game itself. The command checks that the save file is valid before writing it.

For the browser steps, use [Create saves in the browser](create-game-saves-browser.md).

<!-- START doctoc -->
## Table of contents

- [Create a fresh Super Mario World or Zelda save](#create-a-fresh-super-mario-world-or-zelda-save)
- [Use an existing save as a template](#use-an-existing-save-as-a-template)

<!-- END doctoc -->

## Create a fresh Super Mario World or Zelda save

List the supported game IDs and see which ones can create a fresh save:

```bash
rom-weaver save list-games
```

Create a fresh Zelda save at a new output path, optionally setting starting fields like rupees:

```bash
rom-weaver save create --game zelda-a-link-to-the-past slot_1.resources.rupees=999 -o link.srm
```

Inspect the generated file:

```bash
rom-weaver save inspect link.srm
```

The file starts with one `LINK` slot holding three hearts, 999 rupees, and no acquired equipment. The other two slots are empty. Copy `link.srm` into your emulator's saves folder (or use its load/import save option) to play it.

`save list-games` marks seven IDs as `fresh or template`. They cover five games:

- Super Mario World: `super-mario-world` or `super-mario-world-schema`
- The Legend of Zelda: A Link to the Past: `zelda-a-link-to-the-past` or `zelda-a-link-to-the-past-file-1-schema`
- Super Mario 64: `super-mario-64-canonical-eeprom-mario-a`
- Mario Kart 64: `mario-kart-64`
- GoldenEye 007: `goldeneye-007-canonical-eeprom-file-1`

Use `super-mario-world` or `zelda-a-link-to-the-past` for normal editing with item names. Only use the `-schema` IDs if you want low-level editing of Slot 1 alone without touching Slots 2 and 3. Both IDs for a game write the same starting save, though the Zelda `-schema` ID expects raw numeric codes instead of item names. The [save generation reference](../reference/save-editor.md#save-generation) compares both choices. Every other game ID requires a template.

Create a fresh Super Mario World save file starting at the beginning of the game:

```bash
rom-weaver save create --game super-mario-world -o mario.srm
```

## Use an existing save as a template

Create a validated copy of an existing save without changing any fields:

```bash
rom-weaver save create --template game.sav -o copy.sav
```

Add `--game GAME_ID` if the template matches more than one game:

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

The output path must be different from the template. If your template uses an emulator wrapper format (such as a DeSmuME `.dsv` or GameShark `.sps` file), give `-o` the same file extension so the output keeps that format. Add `--force` to replace an existing output file, though it never overwrites the template itself.

Inspect the output, then copy it into your emulator's saves folder (or use its import save option) and load the game to check the result.

The [support reference](../reference/save-editor.md) lists all supported games and fields.
