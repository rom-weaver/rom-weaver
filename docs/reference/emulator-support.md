# Emulator support: consoles and formats

Consoles, file formats, cores, bundled BIOS files, save rules, and limits for ROM Weaver's browser emulator and CLI testing.

To play games in the browser, start with [Play and test ROMs](../how-to/test-roms-in-browser.md), or open a console guide for [PlayStation 2](../how-to/play-ps2-games-browser.md), [GameCube and Wii](../how-to/play-gamecube-wii-games-browser.md), or [Nintendo 3DS](../how-to/play-3ds-roms-browser.md). For terminal boot checks, see [Test a ROM from the CLI](../how-to/test-roms-cli.md).

<!-- START doctoc -->
## Table of contents

- [Browser emulator systems](#browser-emulator-systems)
- [Platforms without a browser core](#platforms-without-a-browser-core)
- [Browser requirements and bundled files](#browser-requirements-and-bundled-files)
- [Disc images, archives, and compressed ROMs](#disc-images-archives-and-compressed-roms)
- [Browser save behavior and save IDs](#browser-save-behavior-and-save-ids)
  - [Browser save IDs](#browser-save-ids)
  - [Versions of a game](#versions-of-a-game)
  - [Apply boot-check timeouts](#apply-boot-check-timeouts)
- [Native CLI testing cores](#native-cli-testing-cores)

<!-- END doctoc -->

## Browser emulator systems

The [ROM Emulator](https://rom-weaver.com/rom-emulator) page ships 22 WebAssembly emulator cores covering 26 systems. All files stay on your device.

| System | Core | File formats | Status and limits |
| --- | --- | --- | --- |
| Nintendo Entertainment System (NES) | `fceumm` | `.nes` | Supported. ZIP and 7z archives open directly. |
| Nintendo Famicom Disk System | `fceumm` | `.fds` | Supported. Uses bundled [FreeDiskSysROM](https://github.com/rom-weaver/FreeDiskSysROM) BIOS (`disksys.rom`). Needs a valid `*NINTENDO-HVC*` disk signature. |
| Super Nintendo (SNES) | `snes9x` | `.sfc`, `.smc` | Supported. Accepts MSU-1 audio packs (`.msu`, `.pcm`, `.msu1`, or ZIP). |
| Game Boy | `gambatte` | `.gb` | Supported. |
| Game Boy Color | `gambatte` | `.gbc` | Supported. |
| Game Boy Advance (GBA) | `mgba` | `.gba` | Supported. |
| Nintendo Virtual Boy | `beetle_vb` | `.vb`, `.vboy` | Supported. |
| Nintendo 64 (N64) | `mupen64plus_next` | `.z64`, `.n64`, `.v64` | Supported. Separate `.eep`, `.sra`, `.fla`, and `.mpk` saves can be dropped together. |
| Nintendo DS | `melonds` | `.nds` | Supported. Stacked screens; tap or click the lower screen for touch input. |
| Nintendo 3DS | `azahar` | `.3ds`, `.cci`, `.cxi`, `.3dsx`, `.zcci`, `.zcxi`, `.z3dsx` | **Beta.** Decrypted ROMs only. Reads `.zcci`, `.zcxi`, and `.z3dsx` compressed. `.cia` and `.zcia` cannot boot. Folder-based saves cannot be imported or exported in **Saves & storage**. |
| Nintendo GameCube | `dolphin` | `.iso`, `.gcm`, `.dol`, `.rvz`, `.wia`, `.gcz`, `.ciso` | Supported (commercial compatibility varies). Streams 1 MiB pieces on demand. Uses bundled `dolphin-sys.zip`. Needs WebGL 2 and threaded WebAssembly. |
| Nintendo Wii | `dolphin` | `.iso`, `.gcm`, `.rvz`, `.wia`, `.gcz`, `.ciso` | **Beta.** No Wii game has been tested yet. `.wbfs` files are not accepted directly; convert to `.iso` or `.rvz` first. Upright Wii Remote controls only (no pointer, Nunchuk, or Classic Controller). Saves cannot be loaded or imported. |
| Sony PlayStation (PS1) | `pcsx_rearmed` | `.chd`, `.cue` + `.bin`, `.iso`, `.img`, `.pbp`, `.m3u` | Supported. Reads `.chd` directly; multi-track discs bundle into a ZIP for CD audio; multi-disc PBPs bundle up to 5 discs. Starts with a digital pad (switch to analog in **Controller Port Devices**). |
| Sony PlayStation 2 (PS2) | `tabstationtoo` | `.iso`, `.cue` + `.bin`, `.chd`, `.cso`, `.zso` | **Beta.** Uses bundled [OpenPS2BIOS](https://github.com/rom-weaver/OpenPS2BIOS). Reads `.chd` directly (including inside ZIP and 7z); `.cso` and `.zso` extract to `.iso` first. All games share one memory card. No save state slots, rewind, fast forward, or slow motion. |
| Sony PSP | `ppsspp` | `.iso`, `.cso`, `.zso`, `.pbp`, `.chd` | Supported. Uses bundled `ppsspp-assets.zip`. `.cso`, `.zso`, and `.chd` extract to `.iso` first. Shared memory stick; single save files cannot be dropped. |
| Sega Master System | `smsplus` | `.sms` | Supported. |
| Sega Game Gear | `genesis_plus_gx` | `.gg` | Supported. |
| Sega Mega Drive / Genesis | `genesis_plus_gx` | `.md`, `.gen`, `.smd`, `.bin`, `.chd` | Supported. Reads `.chd` directly. |
| Sega 32X | `picodrive` | `.32x` (or 32X-header `.bin`, `.md`, `.gen`) | Supported. |
| Sega Saturn | `yabause` | `.cue` + `.bin`, `.iso`, `.img`, `.mdf`, `.chd` | Supported. Single-threaded core. Uses bundled [SaturnOpenBios](https://github.com/rom-weaver/saturn-open-bios) and starts with the 4 MB RAM expansion cartridge enabled. `.chd` extracts first. |
| Atari 2600 | `stella2014` | `.a26` | Supported. Core reads no in-game save files. |
| Atari 7800 | `prosystem` | `.a78` | Supported. Core reads no in-game save files. |
| Atari Lynx | `handy` | `.lnx` | Supported. Core reads no in-game save files. |
| NEC PC Engine / TurboGrafx-16 / SuperGrafx | `mednafen_pce` | `.pce`, `.tg16`, `.sgx` | Supported for HuCard cartridges only. PC Engine CD has no browser core. |
| SNK Neo Geo Pocket & Color | `mednafen_ngp` | `.ngp`, `.ngc`, `.ngpc`, `.npc` | Supported. |
| Bandai WonderSwan & Color | `mednafen_wswan` | `.ws`, `.wsc`, `.pc2` | Supported. |

Every system above also accepts ROMs inside `.zip` and `.7z` archives. For single-file `.cso` or `.zso` containers, ROM Weaver extracts the `.iso` first before launching the core. Wii `.wbfs` files are refused directly by the Emulator; convert them to `.iso` or `.rvz` first.

## Platforms without a browser core

ROM Weaver does not ship browser EmulatorJS cores for these systems:

- Sega CD (Mega-CD)
- Sega Dreamcast
- NEC PC Engine CD

Converting, patching, or identifying a ROM does not imply browser emulator support. See [Supported formats](formats.md) for patch, archive, and disc-conversion coverage.

## Browser requirements and bundled files

Every shipped browser core requires WebGL 2. The ROM Weaver browser runtime and all 21 threaded cores (every core except single-threaded Sega Saturn `yabause`, with no non-threaded fallback builds vendored) require `SharedArrayBuffer` and a cross-origin isolated page (COOP/COEP headers). Without cross-origin isolation, ROMs that use the browser runtime fail with `"requires SharedArrayBuffer and cross-origin isolation"`, and the 21 threaded cores fail to start.

ROM Weaver serves all cores and required system files from its own origin, so you do not supply console BIOS files in the browser:

| System | Bundled asset | Purpose |
| --- | --- | --- |
| PlayStation 2 | [OpenPS2BIOS](https://github.com/rom-weaver/OpenPS2BIOS) | Console startup BIOS and shared memory card support |
| Sega Saturn | [SaturnOpenBios](https://github.com/rom-weaver/saturn-open-bios) | Console startup BIOS (`saturn_bios.bin`) |
| Famicom Disk System | [FreeDiskSysROM](https://github.com/rom-weaver/FreeDiskSysROM) | Disk System BIOS (`disksys.rom`) |
| GameCube and Wii | `dolphin-sys.zip` | Dolphin fonts, game settings, and shaders (GPL-2.0-or-later; [core notice](https://rom-weaver.com/emulatorjs/NOTICE)) |
| PlayStation Portable | `ppsspp-assets.zip` | PPSSPP fonts and system assets |

On-demand streaming reads 1 MiB pieces from the local file for GameCube, Wii, Nintendo 3DS, PlayStation, and Sega Saturn disc images, and reads PlayStation 2 discs in pieces on demand, so those discs are not copied whole into browser memory. PSP discs and ZIP-bundled multi-track discs load whole into memory.

When **Keep an offline copy** is enabled in **Settings**, the offline download caches all 22 browser cores and their bundled system files. A paused game larger than 128 MiB closes automatically if you start another workflow (such as Apply or Compress) or add more than 1 GiB of files on another page.

## Disc images, archives, and compressed ROMs

- **CHD discs:** PlayStation, PlayStation 2, and Mega Drive/Genesis `.chd` files pass straight to the core without unpacking. PlayStation 2 `.chd` files also play packed when extracted from a `.zip` or `.7z`. CHDs for other consoles (including Sega Saturn and PSP) unpack first.
- **Multi-track CDs:** Multi-track PlayStation and Sega Saturn discs are bundled into a `.zip` holding the `.cue` sheet and all track files so CD audio works. Single-track `MODE1/2048` and `MODE2/2048` `.bin` discs reach the core as `.iso`.
- **PlayStation 1 and PSP `.pbp`:** Single-disc and multi-disc PlayStation 1 PBPs (up to 5 discs) extract into an M3U playlist `.zip` so you can switch discs in **Menu**. Large multi-disc PBPs can exceed browser memory or storage. A PSP PBP passes straight to `ppsspp` without extracting its `DATA.PSAR`. See [PBP disc images](formats.md#pbp-disc-images) for container validation and audio layout rules.
- **GameCube and Wii discs:** The `dolphin` core reads `.iso`, `.gcm`, `.dol`, `.rvz`, `.wia`, `.gcz`, and `.ciso` directly without unpacking or running a full-disc SHA-1 pass. Homebrew and one commercial GameCube game have been tested; other commercial games may not run. No Wii game has been tested yet.
- **Nintendo 3DS files:** The `azahar` core (Azahar 2127.1.1 rebuilt from [rom-weaver/azahar](https://github.com/rom-weaver/azahar)) reads `.zcci`, `.zcxi`, and `.z3dsx` compressed without unpacking. Generic `.z3ds` files map to their compressed subtype from the payload header. Encrypted NCSD and NCCH images are blocked before launch because ROM Weaver ships no console keys. `.cia` and `.zcia` install packages cannot boot; convert a decrypted `.cia` with [CIA to CCI](../how-to/convert-cia-to-cci-browser.md).
- **Emulator extension mapping:** Disc cores preserve real extensions (`.iso`, `.cue`, `.img`, `.mds`, `.mdf`, `.ccd`, `.gdi`, `.toc`, `.pbp`, `.m3u`, `.zip`, plus `.bin` on PS1, PS2, and Saturn); `.cso` and `.zso` containers extract to `.iso` before reaching the core. For Saturn `.bin`, `.img`, and `.mdf`, EmulatorJS synthesizes a raw 2352-byte cue sheet.

## Browser save behavior and save IDs

How each system stores in-game saves and states in the browser:

| System group | In-game saves | Save states | Speed controls (FF, slow, rewind) |
| --- | --- | --- | --- |
| Cartridge systems (NES, FDS, SNES, GB, GBC, GBA, VB, N64, DS, Master System, Game Gear, Mega Drive, 32X, PC Engine, NGP, WonderSwan) | Per-ROM SRAM with recent-saves list; drop external saves to import | 9 browser slots + auto save | Supported |
| PlayStation (PS1), Sega Saturn | Per-disc memory card / RAM with recent-saves list; drop external saves to import | 9 browser slots + auto save (Saturn states do not restore the 4 MB RAM cartridge) | Supported |
| GameCube | Per-region `.gci` card folder (no recent-saves list); drop `.gci`, `.gcs`, `.sav`, `.gcp`, or Dolphin `MemoryCardA*.raw` / `MemoryCardB*.raw` | 9 browser slots + compressed auto save | Supported |
| PlayStation 2 (PS2) | One shared 8 MiB memory card for all games (no recent-saves list); drop `.ps2`, `.psu`, `.max`, `.cbs` | Auto save from **Stop** only, no slots | Not supported |
| PlayStation Portable (PSP) | One shared memory stick folder (no recent-saves list); single save files cannot be dropped | 9 browser slots + auto save | Supported |
| Nintendo 3DS | Folder-based saves (not listed in **Saves & storage**; cannot drop single save files) | 9 browser slots + auto save, but the core does not load them yet | Supported |
| Nintendo Wii | Console storage folders; saves cannot be loaded or imported | 9 browser slots + compressed auto save | Supported |
| Atari 2600, Atari 7800, Atari Lynx | No in-game save files | 9 browser slots + auto save | Supported |

The auto save is the state that **Resume** returns to. **Stop** makes one, and so does [leaving a running game](../how-to/emulator-saves-browser.md#go-back-to-a-game-you-left). You can [change when](../how-to/emulator-saves-browser.md#choose-when-it-auto-saves):

| System | While you play | When you leave on a computer | When you leave on a phone or tablet |
| --- | --- | --- | --- |
| Cartridge systems, Atari, PlayStation, Saturn | Every minute, or the interval you choose. Less often for states over 8 MiB | Yes | Yes |
| PSP | No | Yes | No |
| GameCube, Wii | No | If you hide the tab or open another page, and stay away for the few seconds that compression takes | No |
| PlayStation 2, Nintendo 3DS | No | No | No |

### Browser save IDs

The Emulator stores saves under a 40-character ID rather than the file name. For most systems, that ID is the ROM's SHA-1 (after opening an archive). These systems share one save ID across formats:

| System | Formats that share a save | What the ID covers |
| --- | --- | --- |
| PlayStation, Saturn | Track 1 BIN, one BIN of all tracks, CHD with compressed hunks, single-disc PBP, and an archive of any of these | Every whole 8-sector hunk of the first track up to the end of its ISO volume. Audio tracks are excluded. |
| GameCube | ISO, GCM, RVZ, WIA, GCZ, CISO, and an ISO in an archive | The disc header, main executable, file table, and 8 evenly spaced 128 KiB pieces of file data. |
| PSP | ISO, CSO, and CHD | The SHA-1 of the ISO. |
| Nintendo 3DS | CCI or `.3ds` and its `.zcci` or `.z3ds`; CXI and its `.zcxi`; 3DSX and its `.z3dsx` | The SHA-1 of the uncompressed file. |
| PlayStation 2 | Every game | Shared ID. All PS2 games share one memory card. |

A patch gives a disc a new ID when it changes a covered byte. A GameCube patch that leaves the executable, file table, and sampled pieces unchanged shares the original's save.

These files keep their own separate ID:

- Uncompressed CHDs, CHD v4 or older, differential CHDs needing a parent, and CHDs with stored subcode or non-standard hunk sizes.
- Images with 2048-byte sectors, such as a PlayStation `.iso` (which lacks raw BIN bytes).
- Multi-disc PlayStation PBPs (keyed by full PBP SHA-1).
- A CXI and a CCI of the same 3DS game.

An older single-format save moves to the shared ID automatically the next time you load that file, unless the shared ID already has a save or the file had several conflicting saves.

### Versions of a game

Two ROMs with different save IDs can still be versions of the same game. The Emulator [offers to copy a save](../how-to/emulator-saves-browser.md#start-a-hack-with-the-original-games-save) when both ROMs share a game key:

| System | What names the game |
| --- | --- |
| Game Boy Advance, Nintendo DS, Nintendo 64 | The 4-character game code without its region letter |
| Game Boy, Game Boy Color | The header title and, when present, the maker code without its region letter |
| Super Nintendo | The internal header title |
| Mega Drive, Genesis, 32X | The serial number without its revision |
| Master System, Game Gear | The product code |
| PlayStation | The program ID in `SYSTEM.CNF` (such as `SLUS_005.94`); regions differ |
| Saturn | The product number |

A ROM patched on **Apply** also matches the original ROM's save. A hack that rewrites the header field above, a PlayStation PBP, or a system omitted from the table (such as NES) does not auto-match. PlayStation 2 games share one memory card so they need no copy, and GameCube saves stay on the player's own memory card.

### Apply boot-check timeouts

When **Verify boot after Apply** runs a hidden boot check, each core uses a visible-tab timeout:

| System | Boot-check timeout |
| --- | --- |
| PlayStation 2, Nintendo 3DS | 90 seconds |
| GameCube, Wii | 45 seconds |
| All other supported browser systems | 15 seconds |

For Dolphin boot failures, the boot check reports the core's own error text under **Blank or crashed**.

## Native CLI testing cores

The optional native emulator runtime for `rom-weaver test` runs headless RetroArch boot smoke tests on Linux x86-64, macOS (Intel and Apple Silicon), and Windows x64. It captures a frame after a fixed frame count with no controller input or interactive window.

It ships 22 libretro cores. Unlike the browser emulator, it includes `pokemini` (Pokémon Mini) and `beetle_supergrafx` (SuperGrafx), supports CD extensions on `genesis_plus_gx` and `beetle_pce_fast` when you pass `--system-dir` firmware, and does **not** include GameCube/Wii (`dolphin`) or PlayStation 2 (`tabstationtoo`).

| Core ID | Platform | File extensions |
| --- | --- | --- |
| `fceumm` | NES / Famicom Disk System | `.nes`, `.fds`, `.unf`, `.unif` |
| `gambatte` | Game Boy / Game Boy Color | `.gb`, `.gbc` |
| `mgba` | Game Boy Advance | `.gba` |
| `snes9x` | Super Nintendo | `.smc`, `.sfc`, `.swc`, `.fig`, `.bs`, `.st` |
| `mupen64plus_next` | Nintendo 64 | `.n64`, `.v64`, `.z64` |
| `melonds` | Nintendo DS | `.nds` |
| `azahar` | Nintendo 3DS | `.3ds`, `.3dsx`, `.cci`, `.cxi` |
| `beetle_vb` | Virtual Boy | `.vb`, `.vboy` |
| `pokemini` | Pokémon Mini | `.min` |
| `pcsx_rearmed` | PlayStation | `.cue`, `.img`, `.mdf`, `.pbp`, `.cbn`, `.m3u`, `.chd`, `.iso`, `.exe` |
| `ppsspp` | PlayStation Portable | `.cso`, `.elf`, `.iso`, `.pbp`, `.prx` |
| `genesis_plus_gx` | Mega Drive / Genesis / Sega CD | `.md`, `.gen`, `.smd`, `.cue`, `.iso`, `.chd`, `.m3u` |
| `smsplus` | Master System / Game Gear | `.sms`, `.gg` |
| `picodrive` | Sega 32X | `.32x` |
| `yabause` | Sega Saturn | `.cue`, `.iso`, `.chd` |
| `beetle_pce_fast` | PC Engine / TurboGrafx-16 / CD | `.pce`, `.cue`, `.chd`, `.m3u` |
| `beetle_supergrafx` | SuperGrafx | `.sgx`, `.cue`, `.chd`, `.m3u` |
| `beetle_ngp` | Neo Geo Pocket / Color | `.ngp`, `.ngc`, `.ngpc`, `.npc` |
| `beetle_wswan` | WonderSwan / Color | `.ws`, `.wsc` |
| `stella` | Atari 2600 | `.a26` |
| `prosystem` | Atari 7800 | `.a78`, `.cdf` |
| `handy` | Atari Lynx | `.lnx`, `.lyx` |

Run `rom-weaver emulator info` to inspect installed cores, extensions, and required firmware on your machine. Procedures: [Test a ROM from the CLI](../how-to/test-roms-cli.md).
