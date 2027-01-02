# Play GameCube and Wii games online

Emulate GameCube and Wii (Beta) ISO, RVZ, GCM, and DOL files in your browser with ROM Weaver's [ROM Emulator](https://rom-weaver.com/rom-emulator). No uploads or installs.

Discs stream locally on demand with bundled Dolphin system files, so you do not need to unpack a whole RVZ into memory.

<!-- START doctoc -->
## Table of contents

- [What do you need?](#what-do-you-need)
- [Start a GameCube or Wii game](#start-a-gamecube-or-wii-game)
- [Compatibility and Wii Beta limits](#compatibility-and-wii-beta-limits)
- [Controls](#controls)
- [Memory cards and saves](#memory-cards-and-saves)
- [Troubleshooting](#troubleshooting)
- [Related](#related)

<!-- END doctoc -->

## What do you need?

- Your own GameCube dump as `.iso`, `.gcm`, `.rvz`, `.wia`, `.gcz`, or `.ciso`, or a standalone `.dol` executable.
- Or your own Wii dump as `.iso`, `.gcm`, `.rvz`, `.wia`, `.gcz`, or `.ciso`. A `.zip` or `.7z` holding the disc works too.
- A current browser with WebGL 2 and threaded WebAssembly (`SharedArrayBuffer`) enabled.

The Emulator does not load `.wbfs` files directly. Convert a single `.wbfs` or split `.wbfs`/`.wbf1` set to `.iso` first with [Convert WBFS to ISO](convert-wbfs-to-iso-browser.md), or compress to `.rvz` with [ISO to RVZ](convert-to-rvz-browser.md). You do not need extra Dolphin system files; ROM Weaver serves `dolphin-sys.zip` from its own origin.

## Start a GameCube or Wii game

1. Open [ROM Emulator](https://rom-weaver.com/rom-emulator).
2. Drop your disc image or `.dol` file onto **Load a game**, or select that area to pick it.
3. Wait while the player loads the Dolphin core and its bundled system files. `.iso`, `.gcm`, `.rvz`, `.wia`, `.gcz`, and `.ciso` files stream in 1 MiB pieces on demand without unpacking the whole disc.
4. Select **Play** if the player prompts you to start, and give the core a few seconds to translate game code before the first picture appears.
5. Play with your keyboard, a gamepad, or the on-screen pad. Select **Menu** to change controls, picture settings, save states, or core options.

## Compatibility and Wii Beta limits

GameCube and Wii run on the self-hosted [Dolphin](https://github.com/rom-weaver/dolphin) WebAssembly core.

- **GameCube compatibility:** Homebrew and one commercial game have been tested; other commercial games may run slowly or fail to start.
- **Wii is in Beta:** No Wii game has been tested yet. A Beta notice shows over the picture for 10 seconds when a Wii disc loads.
- **Boot-check limit:** If you enable **Verify boot after Apply** after patching a disc, the check waits up to 45 seconds and shows Dolphin's own failure message under **Blank or crashed** if the disc cannot start.
- **Large disc memory:** A paused disc larger than 128 MiB closes automatically when you start another job (such as Apply or Compress) on another page. Save inside the game before leaving the player.

See [Emulator support](../reference/emulator-support.md#browser-emulator-systems) for every supported browser system and [browser limits](../explanation/local-first.md#what-this-costs-you) for device memory limits.

## Controls

Each console gets its own on-screen pad on touch screens (or when you select **Pad** on the player bar while a game is running):

- **GameCube:** Stick, C-stick, D-pad, A, B, X, Y, L, R, Z, and **Start**.
- **Wii:** An upright Wii Remote layout with A, B, 1, 2, **−**, **Home**, **+**, **Shake**, D-pad, and **Tilt**. Pointer aiming, Nunchuk, and Classic Controller are not mapped.

Connect a gamepad or open **Menu** → **Controls** to customize button bindings.

## Memory cards and saves

GameCube and Wii handle saves differently in the browser:

- **GameCube saves:** Stored in the player's own per-region memory card folder. ISO, GCM, RVZ, WIA, GCZ, and CISO copies of the same disc share one save ID, so compressing or extracting a disc keeps your progress.
- **Load a GameCube save:** Drop a `.gci`, `.gcs`, MaxDrive `.sav`, `.gcp`, or a Dolphin raw card named `MemoryCardA*.raw` or `MemoryCardB*.raw` (such as `MemoryCardA.USA.raw`; other `.raw` names are treated as disc tracks) onto the Emulator with or before your disc. If the player's card already holds a save with the same name, the dropped file plays as a preview without replacing your stored save.
- **Sync and states:** Local-folder sync writes a GameCube game's memory card as `<game>.srm`, and **Stop** compresses the large save state automatically so you can **Resume**. On a computer, hiding the tab [auto saves your place](emulator-saves-browser.md#go-back-to-a-game-you-left) the same way.
- **Wii saves:** Wii stores each save as a folder in console storage, so Wii saves cannot be loaded or imported.

See [Save, load, and back up emulator saves](emulator-saves-browser.md) for backup steps, or [Edit GameCube saves](edit-gamecube-saves-browser.md) to edit 34 supported GameCube games.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| A message mentioning **requires SharedArrayBuffer and cross-origin isolation** | Open ROM Weaver in a current browser that supports cross-origin isolation. If self-hosting, send the COOP and COEP headers listed in [Self-hosting](../hosting/self-hosting.md). |
| **WebGL 2 is required** | Enable hardware acceleration in your browser settings, or switch to a browser with WebGL 2 support. |
| Your Wii game is in `.wbfs` format (single or split `.wbf1` parts) | The Emulator refuses `.wbfs` files directly. Convert to `.iso` first with [Convert WBFS to ISO](convert-wbfs-to-iso-browser.md), or compress to `.rvz` with [ISO to RVZ](convert-to-rvz-browser.md). |
| A dropped GameCube save plays as a preview | The player's memory card already holds a save with the same name, so your stored save is protected from being overwritten. |
| A Wii save will not load or import | Wii saves cannot be loaded or imported in the browser Emulator. |
| A commercial game stays black or crashes | Not every commercial GameCube or Wii title runs in the WebAssembly Dolphin build yet. Select **Copy details** on the error screen if you report the issue. |

## Related

- [Play and test ROMs in your browser](test-roms-in-browser.md): general controls, settings, and library playback for all systems.
- [Emulator support](../reference/emulator-support.md): every supported browser and CLI system, file formats, and limits.
- [Patch a GameCube or Wii game](patch-gamecube-wii-games-browser.md): apply xdelta or BPS patches to an ISO, RVZ, or WBFS disc.
- [Edit GameCube saves](edit-gamecube-saves-browser.md): edit 34 supported GameCube games inside `.gci`, `.gcs`, `.sav`, `.raw`, and `.gcp` files.
- [Compress ISO to RVZ](convert-to-rvz-browser.md): shrink GameCube and Wii discs into RVZ before playing.
- [Convert WBFS, GCZ, WIA, or CISO to ISO](convert-wbfs-to-iso-browser.md): unpack split WBFS sets or other disc containers.
