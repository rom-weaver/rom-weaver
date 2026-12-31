# Edit PlayStation (PS1) memory card saves online

Edit a PlayStation save inside its memory card file and download an edited copy of the card. Files stay on your device.

It works with 26 games, including Final Fantasy VII, VIII, IX, and Tactics, Resident Evil, Silent Hill, and Castlevania: Symphony of the Night. [See which games work](#which-games-work).

You need your emulator's memory card file, such as `.mcr`, `.mcd`, or `.srm`. An emulator save state does not work.

<!-- START doctoc -->
## Table of contents

- [Edit the save](#edit-the-save)
- [Test the edited save](#test-the-edited-save)
- [What do you need?](#what-do-you-need)
- [Which games work?](#which-games-work)
- [Related](#related)

<!-- END doctoc -->

## Edit the save

1. Open [Save Editor](https://rom-weaver.com/rom-save-editor). Played the game in the Emulator here? Add your card or [open it from Emulator saves](edit-game-saves.md#other-ways-to-open-a-save).
2. Most PlayStation games (22 of 26) ask you to pick the game, region, and card block (1 to 15, shown in your emulator's memory card manager). For the fastest match, open the **Find & browse** tab first, type the game in **Search games**, pick your **Region and card block**, select **Open**, and then drop your memory card. Or drop the card first, select **Choose game profile**, pick your game, region, and block from **Choose a profile**, and select **Open profile**.
3. Check the status badge on the file card (such as **Save data checks out** or **Valid with warnings**). A profile for the wrong block or region does not open, and **Save data is damaged** means you should go back to a good backup.
4. Use **Find a property** to find a field, and change it.
5. Optionally select **Preview changes** to check your edit count, then select **Write edited copy**. Your browser downloads the `-edited` copy automatically where allowed, and the button changes to **Download edited copy** if you need to save it again.

Only that game's blocks change; every other save on the card stays the same. Your original file stays unchanged.

## Test the edited save

Select **Choose ROM and test** to play the edited card in the browser Emulator, or load it in your own emulator after backing up your current card. [Test the edited copy](edit-game-saves.md#test-the-edited-copy) covers both.

## What do you need?

- The emulator's memory card file: a standard 128 KiB PS1 memory card file such as `.mcr`, `.mcd`, or `.srm`. An emulator save state does not work.
- Other memory card files also open and keep their format: DexDrive `.gme`, Virtual Game Station `.mem` or `.vgs`, and PlayStation Portable `.vmp`.
- Single-save exports also open (always in card block 1) and keep their format: PlayStation 3 `.psv`, `.mcs`, `.ps1`, and Action Replay `.psx`.
- The card block that holds your save, from 1 to 15.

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

[Games by platform](../reference/save-editor.md#playstation) lists all 26 games. The [supported fields list](../../data/save-schemas/README.md) lists the fields for each game.

For Tony Hawk's Pro Skater 2, only career saves open. Park and replay saves do not.

Breath of Fire III, Breath of Fire IV, Tekken 2, and Tekken 3 open without a game choice. The other 22 games ask you to choose.

## Related

- [How to use the online game save editor](edit-game-saves.md): recognition, safety checks, and backups for every supported game.
- [Save containers](../reference/save-editor.md#save-containers): how memory card formats and PlayStation 3 or Portable exports are kept.
- [Edit a game save from the CLI](cli-save.md): the same edits from a terminal.
