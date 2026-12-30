# How to edit PS2 memory card saves online

Edit a PlayStation 2 save inside a memory card or save export and download an edited copy. Your original stays unchanged.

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
- [Limits and warnings](#limits-and-warnings)
- [Related](#related)

<!-- END doctoc -->

## Edit the save

1. Open [Save Editor](https://rom-weaver.com/rom-save-editor) and add the card or save file. Played it in the Emulator here? [Open it from there](edit-game-saves.md#other-ways-to-open-a-save).
2. If the card holds several saves, pick one from the buttons. A card with one game in several directories shows each directory as its own choice.
3. If it asks for the game, select **Choose game profile**, pick the game, region, and slot, then select **Open profile**.
4. Check the integrity result and any warnings. If it blocks editing, go back to a good backup.
5. Use **Find a property** to find a field, and change it.
6. Select **Preview changes**, then **Write edited copy**. If the file did not save, select **Download edited copy**.

The editor changes only the selected save.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| **The game could not be identified.** | The card does not hold a complete save of a supported game, or the save is from an unsupported title. Select **Choose game profile** and pick a listed game if you know it; otherwise only a supported save can be edited. |
| **This memory card holds N saves. Choose one.** | The card holds saves from several games. Pick the one to edit from the candidate buttons. |
| **This memory card holds N saves of this game. Choose one.** | The card holds the game in several slot directories. Pick the directory that contains your progress. |
| A `.psv` warning after editing | The edited file keeps its old signature and needs re-signing before a PS3 accepts it. Load it in an emulator or re-sign it with a suitable tool. |
| A warning that the edited save is written as `.psu` | The input was an Action Replay MAX, CodeBreaker, or SharkPort/X-Port export. Keep the `.psu` or convert it to a `.ps2` card. |
| A split card left out a save with a warning | The save has a damaged block chain. Restore a working card backup before splitting again. |
| Integrity checks fail | Restore a known-good backup. The editor does not repair damaged sections. |

## Test the edited save

Select **Choose ROM and test** to test in the browser Emulator, or use your own emulator. [Test the edited copy](edit-game-saves.md#test-the-edited-copy) covers both.

The browser's PlayStation 2 support is beta and uses bundled OpenPS2BIOS. All games share one memory card; save states are unavailable. A dropped `.psu`, `.max`, or `.cbs` is added to a copy of the shared card.

A `.ps2` card replaces it for the session. Import the card in **Saves & storage** to keep it. [Load a save from another emulator](emulator-saves-browser.md#load-a-save-from-another-emulator) explains those choices.

## Convert PS2 exports and cards

The editor reads Action Replay MAX `.max`, CodeBreaker `.cbs`, and SharkPort/X-Port `.sps` and `.xps` exports. A warning explains that these formats are read-only, so the edited copy is written as a `.psu`.

Use [Convert save](https://rom-weaver.com/convert-save) to make a card or add a save to an existing card:

1. Open [Convert save](https://rom-weaver.com/convert-save). It is the Convert page with **Saves** selected.
2. Add the `.max`, `.cbs`, `.sps`, `.xps`, `.psu`, `.psv`, or `.ps2` file.
3. Under **Convert to**, choose **PlayStation 2 memory card (.ps2)** to create a card, or **PlayStation 2 single saves (.psu)** to split a card into single saves.
4. To add the save to a card you already have, choose **PlayStation 2 memory card (.ps2)** and pick the card under **Existing save in this format (optional)**. Without one, Convert makes a new card.
5. Select **Convert**. Several `.psu` files download together as one ZIP.

[Convert game saves](convert-game-saves-browser.md#split-or-fill-a-memory-card) covers the same steps and other card formats.

## What do you need?

- A `.ps2` memory card image, normally 8 MiB, with or without ECC codes. The editor recomputes a card's ECC on output.
- Or a `.psu` single save, a PS2 `.psv` export, or an Action Replay MAX `.max`, CodeBreaker `.cbs`, or SharkPort/X-Port `.sps` or `.xps` export.
- A save file taken out of its container needs a game choice, except for the Jak, Persona, and Ratchet & Clank games.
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

[Games by platform](../reference/save-editor.md#playstation-2) lists all 25 titles, their 43 profiles, and what each one edits.

For .hack, a profile joins the system file with the twelve slot files. Persona games leave names, personas, skills, items, social links, and the date unchanged. Jak edits only the newer bank. Ratchet & Clank leaves unlock flags and gadgets unchanged.

Regions differ by game:

- Jak and Daxter, Jak II, and the three Ratchet & Clank games cover Europe and USA.
- Persona 3 and Persona 3 FES cover Europe, USA, Japan, and Korea.
- Persona 4 covers USA.

## Limits and warnings

- A memory card is 8 MiB. A `.psv` keeps its stored signature, which this editor cannot recompute. The editor warns that an edited `.psv` needs re-signing before a PS3 accepts it.
- Action Replay MAX, CodeBreaker, and SharkPort/X-Port exports are read only. An edited save is written as a `.psu`; convert it to a card when your emulator or tool needs one.
- Only the 25 listed games and their listed fields are editable. A compatible container or save size does not make an unsupported game editable.
- The browser does not re-sign PS2 `.psv` files. Re-sign them with a tool that has the PS2 key before restoring them to a PS3.

## Related

- [How to use the online game save editor](edit-game-saves.md): recognition, safety checks, and backups for every supported game.
- [Convert game saves](convert-game-saves-browser.md): turn exports into cards or split cards into `.psu` saves.
- [Save Editor support](../reference/save-editor.md#playstation-2): all 25 titles, 43 profiles, and integrity rules.
- [Patch a PS2 game](patch-ps2-games-browser.md): apply a patch to a PS2 disc image.
- [Edit a game save from the CLI](cli-save.md): the same edits from a terminal.
