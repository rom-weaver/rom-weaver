# Play Nintendo 3DS ROMs online

Emulate decrypted Nintendo 3DS ROMs (.3ds, .cci, .zcci, .cxi, .3dsx) in your browser with ROM Weaver's [ROM Emulator](https://rom-weaver.com/rom-emulator). No uploads.

3DS emulation runs locally in Beta on the self-hosted Azahar core and reads compressed Z3DS files without unpacking them.

<!-- START doctoc -->
## Table of contents

- [What do you need?](#what-do-you-need)
- [Start a 3DS game](#start-a-3ds-game)
- [Controls and touch screen](#controls-and-touch-screen)
- [Beta limits and saves](#beta-limits-and-saves)
- [Troubleshooting](#troubleshooting)
- [Related](#related)

<!-- END doctoc -->

## What do you need?

- Your own **decrypted** Nintendo 3DS ROM as `.3ds`, `.cci`, `.cxi`, or `.3dsx`, or compressed as `.zcci`, `.zcxi`, or `.z3dsx`. A generic `.z3ds`, `.zip`, or `.7z` holding one of those files works too.
- A current browser with WebGL 2 and threaded WebAssembly (`SharedArrayBuffer`) enabled.

A `.cia` or `.zcia` file is an install package and cannot boot in the player. Convert a decrypted `.cia` to a `.cci` cartridge image first with [CIA to CCI](convert-cia-to-cci-browser.md).

## Start a 3DS game

1. Open [ROM Emulator](https://rom-weaver.com/rom-emulator).
2. Drop your decrypted 3DS ROM onto **Load a game**, or select that area to choose the file. Compressed `.zcci`, `.zcxi`, and `.z3dsx` files open without unpacking first.
3. Wait while the player loads the Azahar core. Games stream in 1 MiB pieces from your local file.
4. Select **Play** if the player prompts you to start.
5. Click or tap the lower picture directly to use the 3DS touch screen.

A Beta notice shows over the picture for 10 seconds when a 3DS game starts, or until you finish interacting with it.

## Controls and touch screen

The player stacks the upper and lower 3DS screens. Click with a mouse or tap with a finger on the lower picture to use the touch screen.

On a touch device, the on-screen pad places the Circle Pad above the D-pad and the C-stick below A, B, X, and Y, along with L, ZL, R, ZR, **Select**, and **Start**. Select **Pad** on the player bar while a game is running to show or hide it with a mouse.

On a keyboard, the default bindings are:

| 3DS control | Keys |
| --- | --- |
| A, B, X, Y | Z, X, A, S |
| L, R, ZL, ZR | Q, E, Tab, R |
| Select, Start | V, Enter |
| D-pad | Arrow keys |
| Circle pad | T, F, G, H |
| C-stick | I, J, K, L |

Connect a gamepad or open **Menu** → **Controls** to rebind any control.

## Beta limits and saves

Nintendo 3DS runs on Azahar 2127.1.1 (rebuilt from [rom-weaver/azahar](https://github.com/rom-weaver/azahar)) in Beta.

- **Decrypted ROMs only:** Encrypted cartridge (NCSD) and game-partition (NCCH) files are rejected before launch with an error message. ROM Weaver ships no console keys and cannot decrypt 3DS ROMs.
- **Performance and compatibility:** Some games run slowly, show rendering issues, or crash. **Verify boot after Apply** waits up to 90 seconds for a 3DS game.
- **Folder-based saves:** The 3DS keeps each game's in-game save as a folder of files, so 3DS in-game saves do not appear under **Emulator saves** in **Saves & storage** and single save files cannot be dropped from another emulator. Save states do not load yet, and **Resume** starts the game again after **Stop**, so save inside the game.
- **Shared save ID:** A `.3ds` or `.cci` shares its save ID with its `.zcci` or `.z3ds` compressed copy (by uncompressed SHA-1). A `.cxi` and a `.cci` of the same game keep separate IDs.

See [Emulator support](../reference/emulator-support.md#browser-emulator-systems) for every supported system and limit, or [browser limits](../explanation/local-first.md#what-this-costs-you) for memory constraints.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| **This 3DS game is encrypted, and the 3DS player can only run decrypted games.** | Decrypt the ROM using keys from your own console first, then load the decrypted `.3ds`, `.cci`, or `.zcci` file. |
| **No emulator core is available for this file.** on a `.cia` or `.zcia` | `.cia` packages cannot boot directly. Convert a decrypted `.cia` to `.cci` with [CIA to CCI](convert-cia-to-cci-browser.md). |
| The screen stays black or crashes after loading | 3DS emulation is in Beta and not every title runs yet. Confirm the ROM is decrypted, close heavy tabs, and select **Copy details** if you file a bug report. |
| **WebGL 2 is required** | Enable hardware acceleration in your browser settings, or switch to a browser with WebGL 2 support. |
| Your 3DS in-game save is missing from **Saves & storage** | 3DS in-game saves live in emulator folders and are not listed under **Emulator saves**. Keep your game data in this browser. |

## Related

- [Play and test ROMs in your browser](test-roms-in-browser.md): general controls, settings, and library playback for all systems.
- [Emulator support](../reference/emulator-support.md): every supported browser and CLI system, file formats, and limits.
- [CIA to CCI](convert-cia-to-cci-browser.md): convert a decrypted `.cia` install package into a playable `.cci` file.
- [Compress 3DS ROMs to Z3DS](convert-to-z3ds-browser.md): compress `.3ds`, `.cci`, `.cxi`, or `.3dsx` into `.zcci`, `.zcxi`, or `.z3dsx`.
- [Extract Z3DS files](extract-z3ds-browser.md): decompress `.z3ds` or `.zcci` back to `.cci`.
- [Patch a 3DS ROM](patch-3ds-roms-browser.md): apply xdelta, BPS, IPS, or UPS patches to a 3DS ROM.
