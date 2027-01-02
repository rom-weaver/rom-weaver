# How to edit PS2 memory card saves online

Edit a PlayStation 2 save inside a memory card or save export and download an edited copy. Your original file stays unchanged.

It works with 25 games, including Final Fantasy X, Persona 3 and 4, Kingdom Hearts, and Ratchet & Clank. [See which games work](#which-games-work).

You need a `.ps2` memory card, or a `.psu`, `.psv`, `.max`, `.cbs`, `.sps`, or `.xps` save. An emulator save state does not work.

<!-- START doctoc -->
## Table of contents

- [Edit the save](#edit-the-save)
- [Troubleshooting](#troubleshooting)
- [Test the edited save](#test-the-edited-save)
- [Convert PS2 exports and cards](#convert-ps2-exports-and-cards)
- [What do you need?](#what-do-you-need)
- [Which games work?](#which-games-work)
- [Related](#related)

<!-- END doctoc -->

## Edit the save

1. Open [Save Editor](https://rom-weaver.com/rom-save-editor) and add your card or save file. Played it in the Emulator here? [Open it from there](edit-game-saves.md#other-ways-to-open-a-save).
2. If the card holds several saves, pick the one you want from the buttons below it. A card with the same game in several save folders (slots) shows each folder as its own button.
3. All 25 supported games are identified automatically inside `.ps2`, `.psu`, `.psv`, `.max`, `.cbs`, `.sps`, and `.xps` files. Only an individual save file extracted outside a container needs **Choose game profile** -> **Choose a profile** -> **Open profile** (except Jak, Persona, and Ratchet & Clank).
4. Check the status badge on the file card (such as **Save data checks out** or **Valid with warnings**) and any warnings. If it says **Save data is damaged**, go back to a good backup.
5. Use **Find a property** to find a field, and change it.
6. Optionally select **Preview changes** to check your edit count, then select **Write edited copy**. Your browser downloads the `-edited` copy automatically where allowed, and the button changes to **Download edited copy** if you need to save it again.

The editor changes only the selected save.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| **The game could not be identified.** | All 25 supported games open automatically from a `.ps2` card or export container, so the card does not hold a complete save of a supported game. Only an individual save file extracted outside a container uses **Choose game profile**. |
| **This memory card holds N saves. Choose one.** | The card holds saves from several games. Pick the one to edit from the buttons below it. |
| **This memory card holds N saves of this game. Choose one.** | The card holds the game in several save folders (slots). Pick the folder that contains your progress. |
| A `.psv` warning after editing | The edited file keeps its old PS3 security signature and needs to be re-signed with a PS3 save-signing tool before a PS3 accepts it. It still loads in an emulator. |
| A warning that the edited save is written as `.psu` | The input was an Action Replay MAX, CodeBreaker, or SharkPort/X-Port export. Keep the `.psu` or convert it to a `.ps2` card. |
| A split card left out a save with a warning | The save has damaged save data on the card. Restore a working card backup before splitting again. |
| Status badge says **Save data is damaged** | Restore a known-good backup. The editor does not repair damaged sections. |

## Test the edited save

Select **Choose ROM and test** to test in the browser Emulator, or use your own emulator. [Test the edited copy](edit-game-saves.md#test-the-edited-copy) covers both.

The browser's PlayStation 2 support is beta and uses bundled OpenPS2BIOS. All games share one memory card, and there are no save state slots. A dropped `.psu`, `.max`, or `.cbs` is added to a copy of the shared card.

A `.ps2` card replaces the shared card for the session. Import the card in **Saves & storage** to keep it. [Load a save from another emulator](emulator-saves-browser.md#load-a-save-from-another-emulator) explains those choices.

## Convert PS2 exports and cards

The editor reads Action Replay MAX `.max`, CodeBreaker `.cbs`, and SharkPort/X-Port `.sps` and `.xps` exports. These formats are read-only, so the edited copy is written as a `.psu` (and the editor shows a warning).

Use [Convert save](https://rom-weaver.com/convert-save) to make a card or add a save to an existing card:

1. Open [Convert save](https://rom-weaver.com/convert-save). It is the Convert page with **Saves** selected.
2. Add the `.max`, `.cbs`, `.sps`, `.xps`, `.psu`, `.psv`, or `.ps2` file.
3. Under **Convert to**, check **Save format**: **PlayStation 2 memory card (.ps2)** is already selected for export files, and **PlayStation 2 single saves (.psu)** is already selected for `.ps2` cards.
4. To add the save to a card you already have, keep **PlayStation 2 memory card (.ps2)** and pick your card under **Existing save in this format (optional)**. Without one, Convert makes a new card.
5. Select **Convert**. Several `.psu` files download together as one ZIP; unzip the ZIP before adding a `.psu` file to the Save Editor.

[Convert game saves](convert-game-saves-browser.md#split-or-fill-a-memory-card) covers the same steps and other card formats.

## What do you need?

- A `.ps2` memory card image, normally 8 MiB, with or without error-correction data (ECC), which the editor automatically updates when saving.
- Or a `.psu` single save, a PS2 `.psv` export (needs re-signing with a PS3 save-signing tool before restoring to a PS3), or an Action Replay MAX `.max`, CodeBreaker `.cbs`, or SharkPort/X-Port `.sps` or `.xps` export.
- An individual save file extracted out of its save folder or container needs a game choice, except for the Jak, Persona, and Ratchet & Clank games.
- Do not use an emulator save state; save states are not supported.

The editor lists every supported game that has a complete save on the card. A single match opens without a choice.

## Which games work?

The editor opens 25 PlayStation 2 titles, including:

- Final Fantasy X
- Persona 3, Persona 3 FES, and Persona 4
- Kingdom Hearts and Kingdom Hearts II
- Dragon Quest: Journey of the Cursed King
- Jak and Daxter: The Precursor Legacy and Jak II
- Ratchet & Clank, Ratchet & Clank: Going Commando, and Ratchet & Clank: Up Your Arsenal
- Devil May Cry
- .hack//Infection, .hack//Mutation, .hack//Outbreak, and .hack//Quarantine
- 007: Agent Under Fire, Dead or Alive 2, Dragon Ball Z: Budokai Tenkaichi 2, Grandia II, Shin Megami Tensei: Lucifer's Call, SoulCalibur II, The Bouncer, and TimeSplitters 2

[Games by platform](../reference/save-editor.md#playstation-2) lists all 25 titles, their 43 profiles, and what each one edits. A compatible file format or size alone does not make an unlisted game editable.

For .hack, one profile edits the main system file together with all twelve save slot files. Persona games leave names, personas, skills, items, social links, and the date unchanged. Jak and Daxter and Jak II edit only the most recent internal save slot. Ratchet & Clank leaves unlock flags and gadgets unchanged.

Regions differ by game:

- Jak and Daxter, Jak II, and the three Ratchet & Clank games cover Europe and USA.
- Persona 3 and Persona 3 FES cover Europe, USA, Japan, and Korea.
- Persona 4 covers USA.

## Related

- [Play PS2 games online](play-ps2-games-browser.md): load a `.ps2` card or `.psu` save in the browser Emulator.
- [How to use the online game save editor](edit-game-saves.md): recognition, safety checks, and backups for every supported game.
- [Convert game saves](convert-game-saves-browser.md): turn exports into cards or split cards into `.psu` saves.
- [Save Editor support](../reference/save-editor.md#playstation-2): all 25 titles, 43 profiles, and integrity rules.
- [Patch a PS2 game](patch-ps2-games-browser.md): apply a patch to a PS2 disc image.
- [Edit a game save from the CLI](cli-save.md): the same edits from a terminal.
