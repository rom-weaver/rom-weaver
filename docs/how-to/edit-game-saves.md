# How to use the online game save editor

Open a game save, change supported values and download a separate copy. Your original save stays unchanged.

Keep the original until you test the result.

The [Save Editor support reference](../reference/save-editor.md) lists the exact games, layouts, and editable fields.

<!-- START doctoc -->
## Table of contents

- [Check the input file](#check-the-input-file)
- [Console saves](#console-saves)
- [Use the browser](#use-the-browser)
  - [Other ways to open a save](#other-ways-to-open-a-save)
- [Test the edited copy](#test-the-edited-copy)
- [Read the recognition result](#read-the-recognition-result)
- [Understand the safety checks](#understand-the-safety-checks)
- [Supported and unsupported data](#supported-and-unsupported-data)
- [Keep the original file](#keep-the-original-file)
- [Use the CLI](#use-the-cli)
- [Related](#related)

<!-- END doctoc -->

## Check the input file

Export the game's battery save or SRAM from your emulator. For a console game, see [Console saves](#console-saves). Do not use an emulator save state.

Check the [supported games and input sizes](../reference/save-editor.md#supported-games). A matching size alone does not prove support.

The editor also accepts the [supported save containers](../reference/save-editor.md#save-containers). Keep their original extension when you restore the edited copy.

## Console saves

Some consoles keep saves in a card or a folder rather than one battery file.

| Console | Add this | Notes |
| --- | --- | --- |
| GameCube | One save as a `.gci`, `.gcs`, or MaxDrive `.sav` file, or a raw `.raw` or `.gcp` memory card | On a card with several files of one game, the editor opens the first and warns you. [Convert the card](convert-game-saves-browser.md) to `.gci` files to edit the others. |
| PlayStation 2 | A `.ps2` memory card, a `.psu`, or a PS2 `.psv` | An edited `.psv` keeps its old signature and needs re-signing. The editor warns you. |
| PSP | The game's decrypted `SAVEDATA` data file | The editor does not decrypt saves. |
| Wii | The decrypted data file from the save, such as `GameData.bin` or `zeldaTp.dat` | The console-encrypted `data.bin` does not open. Some games ask you to choose a game profile. |

[Games by platform](../reference/save-editor.md#games-by-platform) lists the supported titles. Support covers only the listed fields of each game.

## Use the browser

1. Open [Save Editor](https://rom-weaver.com/rom-save-editor).
2. Add the game save file.
3. Select the game if recognition asks for a choice. For another supported profile, select **Choose game profile**, then **Open profile**.
4. Read the integrity results and warnings before you change any fields.
5. Use **Find a property** to find the field you need.
6. Change editable fields, then select **Preview changes**.
7. Check the change summary and select **Write edited copy**. The button then reads **Download edited copy**; select it to save the file again.

Filtering does not discard changes in hidden fields. Use [Create game saves](create-game-saves-browser.md) for a fresh supported save.

<figure class="docs-screenshot">
  <picture data-docs-screenshot-theme="light">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/save-editor-mobile-light.avif" width="1170" height="3378">
    <source type="image/avif" srcset="../screenshots/save-editor-desktop-light.avif" width="1770" height="2257">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/save-editor-mobile-light.webp" width="1170" height="3378">
    <img src="../screenshots/save-editor-desktop-light.webp" alt="Save Editor filtered to the player name with a checked LINK to HERO change in the light theme" width="1770" height="2257" loading="lazy" decoding="async">
  </picture>
  <picture data-docs-screenshot-theme="dark">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/save-editor-mobile-dark.avif" width="1170" height="3378">
    <source type="image/avif" srcset="../screenshots/save-editor-desktop-dark.avif" width="1770" height="2257">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/save-editor-mobile-dark.webp" width="1170" height="3378">
    <img src="../screenshots/save-editor-desktop-dark.webp" alt="Save Editor filtered to the player name with a checked LINK to HERO change in the dark theme" width="1770" height="2257" loading="lazy" decoding="async">
  </picture>
  <figcaption>A generated Zelda save, filtered to one property, with an edit preview. The original stays unchanged.</figcaption>
</figure>

### Other ways to open a save

If you played the game in rom-weaver's Emulator, you do not need to export its save. Under **Emulator saves**, below the drop zone, select the game.

To pick the game before you add its save:

1. Select the **Find & browse** tab above the drop zone. Type in **Search games** or pick a system.
2. Select the game's card, or its file button. For a game with several regions or card blocks, pick one from the list on the card. Then select **Open**.
3. Drop your save when the page asks for it. It opens with the game you picked.

A few games open a [new save](create-game-saves-browser.md) instead of asking for yours. For those, use the **Drop a save** tab.

## Test the edited copy

1. Select **Choose ROM and test** after the edit passes its checks.
2. In the Emulator, add the ROM for the same game and revision.
3. Check that the game loads your progress and that the changed properties work.

If the Emulator already has a compatible ROM, **Play with this save** reloads it with the edited save.

The browser keeps one pending test save across reloads. It clears that copy after a ROM opens with it or you select **Discard save**.

The compatibility check covers the platform and a linked ROM hash when available. Without that hash, check the game title yourself.

For another emulator, back up its current save, then import the downloaded copy with that emulator's save-import control.

## Read the recognition result

Choose the correct game when recognition is ambiguous. Do not force a different title to make an unsupported save appear editable.

For a catalog profile, select **Choose game profile** and choose the matching game, region, and slot. Select **Open profile** to check it. With pending edits, the editor asks before opening another profile, since that clears them. The original file stays unchanged.

The [recognition reference](../reference/save-editor.md#recognition) describes paired layouts and the result values.

## Understand the safety checks

Stop if integrity checks block editing. Restore a known-good backup; the editor does not repair damaged sections.

The [integrity reference](../reference/save-editor.md#integrity-rules) describes the checks for each game family.

## Supported and unsupported data

Check the [field tables](../reference/save-editor.md#editable-fields) before an edit. Support for a container or platform does not imply support for every game.

## Keep the original file

Keep a separate original backup. If the edited copy fails to load, restore it and record the game choice and integrity result.

## Use the CLI

[Edit a game save from the CLI](cli-save.md) covers terminal inspection, previews, and writing an edited copy.

## Related

- Game guides: [Pokémon](edit-pokemon-saves-browser.md), [Zelda](edit-zelda-saves-browser.md), [Game Boy Advance](edit-gba-saves-browser.md), [Mario](edit-mario-saves-browser.md), and [PS1 memory cards](edit-ps1-saves-browser.md).
- Console guides: [GameCube](edit-gamecube-saves-browser.md), [Nintendo DS](edit-ds-saves-browser.md), [Nintendo 64](edit-n64-saves-browser.md), [PS2 memory cards](edit-ps2-saves-browser.md), and [Super Nintendo](edit-snes-saves-browser.md).
- [Save, load, and back up emulator saves](emulator-saves-browser.md): in-game saves, save states, and backups.
- [Save Editor support](../reference/save-editor.md): exact limits and integrity rules.
- [Save Editor development](../development/save-editor.md): handler architecture and contributor flow.
