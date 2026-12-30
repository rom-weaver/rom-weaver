# Edit PlayStation (PS1) memory card saves online

Edit a PlayStation game save inside a memory card file with rom-weaver's [Save Editor](https://rom-weaver.com/rom-save-editor). It covers Final Fantasy VII, VIII, IX, and Tactics.

It also covers Resident Evil, Silent Hill, and Castlevania: Symphony of the Night. The edited card downloads as a copy; files stay on your device.

<!-- START doctoc -->
## Table of contents

- [Which games work?](#which-games-work)
- [What do you need?](#what-do-you-need)
- [Edit the save](#edit-the-save)
- [Test the edited save](#test-the-edited-save)
- [Related](#related)

<!-- END doctoc -->

## Which games work?

| Game | Edits |
| --- | --- |
| Final Fantasy VII | Gil and GP |
| Final Fantasy VIII | Squall or Laguna gil |
| Final Fantasy IX | Gil and playtime |
| Final Fantasy Tactics | War funds and playtime |
| Resident Evil, Resident Evil Director's Cut | Health, ink ribbons used, playtime, poison, and special unlocks |
| Silent Hill | Health, clear count, continues, and saves |
| Castlevania: Symphony of the Night | Gold and experience |
| Tekken 3 | Character, costume, and mode unlocks, records, options, and key presets |
| CTR: Crash Team Racing | Unlocks, Adventure progress, and options |
| Tomb Raider II | Progression, level unlocks and secrets, and options |
| Gran Turismo | Credits, days, and playtime |
| Chrono Cross (US, Japan) | Gold, playtime, and each character's HP and stats |
| Tony Hawk's Pro Skater 2 (US, Europe) | Career cash, goals, medals, decks, stats, gaps, cheats, and high scores |
| Yu-Gi-Oh! Forbidden Memories (all regions) | Starchips, deck, and trunk cards |

Other supported games:

- Breath of Fire III
- Breath of Fire IV
- Crash Bandicoot
- Crash Bandicoot 2: Cortex Strikes Back
- Grandia
- Kagero: Deception II
- Rayman
- Tales of Phantasia
- Tekken
- Tekken 2
- Tony Hawk's Skateboarding

[Games by platform](../reference/save-editor.md#playstation) lists all 26. The [schema catalog](../../data/save-schemas/README.md) lists the fields for each game except Crash Bandicoot and Tales of Phantasia.

For Tony Hawk's Pro Skater 2, only career saves open. Park and replay saves do not.

## What do you need?

- The emulator's memory card file: a raw 128 KiB card such as `.mcr`, `.mcd`, or `.srm`. An emulator save state does not work.
- These card files also open, and the edited copy keeps their format: DexDrive `.gme`, Virtual Game Station `.mem` or `.vgs`, PlayStation 3 `.psv`, and PlayStation Portable `.vmp`.
- The card block that holds your save, from 1 to 15. Your emulator's memory card manager shows it.

## Edit the save

To open a save from the built-in Emulator, see [Other ways to open a save](edit-game-saves.md#other-ways-to-open-a-save). It also covers picking the game before you add the file.

1. Open [Save Editor](https://rom-weaver.com/rom-save-editor).
2. Add the memory card file. Breath of Fire III and IV saves open without a game choice. So do Tekken 2 and Tekken 3.
3. For other games, select **Choose game profile**. Pick the game, region, and card block, such as **Final Fantasy VII (USA, card block 1)**, then select **Open profile**.
4. Check the integrity result. A profile for the wrong block or region does not open.
5. Change the fields, then select **Preview changes**.
6. Select **Write edited copy**. If the file did not save, select **Download edited copy**.

Only that game's blocks change; every other save on the card stays the same. Your original file stays unchanged.

## Test the edited save

Back up the emulator's current card, then replace it with the edited copy. Load the game and check the changed values.

## Related

- [How to use the online game save editor](edit-game-saves.md): recognition, safety checks, and backups for every supported game.
- [Save containers](../reference/save-editor.md#save-containers): how the card wrappers and PlayStation 3 or Portable exports are kept.
- [Edit a game save from the CLI](cli-save.md): the same edits from a terminal.
