# How to edit GameCube saves online

Edit a GameCube save file or memory card with rom-weaver's [Save Editor](https://rom-weaver.com/rom-save-editor). Download a checked copy that repairs checksums.

The editor works in your browser, so your original save stays unchanged.

<!-- START doctoc -->
## Table of contents

- [Which games work?](#which-games-work)
- [What do you need?](#what-do-you-need)
- [Edit the save](#edit-the-save)
- [Split a memory card into .gci files](#split-a-memory-card-into-gci-files)
- [Region and checksum notes](#region-and-checksum-notes)
- [Troubleshooting](#troubleshooting)
- [Test the edited save](#test-the-edited-save)
- [Related](#related)

<!-- END doctoc -->

## Which games work?

The editor opens 34 GameCube titles, including:

- Animal Crossing
- Final Fantasy Crystal Chronicles
- Fire Emblem: Path of Radiance
- Luigi's Mansion
- Mario Kart: Double Dash!!
- Mario Party 4, Mario Party 5, and Mario Party 6
- Paper Mario: The Thousand-Year Door
- Pikmin and Pikmin 2
- Pokémon Box: Ruby & Sapphire, Pokémon Colosseum, and Pokémon XD: Gale of Darkness
- Resident Evil Zero, Skies of Arcadia Legends, Sonic Adventure 2: Battle, and Sonic Adventure DX
- SoulCalibur II, Star Fox Adventures, Super Mario Sunshine, Super Monkey Ball, and Super Smash Bros. Melee
- Tales of Symphonia
- The Legend of Zelda: Four Swords Adventures, Majora's Mask, Ocarina of Time, Ocarina of Time Master Quest, The Wind Waker, and Twilight Princess
- 007: Agent Under Fire, Phantasy Star Online Episode I & II, TimeSplitters 2, and Wave Race: Blue Storm

[Games by platform](../reference/save-editor.md#nintendo-gamecube) lists every supported title and its profile count. Each game exposes only the fields in the [schema catalog](../../data/save-schemas/README.md); support for a save file does not imply support for every game.

## What do you need?

- One save as a `.gci`, `.gcs` (GameShark), or MaxDrive `.sav` file. The editor keeps the wrapper on the edited copy.
- Or a raw `.raw` or `.gcp` memory card image from 512 KiB to 16 MiB in power-of-two sizes. A card may hold several games' saves.
- Export the game's own save, not an emulator save state. Save states are not supported.

## Edit the save

To open a save from the built-in Emulator, or to pick the game before you add the file, see [Other ways to open a save](edit-game-saves.md#other-ways-to-open-a-save).

1. Open [Save Editor](https://rom-weaver.com/rom-save-editor).
2. Add the GameCube save or memory card file.
3. If the card holds several games, pick the save from the candidate buttons. A card that holds several saves of one game opens the first and warns you; use [Convert save](#split-a-memory-card-into-gci-files) to separate them.
4. If recognition asks for another profile, select **Choose game profile**, pick the game, region, and slot, then select **Open profile**.
5. Check the integrity result and any warnings before you change fields. Invalid checksums block editing.
6. Use **Find a property** to find a field, change it, then select **Preview changes**.
7. Select **Write edited copy**. If the file did not save, select **Download edited copy**.

Only that game's file changes on a memory card. Every other save on the card stays as it was. GameCube saves are recognized automatically by their game and maker code, so most files open without a game choice.

## Split a memory card into .gci files

A raw `.raw` or `.gcp` card can hold several saves of one game, and the editor edits only the first. Separate the card into `.gci` files to reach the others:

1. Open [Convert save](https://rom-weaver.com/convert-save).
2. Add the `.raw` or `.gcp` card, or a `.gci`, `.gcs`, or MaxDrive `.sav` file.
3. Under **Convert to**, choose **GameCube saves (.gci)**.
4. Select **Convert**. Several saves download together as one ZIP.

Then add the `.gci` you need to the Save Editor. [Convert game saves](convert-game-saves-browser.md#split-or-fill-a-memory-card) covers other card formats.

## Region and checksum notes

These GameCube games accept only some regions:

- Animal Crossing, Mario Party 5, Pikmin, and Pokémon Box: Ruby & Sapphire accept Europe and USA saves.
- Mario Party 4, Mario Party 6, and Pikmin 2 accept USA saves.
- Super Monkey Ball accepts USA and Japan saves.
- Tales of Symphonia accepts USA, Germany, and Japan saves.

GameCube Ocarina of Time covers the disc it shares with Master Quest and the Collector's Edition. GameCube Majora's Mask covers the Collector's Edition. The original The Legend of Zelda and Zelda II from the Collector's Edition are not supported.

Where a game stores a checksum, the editor verifies it before editing and repairs it in the downloaded copy. Some games keep older copies of a save. When the newest copy is damaged, the editor opens the newest valid one without a warning. In Pikmin and Pikmin 2, a file with no valid copy is not shown.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| **The game could not be identified.** | The save is from an unsupported game or region, or the file is not a GameCube save. Check the [supported regions](#region-and-checksum-notes), or select **Choose game profile** and pick a listed profile. |
| **This memory card holds N saves. Choose one.** | The card holds several games' saves. Pick the save you want from the candidate buttons. |
| A warning about several saves of one game | The card holds more than one file of that game. The editor opens the first. Split the card into `.gci` files with [Convert save](#split-a-memory-card-into-gci-files). |
| **This memory card holds N saves of this game. Choose one.** | Pick the slot or directory you want to edit. |
| Integrity checks fail | The save is damaged or incomplete. Restore a known-good backup; the editor does not repair damaged sections. |
| A `.gcs` or MaxDrive `.sav` edited copy keeps its extension | The editor preserves the wrapper and its metadata. Use that copy with the tool that reads that wrapper. |
| Pikmin or Pikmin 2 shows no file | The save has no valid copy. Restore a backup made by the game. |

## Test the edited save

Load the copy on a memory card or through your emulator, or select **Choose ROM and test** to play it in the browser. [Test the edited copy](edit-game-saves.md#test-the-edited-copy) covers both. A GameCube test runs on the Dolphin core, which may not start every commercial game.

## Related

- [How to use the online game save editor](edit-game-saves.md): recognition, safety checks, and backups for every supported game.
- [Edit Zelda saves](edit-zelda-saves-browser.md) and [edit Mario saves](edit-mario-saves-browser.md): many GameCube titles appear in these game-family guides.
- [Convert game saves](convert-game-saves-browser.md): split a memory card or change a save's wrapper.
- [Save Editor support](../reference/save-editor.md#nintendo-gamecube): all 34 titles, regions, and editable fields.
- [Edit a game save from the CLI](cli-save.md): the same edits from a terminal.
