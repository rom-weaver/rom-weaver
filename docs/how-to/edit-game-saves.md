# How to use the online game save editor

Open a game save in your browser, change supported values, and download a separate copy. Your original save stays unchanged.

Use your game's normal in-game save file (often called a battery save or `.sav`/`.srm`), not an emulator save state. Keep the original until you test the result.

The [Save Editor support reference](../reference/save-editor.md) lists every supported game, format, and editable field.

<!-- START doctoc -->
## Table of contents

- [Use the browser](#use-the-browser)
  - [Other ways to open a save](#other-ways-to-open-a-save)
- [Test the edited copy](#test-the-edited-copy)
- [Check the input file](#check-the-input-file)
- [Console saves](#console-saves)
- [Read the recognition result](#read-the-recognition-result)
- [Understand the safety checks](#understand-the-safety-checks)
- [Supported and unsupported data](#supported-and-unsupported-data)
- [Keep the original file](#keep-the-original-file)
- [Use the CLI](#use-the-cli)
- [Related](#related)

<!-- END doctoc -->

## Use the browser

1. Open [Save Editor](https://rom-weaver.com/rom-save-editor).
2. Add your game's normal in-game save file (not an emulator quick-save state).
3. If the editor asks which game the save is from, pick it. To pick a different game yourself, select **Choose game profile**, pick the game from the **Game profile** dropdown, and select **Open profile**.
4. Check the save status badge—such as **Save data checks out** or **Valid with warnings**—and read any warnings before changing fields.
5. Use **Find a property** to search for the field you want, such as money or lives.
6. Change editable fields, then select **Preview changes**.
7. Check the change summary and select **Write edited copy**. This creates the file and starts the download where your browser allows it. The button then changes to **Download edited copy** if you need to save another copy.

Filtering does not clear changes in hidden fields. Use [Create game saves](create-game-saves-browser.md) to make a brand-new save for supported games.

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

If you played the game in ROM Weaver's Emulator, you do not need to export its save. Under **Emulator saves**, below the drop zone, select the game.

To pick the game before you add its save:

1. Select the **Find & browse** tab above the drop zone. Type in **Search games** or pick a system.
2. Select the game's card, or its file button (such as **File 1**). If a game has several regions or memory card slots, pick the one you want from the dropdown on the card, then select **Open**.
3. Drop your save when the page asks for it. It opens with the game you picked.

A few games open a [new save](create-game-saves-browser.md) instead of asking for yours. For those, use the **Drop a save** tab to edit your own file.

## Test the edited copy

1. Select **Choose ROM and test** after the edit passes its checks.
2. In the Emulator, add the ROM for the same game and version.
3. Check that the game loads your progress and that your changed values work.

If the Emulator already has a matching ROM loaded, the button reads **Play with this save** and reloads it with your edited save.

The browser keeps one pending test save across reloads. It clears that copy after a ROM opens with it, or when you select the **×** button next to the file name under **Save to load** (labeled **Discard save** for screen readers).

The compatibility check verifies the console and, when known, the exact game version. If the exact version is not checked, verify the game title yourself.

For another emulator, back up its current save first. Then import the downloaded copy with that emulator's save-import control.

## Check the input file

Export your game's normal in-game save file (often called a battery save or `.sav`/`.srm`) from your emulator. Do not use an emulator save state. For a console save on a memory card or folder, see [Console saves](#console-saves).

Check the [supported games and input sizes](../reference/save-editor.md#supported-games). A matching file size alone does not guarantee support.

The editor also accepts [supported save containers](../reference/save-editor.md#save-containers), such as memory cards and cheat-device save files. Keep their original extension when you restore the edited copy.

## Console saves

Some consoles keep saves in a memory card file or folder rather than one battery save file.

| Console | Add this | Notes |
| --- | --- | --- |
| GameCube | One save as a `.gci`, `.gcs`, or MaxDrive `.sav` file, or a raw `.raw` or `.gcp` memory card | If a card holds several saves for one game, the editor opens the first and warns you. [Convert the card](convert-game-saves-browser.md) to `.gci` files to edit the others. |
| PlayStation 2 | A `.ps2` memory card, a `.psu`, or a PS2 `.psv` | An edited `.psv` keeps its old console signature and must be re-signed with a PS2 or PS3 save tool before a PS3 will load it. The editor warns you. |
| PSP | The game's decrypted `SAVEDATA` file (exported with a PSP save tool, not copied encrypted) | The editor does not unlock encrypted saves. |
| Wii | The decrypted data file from the save, such as `GameData.bin` or `zeldaTp.dat` (exported with a Wii save manager) | Console-encrypted `data.bin` files copied straight from an SD card do not open. Some games ask you to choose a game profile. |

[Games by platform](../reference/save-editor.md#games-by-platform) lists the supported titles. Only the listed fields of each game can be edited.

## Read the recognition result

Pick the game that actually made your save when multiple matches appear. Do not force a different title just to make an unsupported save appear editable.

To pick a game manually, select **Choose game profile**, choose the matching game, region, and slot from the **Game profile** dropdown (**Choose a profile**), then select **Open profile**. If you already have pending edits, the editor asks before switching so you do not lose them. Your original file stays unchanged.

The [recognition reference](../reference/save-editor.md#recognition) explains how game matching works and what each status means.

## Understand the safety checks

Stop if the safety check shows **Save data is damaged** or blocks editing. Restore a working backup; the editor cannot repair damaged save data.

The [integrity reference](../reference/save-editor.md#integrity-rules) describes the checks for each game family.

## Supported and unsupported data

Check the [field tables](../reference/save-editor.md#editable-fields) before editing. Support for a save container or console does not mean every game on it is supported.

## Keep the original file

Keep a separate copy of your original save. If the edited copy fails to load, restore your backup and note the game choice and save status.

## Use the CLI

[Edit a game save from the CLI](cli-save.md) covers inspecting, previewing, and editing saves from a terminal.

## Related

- Game guides: [Pokémon](edit-pokemon-saves-browser.md), [Zelda](edit-zelda-saves-browser.md), [Game Boy Advance](edit-gba-saves-browser.md), [Mario](edit-mario-saves-browser.md), and [PS1 memory cards](edit-ps1-saves-browser.md).
- Console guides: [GameCube](edit-gamecube-saves-browser.md), [Nintendo DS](edit-ds-saves-browser.md), [Nintendo 64](edit-n64-saves-browser.md), [PS2 memory cards](edit-ps2-saves-browser.md), and [Super Nintendo](edit-snes-saves-browser.md).
- [Save, load, and back up emulator saves](emulator-saves-browser.md): in-game saves, save states, and backups.
- [Save Editor support](../reference/save-editor.md): exact limits and safety rules.
- [Save Editor development](../development/save-editor.md): handler architecture and contributor flow.
