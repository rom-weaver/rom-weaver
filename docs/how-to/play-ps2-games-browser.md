# Play PS2 games online in your browser

Emulate PlayStation 2 (PS2) ISO, BIN/CUE, and CHD discs in your browser with ROM Weaver's [ROM Emulator](https://rom-weaver.com/rom-emulator). No uploads or BIOS files needed.

PS2 emulation runs locally on your device in Beta using a bundled open-source BIOS.

<!-- START doctoc -->
## Table of contents

- [What do you need?](#what-do-you-need)
- [Start a PS2 game](#start-a-ps2-game)
- [Beta limits and performance](#beta-limits-and-performance)
- [Controls and sticks](#controls-and-sticks)
- [Memory card saves](#memory-card-saves)
- [Troubleshooting](#troubleshooting)
- [Related](#related)

<!-- END doctoc -->

## What do you need?

- Your own PlayStation 2 disc dump as `.iso`, a `.cue` sheet with its `.bin` tracks, `.chd`, `.cso`, or `.zso`. A `.zip` or `.7z` archive containing the disc works too.
- A current desktop or mobile browser with WebGL 2 and threaded WebAssembly (`SharedArrayBuffer`) enabled.
- Enough free memory and browser storage for a multi-gigabyte disc image.

You do not need a PlayStation 2 BIOS file. ROM Weaver bundles [OpenPS2BIOS](https://github.com/rom-weaver/OpenPS2BIOS) from its own origin.

## Start a PS2 game

1. Open [ROM Emulator](https://rom-weaver.com/rom-emulator).
2. Drop your `.iso`, `.chd`, or `.cue` and `.bin` files onto **Load a game**, or select that area to pick them. If an archive holds several files, choose the disc.
3. Wait while the player loads the core and reads the disc. PlayStation 2 `.chd` files open directly without unpacking, even when inside a `.zip` or `.7z`.
4. Select **Play** if the player prompts you to start.
5. Play using your keyboard, a connected gamepad, or the on-screen pad. Select **Menu** to adjust audio, controls, or core options.

A Beta notice appears over the picture when a PS2 game starts. It closes after 10 seconds, or later if you interact with it.

## Beta limits and performance

PlayStation 2 runs on the TabStationToo core in Beta. Some commercial games run slowly, show graphics glitches, or fail to start.

- **No save state slots:** Save inside the game to the virtual memory card. **Stop** keeps your place, and **Resume** returns to it. On a computer, hiding the tab [also keeps it](emulator-saves-browser.md#go-back-to-a-game-you-left).
- **No speed controls:** Rewind, fast forward, and slow motion are unavailable on PS2.
- **Boot-check limit:** If you enable **Verify boot after Apply** after patching a PS2 disc, the check waits up to 90 seconds.
- **Large disc memory:** A paused game over 128 MiB closes automatically if you start another workflow (such as Apply or Compress) on another page. Progress since your last in-game save is lost if the game closes before saving.

See [Emulator support](../reference/emulator-support.md#browser-emulator-systems) for the full list of supported systems and limits, and [browser limits](../explanation/local-first.md#what-this-costs-you) for memory and storage constraints.

## Controls and sticks

PlayStation 2 uses a PlayStation controller layout with dual analog sticks, L1, L2, R1, R2, **Select**, and **Start**. The on-screen pad appears automatically on touch screens and hides when a gamepad is connected.

- To open the pad with a mouse while a game is running, select **Pad** on the player bar or turn **Show the pad** to **On** in **Menu** → **Controls**.
- To press L3 or R3 while steering on touch, turn on **Double-tap a stick to press it in** under **Menu** → **Controls**, or use the **L3** and **R3** buttons beside each stick.
- To remap keyboard keys or gamepad buttons, open **Menu** → **Controls**.

## Memory card saves

All PlayStation 2 games in the browser share one 8 MiB virtual memory card stored with your other emulator saves. Exporting or deleting that entry in **Saves & storage** (in the sidebar, or under **Settings**) affects every PS2 game.

- **Load an existing save:** Drop a `.psu`, `.max`, or `.cbs` export onto the Emulator with or before your disc to add it to a copy of the shared card. Drop a `.ps2` memory card image to replace the shared card for the current session.
- **Keep an imported save:** Open **Saves & storage** and import the `.ps2` card or export there so it replaces the stored card permanently.
- **Back up or sync:** Export the shared card from **Saves & storage** before clearing browser data. Local-folder sync saves it as `ps2-memory-card.ps2` at the saves folder root, and WebDAV sync uses `ps2-memory-card`.

See [Save, load, and back up emulator saves](emulator-saves-browser.md) for backup and sync steps, or [Edit PS2 memory card saves](edit-ps2-saves-browser.md) to edit supported games inside a `.ps2` card or export.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| The game runs slowly, freezes, or fails to start | PS2 emulation is in Beta and not every game runs at full speed. Close heavy browser tabs and try a desktop browser. If it fails to start, select **Copy details** to include in a bug report. |
| Save states, rewind, or fast forward are missing | PS2 games have no save state slots or speed controls. Save inside the game to the shared memory card. Or select **Stop** to keep your place. |
| A dropped `.ps2` or `.psu` save did not stick after reloading | A dropped card or export plays on a session copy when a shared card already exists. Import it in **Saves & storage** to keep it. |
| **PlayStation 2 memory card (wrong size)** in **Saves & storage** | The stored card had an invalid size, so the game started with a blank card. Export or delete the wrong-size copy and import a valid 8 MiB `.ps2` card. |
| **WebGL 2 is required** | Enable hardware acceleration in your browser settings, or switch to a browser with WebGL 2 support. |
| The tab runs out of memory or storage on a large DVD | Close other tabs and free disk space. Avoid Incognito or private windows, which cap browser storage in RAM. |

## Related

- [Play and test ROMs in your browser](test-roms-in-browser.md): general controls, settings, and library playback for all systems.
- [Emulator support](../reference/emulator-support.md): every supported browser and CLI system, file formats, and limits.
- [Patch a PS2 game](patch-ps2-games-browser.md): apply xdelta or PPF patches to a PS2 ISO, BIN/CUE, or CHD.
- [Edit PS2 memory card saves](edit-ps2-saves-browser.md): edit 25 supported PS2 titles inside `.ps2`, `.psu`, `.max`, `.cbs`, and `.psv` saves.
- [Compress ISO or BIN/CUE to CHD](convert-to-chd-browser.md): shrink PS2 discs to CHD before playing.
- [Save, load, and back up emulator saves](emulator-saves-browser.md): export, restore, and sync saves across devices.
