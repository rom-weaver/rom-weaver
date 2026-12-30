# Play and test ROMs online: browser emulator

Emulate, play, and test local ROMs and patched games before downloading them. Open [ROM Emulator](https://rom-weaver.com/rom-emulator) to play local games through EmulatorJS.

Play games for these systems:

- Nintendo: NES, Famicom Disk System, SNES, Game Boy, Game Boy Color, GBA, Virtual Boy, Nintendo 64, DS, 3DS, GameCube, Wii
- Sega: Master System, Game Gear, Mega Drive, 32X, Saturn
- Atari: 2600, 7800, Lynx
- NEC: PC Engine, TurboGrafx-16, SuperGrafx
- SNK: Neo Geo Pocket and Color
- Bandai: WonderSwan and WonderSwan Color
- Sony: PlayStation, PlayStation 2, PSP

Your ROM stays on your device; no upload or account is required.

To verify the exact file a patch requires, use [Checksum](checksum-roms-browser.md) to compare its hash with the author's expected value, or [Identify](identify-roms-browser.md) to look up a known game, region, and revision. Playing a game successfully does not verify its checksum.

If you need a practice file, open [guided ROM Emulator](https://rom-weaver.com/rom-emulator?guide=play). It loads a tiny homebrew NES ROM from this project.

<a id="play-and-test-a-rom-in-your-browser"></a>

<!-- START doctoc -->
## Table of contents

- [Check platform support](#check-platform-support)
- [Load a ROM](#load-a-rom)
- [Play a weave](#play-a-weave)
- [Use the on-screen pad](#use-the-on-screen-pad)
- [Change emulator settings](#change-emulator-settings)
- [Test an Apply result](#test-an-apply-result)
- [Check that an Apply result boots](#check-that-an-apply-result-boots)
- [Play with an MSU-1 audio pack](#play-with-an-msu-1-audio-pack)
- [Switch games or stop](#switch-games-or-stop)
- [Use saves and fullscreen](#use-saves-and-fullscreen)
  - [Start a hack with the original game's save](#start-a-hack-with-the-original-games-save)
- [Load a save from another emulator](#load-a-save-from-another-emulator)
- [Export and restore a save](#export-and-restore-a-save)
- [Keep tested ROMs across visits](#keep-tested-roms-across-visits)
- [Play ROMs from a local folder](#play-roms-from-a-local-folder)
- [Play ROMs from your own server](#play-roms-from-your-own-server)
  - [Search your server](#search-your-server)
  - [Choose what to do with a file](#choose-what-to-do-with-a-file)
- [Keep saves on your own server](#keep-saves-on-your-own-server)
  - [Sync saves and settings](#sync-saves-and-settings)
- [Disable save storage](#disable-save-storage)
- [Fix a game that does not start](#fix-a-game-that-does-not-start)

<!-- END doctoc -->

## Check platform support

1. Check [browser emulator support](../reference/formats.md#browser-emulator-support) for your game's platform and the bundled core limitations.
2. For Dreamcast or Sega CD games, use an emulator for that platform. Converting, patching, or identifying a ROM does not mean the browser player supports it.
3. Keep the original ROM and use a copy when testing a patch.

## Load a ROM

1. Open [ROM Emulator](https://rom-weaver.com/rom-emulator).
2. Drop a ROM onto **Load a game**, or select that area to choose a file.
3. If the player shows **START GAME**, select it. Touch devices can require this tap before playback starts.
4. Use the control bar under the game, or above it on a touch device. **Menu** pauses the game and opens beside it. Select **Resume**, or **Menu** again, to go back.

   The menu has these sections: **Play**, **Save states**, **In-game save**, **Picture**, **Capture**, **Controls**, **Cheats**, and **Core options**. A narrow player picks the section from a list. **Find a setting** searches all of them.

Switching apps or tabs, or locking the screen, pauses the game and its sound. Both resume when you return, if the game was playing. In Safari, the sound can stay off until your next tap after you return. On iPhone and iPad, the game keeps its sound in silent mode.

You can also add a ZIP or 7z archive. If the archive contains several ROMs, choose one to play. A disc sheet and its tracks count as one choice.

A Sony PlayStation, Sega Mega Drive, or Genesis CHD opens without extraction. So does a PlayStation 2 CHD. A CHD identified as Sega CD or Mega-CD has no bundled core and does not play. The emulator core reads the CHD directly, so a multi-track CD plays as one file.

A CHD for any other platform, including Saturn, is extracted first. A `.chd` inside a ZIP or 7z archive works too. It is extracted into one track file, except a PlayStation 2 CHD.

A PlayStation or Saturn disc with more than one track sometimes has to be extracted, such as from an archive. It then reaches the player as a ZIP of its cue sheet and tracks. The core needs the cue sheet to find the CD audio. The player unpacks the ZIP into memory. Such a disc needs more memory than a single-track one.

A GameCube game runs on the Dolphin core. Add its disc image or DOL file; [Browser emulator support](../reference/formats.md#browser-emulator-support) lists the accepted formats and limits.

Wii, Nintendo 3DS, and PlayStation 2 support is in beta. Some games may run slowly or not work. For each of their games, the player shows a notice over the picture until you dismiss it. No Wii game has been tested yet, and Wii saves cannot be loaded or imported.

On a touch screen, a Nintendo 3DS game has a circle pad above the D-pad. A C-stick sits under A, B, X, and Y. It also has L, ZL, R, ZR, **Select**, and **Start**. Tap or click the lower picture to use the 3DS touch screen. On a keyboard:

| 3DS control | Keys |
| --- | --- |
| A, B, X, Y | Z, X, A, S |
| L, R, ZL, ZR | Q, E, Tab, R |
| Select, Start | V, Enter |
| D-pad | Arrow keys |
| Circle pad | T, F, G, H |
| C-stick | I, J, K, L |

PlayStation 2 games run on the bundled [OpenPS2BIOS](https://github.com/rom-weaver/OpenPS2BIOS) BIOS and share one memory card, as on the console. The card is kept with your other emulator saves. Save states, fast forward, slow motion, and rewind are not available for PlayStation 2.

Saturn games run on the bundled [SaturnOpenBios](https://github.com/rom-weaver/saturn-open-bios) BIOS.

Saturn games start with the 4 MB RAM expansion cartridge inserted. Some games need it to boot. In-game saves keep working, but a save state never restores the cartridge's memory. A game that uses the cartridge can then show broken graphics or freeze.

If a game misbehaves with the cartridge, select **Menu**, then open **Core options**. Set **yabause addon cartridge** to `none`, then reload the page and start the game again. The **Restart** button keeps the cartridge. The browser remembers the choice for that game.

[Browser emulator support](../reference/formats.md#browser-emulator-support) lists the platforms with bundled cores.

<figure class="docs-screenshot">
  <picture data-docs-screenshot-theme="light">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/test-player-mobile-light.avif" width="1170" height="2314">
    <source type="image/avif" srcset="../screenshots/test-player-desktop-light.avif" width="1770" height="1489">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/test-player-mobile-light.webp" width="1170" height="2314">
    <img src="../screenshots/test-player-desktop-light.webp" alt="Emulator player showing the HELLO WORLD homebrew ROM and its SHA-1 fingerprint in the light theme" width="1770" height="1489" loading="lazy" decoding="async">
  </picture>
  <picture data-docs-screenshot-theme="dark">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/test-player-mobile-dark.avif" width="1170" height="2314">
    <source type="image/avif" srcset="../screenshots/test-player-desktop-dark.avif" width="1770" height="1489">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/test-player-mobile-dark.webp" width="1170" height="2314">
    <img src="../screenshots/test-player-desktop-dark.webp" alt="Emulator player showing the HELLO WORLD homebrew ROM and its SHA-1 fingerprint in the dark theme" width="1770" height="1489" loading="lazy" decoding="async">
  </picture>
  <figcaption>The supplied homebrew ROM runs in the Emulator. The fingerprint identifies the file used for stored saves.</figcaption>
</figure>

## Play a weave

1. Open [ROM Emulator](https://rom-weaver.com/rom-emulator).
2. Drop the [weave](../explanation/bundles.md) onto the page. Add the matching ROM with it if the weave does not include one. You can also drop the weave on the home page and select **Emulate**.
3. rom-weaver applies the weave on the Apply page, then opens the game. It does not download the result; download it from Apply if you want the file.

A weave with optional patches or recorded cheats stops on Apply first. Make your choices, then apply it to play. That run follows your download setting. A weave without its ROM waits there until you add it.

To link straight to a game, open a hosted weave on the Emulator page: `https://rom-weaver.com/rom-emulator?weave=<weave URL>`.

## Use the on-screen pad

A system with a known layout gets its own buttons. Other cores get a generic pad. The pad appears by itself on a touch screen and hides while a gamepad is connected.

With a mouse, select **Pad** on the control bar. Or set **Show the pad** to **On** in **Menu**, under **Controls**. There, each button shows its keyboard key by default.

The same section of the menu has these choices:

- **Direction control:** D-pad or stick, remembered for each system. A system without a stick of its own gets a stick that presses the D-pad. A system with both swaps their places.
- **Double-tap a stick to press it in:** for PlayStation and PlayStation 2. Tap a stick twice and hold to press L3 or R3 while you steer. The **L3** and **R3** buttons do the same.
- **Button size**, **Opacity**, **Show keys on the pad**, and **Left-handed layout**.

A PlayStation game starts with a digital pad, so the pad has no sticks. For sticks, set port 1 to an analog controller. Use **Controller Port Devices** in the same section.

## Change emulator settings

The player uses your **Theme**, **Accent**, **Language**, and **Emulator** settings automatically. To edit settings without a game, open **Settings**, then **Emulator**. **All games** and **System** are always available there. **Game** overrides appear after you save a per-game setting, as described in [Change preferences](browser-settings.md#change-preferences).

In a game, open **Menu** to change settings. **Save changes for** picks **All games**, the system, or **This game**. **Screen filter**, **Aspect ratio**, **Rewind**, **Fast forward speed**, and controls default to **All games**. **Core options** and **Cheats** default to **This game** by SHA-1; **Volume** and **Mute** are global.

Under **Picture**, open **Aspect ratio**. Choices are **Automatic (core default)**, **4:3**, **16:9**, **1:1 (square pixels)**, and **Stretch to fill**. Changing it shows **Restart to apply**. Changing **Rewind** under **Play** shows the same notice.

## Test an Apply result

To test a patched ROM online, send the Apply result directly to the browser player:

1. Load your ROM and patches on the [Apply Patches page](https://rom-weaver.com/apply-rom-patches).
2. Under **Options**, keep **Open the Emulator after patching** on **With a button** (or choose **Automatically**), then apply the patches.
3. Select **Play it** after Apply finishes. If the button is disabled because the platform cannot be tested, use another emulator or the target hardware.
4. Play far enough to exercise the patched content.
5. Return to Apply and download the result if you have not downloaded it.

The **Open the Emulator after patching** option can open the Emulator automatically or hide its button. Apply skips automatic testing for unsupported platforms. The disabled button names the unsupported platform.

Use **Download after patching** to choose whether Apply downloads the result automatically.

An emulator test does not prove that every part of a patch works. Keep the clean original and test important paths on the target hardware when possible.

## Check that an Apply result boots

1. On the [Apply Patches page](https://rom-weaver.com/apply-rom-patches), open **Options** and select **Verify boot after Apply**.
2. Apply the patches.
3. Read the result under the Emulator button.

| Result | Meaning |
| --- | --- |
| **Boots** | The game drew a picture. |
| **Blank or crashed** | The game drew only a flat screen until the time ran out, or the emulator could not start it. For GameCube, the Dolphin core's own failure message appears under the result. |
| **Timed out** | The check got no frame to judge in time. The limit is 15 seconds: 45 for GameCube, 90 for PlayStation 2 and Nintendo 3DS. Time that the page is hidden does not count. |

The check starts the result in a hidden emulator and looks at its frames. It does not play sound or change your saves. For **Blank or crashed** or **Timed out**, open the result in the Emulator to look at it yourself.

If you select the option under an Apply result that is already finished, the check runs on that result.

The option is off by default. To keep it on for later sessions, select **Verify boot after Apply** in **Settings**. A change in Settings applies from the next Apply. Platforms that the Emulator cannot start show no result. [Browser emulator support](../reference/formats.md#browser-emulator-support) lists those platforms.

## Play with an MSU-1 audio pack

An MSU-1 audio pack adds CD-quality music to a Super Nintendo game made for it. The Emulator offers the pack controls only for a Super Nintendo ROM.

1. Load the Super Nintendo ROM.
2. Under **Play**, select **Add MSU-1 pack**. Choose the pack's `.msu` data file and `.pcm` tracks together, or one ZIP or `.msu1` archive. You can also drop those files on the page while the game is loaded.
3. Wait for **MSU-1 pack attached**, then play.

The pack's files do not need the ROM's name. The Emulator renames its own copy of the pack to match the game and leaves your files as they are.

To use different files, select **Replace MSU-1 pack** and choose the new pack. To play without a pack, select **Remove MSU-1 pack**.

When you test an Apply result, the Emulator keeps the pack chosen in [Rename an MSU-1 audio pack](apply-rom-patches.md#rename-an-msu-1-audio-pack).

Two warnings can appear under **MSU-1 pack attached**:

- **The pack has no .msu file.** Most emulators turn MSU-1 on only when the `.msu` data file is present, so the game can play its original music instead. Add the pack's `.msu` file together with its tracks.
- **Check the header, audio frames or loop point of tracks** followed by track numbers. Those tracks lack the `MSU1` signature, have no audio or a partial audio frame, or loop past their end. They can play silence or noise. Get those tracks from the pack again.

**MSU-1 pack attached** means the files reached the emulator. It does not show that the game plays them. To check playback, play to a scene that uses a track from the pack and listen.

## Switch games or stop

Select **Choose another ROM** to replace the current game.

Select **Stop** in the player bar to stop the game. rom-weaver stores your place and the in-game save, and keeps the ROM:

- Select **Resume** to return to the same place.
- Select **Start from the beginning** to start the game again.

After you reload or close the page, add the same ROM to get **Resume** back. The next **Stop** replaces the stored place. A system without save states offers only **Start from the beginning**. Select **Stop** again on a stopped game, and confirm, to close it.

The game pauses when you leave the Emulator page or hide the browser tab. It resumes when you return.

A paused game larger than 128 MiB, such as a disc image, closes when another action starts, for example Apply or Compress. It also closes when you add more than 1 GiB of files at once on another page. This frees memory for that work. A banner on the other pages warns while such a game is paused. rom-weaver stores the game's in-game save when it pauses, but progress since the last in-game save is lost. Load the game again to continue.

## Use saves and fullscreen

**Save** in the player bar stores a save state in the next free slot. When all nine slots are in use, **Save** replaces the outlined slot. Select **Load** to see the slots as pictures. Select a picture to return to it.

rom-weaver 0.30.0 replaced the emulator and the cores for every system. A save state from an earlier version may not resume correctly. This does not affect saves made inside the game.

In **Save states**:

- Select a slot's name to replace, download, or delete it. For an empty slot, **Save here next** makes the next **Save** write there.
- Pick the picture size from the list above the slots.
- **Where you stopped** holds the place that the last **Stop** kept.
- **Load a state file** loads a downloaded state.
- To get a file from **Save** instead, set **When you save a state** to **Download**.

The emulator's state hotkeys use the same slots.

A message confirms each save, load, delete, and restart. Select **Undo** in it to go back.

rom-weaver stores the game's in-game save (static RAM, or SRAM) as you play. **In-game save** lists the recent saves and marks the one in use. Select an older one to restart the game from it. **Undo** takes you back to where you were.

**Saves to keep** sets how many the list holds: 3, 5, 10, or 20. You can also export or import a save file there. The save age in the player's title opens this section.

PlayStation 2, PSP, GameCube, Wii, and Nintendo 3DS games have no list. They save to a shared card or to folders.

Save states and SRAM stay in this browser.

To use rewind, select **Menu**, turn **Rewind** on under **Play**, and select **Restart to apply**. Hold the rewind button in the player bar, or in **Play**, to go back.

Each save uses the ROM's SHA-1 checksum as its identity. The record also stores the file name as a display name. Thus, the same ROM finds its save after you rename the file. A PlayStation, Saturn, or GameCube disc also finds its save after you compress or extract it. Examples are BIN to CHD and ISO to RVZ. See [Browser save IDs](../reference/formats.md#browser-save-ids) for the formats that share a save.

The panel above EmulatorJS shows the current file name and complete SHA-1, or the save ID of a disc. **Saves & storage** shows the same value as a ROM fingerprint. You only need these values when you troubleshoot a save mismatch.

Select **Full** in the player bar to enter fullscreen, and **Exit** to leave. With a mouse, the bar floats over the picture. It hides after 3 seconds without movement.

On iPhone and iPad, the button uses a full-viewport player. Safari does not offer fullscreen for this type of content.

A narrow player shows fewer buttons. The other actions are in **Menu**.

While the game is stopped, **Load** and **Menu** still open. Picking a state or a save there starts the game with it.

### Start a hack with the original game's save

A hack, another revision, or another region of a game is a different ROM. It has a save of its own. When you load a ROM that has no in-game save and another version of the game has one, the Emulator offers to copy it:

1. Load the hack or the other version in the Emulator.
2. Select **Copy save** beside the save that you want to start with. The game restarts with the copy.
3. To go back, select **Undo** in the message over the game. The game restarts with the save it had before, or with none.

If you dismiss the offer, or later, copy from **Menu**, then **In-game save**.

The save that you copy from stays as it is. Later progress in one version does not change the other. A copy may not work when the versions store their saves differently, so check the game's Continue menu. Save states are not copied, because a state fits only the ROM that made it.

A copy does not delete any save. Saves stored before it, or between it and **Undo**, stay in the game's recent saves. See [Versions of a game](../reference/formats.md#versions-of-a-game) for how rom-weaver recognizes them.

## Load a save from another emulator

1. Drop the save in the Emulator. Or drop it on the home page and select **Play with it**. You can drop its ROM with it. The home page then opens the Emulator without asking.
2. If you dropped the save alone, add the ROM for that game in the Emulator, unless the game is already loaded.
3. Check your progress in the game's own load menu.

The Emulator converts the save to what the game's emulator core reads. Files from other emulators, flashcarts, and cheat devices load too. The [save container table](../reference/save-editor.md#save-containers) lists them. Rename a Nintendo 64 DexDrive `.n64` file to `.mpk` first, because `.n64` is also a ROM extension.

The game restarts with the save. rom-weaver stores the save for that ROM if the ROM has no stored save.

Otherwise the save plays as a preview: the Emulator says so, and progress in it is not stored. To replace the stored save, import the new one in **Saves & storage**. That is not possible for GameCube, whose card is not listed there.

Only one save loads at a time. The exception is one Nintendo 64 game's separate `.eep`, `.sra`, `.fla`, and `.mpk` files, which you can drop together. When you drop more saves, the Emulator names the ones it ignored.

A save dropped alone plays in the loaded game if its system fits. Otherwise it waits in the Emulator until you add a ROM. The file extension names the system for most formats, such as `.gci` for GameCube or `.dsv` for Nintendo DS. A `.sav` or `.srm` file fits any system.

A save waiting for a ROM does not replace one the Save Editor sent to the Emulator. While save storage is off, it is kept only until you reload or close the page, and the Emulator shows a warning.

If a save cannot be converted for the loaded game, the game starts without it and the Emulator shows the reason.

- **GameCube:** the save goes onto the player's own memory card. If that card already has a save with the same name, the dropped one plays as a preview.
- **PlayStation 2:** a `.psu`, `.max`, or `.cbs` export is added to a copy of the shared memory card. A whole `.ps2` card replaces it for the session. Import either one in **Saves & storage** to keep it.
- **PSP and Nintendo 3DS:** saves cannot be loaded, because these systems keep each save as a folder of files.
- **Atari 2600, Atari 7800, and Atari Lynx:** saves cannot be loaded, because their cores read no save file.
- **Wii:** saves cannot be loaded, because the console keeps each save as a folder of files.
- **Dreamcast:** the player has no core for this system.

## Export and restore a save

Export a save before you clear browser data or move to another browser. Nintendo 3DS in-game saves are stored in folders and do not appear under **Emulator saves**.

1. Load the ROM on the [ROM Emulator page](https://rom-weaver.com/rom-emulator).
2. Create a save state from the player bar, or save inside the game.
3. Open **Settings**, then select **Saves & storage**. On a phone, open [**Menu** → **Storage**](browser-settings.md#open-a-section-on-a-phone).
4. Find the ROM under **Emulator saves**.
5. Select **Export** and keep the downloaded ZIP file.

Restore the save in a browser that has the same ROM:

1. Open **Settings**, then select **Saves & storage**. On a phone, open [**Menu** → **Storage**](browser-settings.md#open-a-section-on-a-phone).
2. Select **Import save**.
3. Choose the exported rom-weaver ZIP file, then select **Import**.
4. Confirm that the ROM name and SHA-1 appear under **Emulator saves**.
5. Load the same ROM in the Emulator.
6. The in-game save loads automatically. For a save state, select **Load** in the player bar, then the slot's picture.

**Saves & storage** also accepts the older uncompressed JSON export.

To back up every game, select **Export saves & settings** in **Saves & storage**. With no custom emulator settings, the button reads **Export all saves**. The ZIP holds one JSON backup per game plus custom settings, controls, overrides, and cheats. A game whose save cannot be exported is left out, and the panel names it. Importing it restores them and reports the count.

**Export settings** unlocks once you change an emulator setting. It downloads a `.rw-emulator-settings.json` file that you can import or drop on any page.

A game that holds only the place from **Stop** shows as **Where you stopped**. It has no backup.

You can also drop an exported ZIP or JSON file on any page. **Saves & storage** opens with the file ready to import; select **Import** to restore it. If the drop also holds ROMs, those are opened first.

A backup replaces the in-game save only if it contains one. If it contains only save states, you keep your in-game save. Slots missing from the backup also stay on this device. The import form shows the name and date of the existing save so you can export it first.

When a game saves after another tab or an import changed its stored save, rom-weaver keeps both. The changed save stays. The game's own save is listed beside it as a **conflicting copy**. The next play uses the stored save. To use the copy instead, select **Export** beside it, then import that file. This restores the copy’s in-game save if it has one. For each slot already on this device, the newer state wins. If either state lacks a save time, the device keeps its state. PlayStation 2 games share one memory card. Two of them open in two tabs can do this too.

If the stored save cannot be read when a game starts, the page says so. The game then starts without it. The stored save stays, and a new in-game save goes to a conflicting copy. A new save state still replaces the stored one.

A stored PlayStation 2 card of the wrong size cannot be used. When a game starts, the card is kept in **Saves & storage** as **PlayStation 2 memory card (wrong size)**. The game then starts with a blank card that saves as usual. The page says so.

To import a raw SRAM or save-state file:

1. Open **Settings**, then select **Saves & storage**. On a phone, open [**Menu** → **Storage**](browser-settings.md#open-a-section-on-a-phone).
2. Select **Import save**.
3. Choose the raw SRAM or save-state file.
4. Select **SRAM** or **Save state**. For a save state, choose its slot.
5. Enter the ROM's 40-character SHA-1, or the save ID that the Emulator shows for a disc.
6. Select **Import**. A save whose extension names its system, such as `.dsv` or `.eep`, is converted first.

The import merges with any other save part for the same SHA-1. You can select **Delete** before the import if you want to test the complete restore process.

To load a save without the ROM's SHA-1, [drop it in the Emulator](#load-a-save-from-another-emulator).

## Keep tested ROMs across visits

1. Open **Settings** and enable **Keep tested ROMs on this device**.
2. Select **Save**. Accept the browser's persistent-storage prompt if shown.
3. Open a ROM in the Emulator and start the game.
4. After keeping finishes, reload the page. Find it under **Kept ROMs**.
5. Select **Play** to prepare the original file again and load its matching save.

The setting starts off. It keeps original files, including compressed archives, after the game starts. A failed copy shows a notice while the game keeps running. Apply outputs and created patches are excluded. ROMs played [from your own server](#play-roms-from-your-own-server) are kept whether the setting is on or off.

Select **Delete** beside the ROM in the Emulator or in **Saves & storage**, then confirm. This keeps its save. Turning the setting off stops new copies and keeps existing ones.

When storage fills, select **Open Saves & storage** in the job's error message. Delete unneeded kept ROMs, close **Saves & storage**, then select **Try again**. The app never evicts kept ROMs automatically. [Browser storage is full](browser-settings.md#browser-storage-is-full) lists other space you can free.

Use **Protect saves and ROMs from automatic removal** in **Saves & storage** to request persistent storage separately. Browsers can decline. Back up saves before clearing site data; see [Privacy](../legal/privacy.md#what-your-browser-stores) for browser-removal limits.

## Play ROMs from a local folder

In Chromium-based browsers, the Emulator plays ROMs straight from a folder on your device. It does not copy them into browser storage. Safari and Firefox lack the folder picker, so they show no **Local folder** section. There, use **Load a game** or [Keep tested ROMs across visits](#keep-tested-roms-across-visits) instead.

1. Open [ROM Emulator](https://rom-weaver.com/rom-emulator).
2. Under **Load a game**, find **Local folder** and select **Choose ROMs folder**.
3. Choose the folder that holds your games and allow read access. rom-weaver never asks for write access to your ROMs folder.
4. Search or scroll the listed ROMs, then select **Play**. The game reads from the file in your folder.
5. On a later visit, select **Reconnect folder** if the page asks for access again.

To play from a different folder, select **Change folder**. **Forget folder** removes rom-weaver's stored access to the folder. It leaves the files in it untouched.

To also sync saves, select **Choose saves folder** and pick a subfolder or another folder. Do not pick the ROMs folder itself or a folder above it. Then:

- Keep **Sync saves with this folder** checked to sync saves to that folder. For most games, it writes in-game saves as `<game>.srm` and save-state slots 1–9 as `<game>.slot<N>.state`. They go in the same subfolders as the ROM. If another ROM already synced under `<game>`, the new one uses a longer name, so it does not overwrite those saves. PlayStation 2 games sync only their shared `ps2-memory-card.ps2` at the saves folder's root.
- Select **Sync now** to reconcile the saves folder with browser saves. Use it after reconnecting or changing saves outside rom-weaver.
- Select **Reconnect saves folder** if the browser asks for access again.
- **Disconnect saves folder** stops syncing and removes stored access and sync metadata for that folder. It leaves the files on disk.

If a save changed on disk and in the browser, rom-weaver keeps your browser save. It leaves the disk file alone. A browser save then writes `<game>.conflict-YYYYMMDD-HHmmss.srm` instead of overwriting the disk file. A save state uses `<game>.slot<N>.conflict-YYYYMMDD-HHmmss.state`, and PlayStation 2 uses `ps2-memory-card.conflict-YYYYMMDD-HHmmss.ps2`.

Deleting a game's save in **Saves & storage** leaves its disk files untouched. Deleting a save-state slot deletes its disk file only when it matches the last sync.

## Play ROMs from your own server

The Emulator can list a folder on any of these:

- A WebDAV server
- A web server that lists its folders
- A public Simple Storage Service (S3) bucket

It can play ROMs from that folder or open patches from it. Your browser connects to the server directly.

1. Open **Settings** and find **Your server**.
2. Choose the server type and enter the folder's address. For S3, enter the bucket's address.
3. For WebDAV or a web folder that asks you to sign in, enter the user name and password. The password is forgotten when you close the tab.
4. Close **Settings**. The fields save as you type.
5. On the Emulator page, under **Load a game**, select **Browse**, then open a folder or select a ROM to play it.

Once a server is set up, its folder shows under **Load a game** on the Emulator page. **Add files** on every page lists it too, as do the Home page, the guide pages, and the buttons that replace a patch or add MSU-1 files. To open a local file instead, select **Choose from this device** (on a wide screen, **This device**).

On pages other than the Emulator, tick the files you want and select **Add**. On a page that takes one file, tap it. These downloads stay in browser storage until you next open the app.

To edit or remove the server, select **Change server**, then edit the fields or select **Forget server**. Without a server, no server list shows anywhere.

Each ROM you play from the server is also saved under **Kept ROMs**, so you can play it again offline from there. **Delete** under **Kept ROMs** removes only the copy in your browser.

A file marked **On this device** plays from that copy, without downloading again. The mark clears when the server's size, date, or version for the file changes. A web folder listing reports none of these, so its files download every time.

### Search your server

1. Type a name in **Search all folders**, above the server's file list.
2. The first search reads every folder on the server. A large library takes a while; select **Cancel** to stop.
3. Select a match to choose what to do with it. On a page that adds files, tick matches instead.

Later searches use the same list until you reload the page or change the server. Select **Refresh** to read the folders again. A WebDAV or web-folder search reads at most 5,000 folders and 100,000 files. An S3 search reads up to 100 pages of keys, about 100,000 files. A search says when it left files out.

The same list serves two more places:

- **Find** lists up to six matching server ROMs and patches. It is the search box at the top of every page. Before the first search, Find offers a **Search your server** row instead.
- [**Identify**](search-rom-checksums-browser.md#search-by-game-name) lists the ROMs named after the game you looked up. It also lists the patches that hold the game's title in their name or folder. Each has an **Open** button.

Find and Identify match ROMs by file name. Find also matches folder names, and Identify matches patches by name or folder. A game can be found by its ID, such as `SLUS-00594`. It then shows a ROM only if the file is named after the game. No-Intro and Redump sets name files that way.

### Choose what to do with a file

Selecting a server file asks what to do with it. The Emulator, Find, and Identify all ask this. The file downloads after you choose.

- A ROM or archive offers the jobs of a file dropped on the Home page. They include **Emulate**, **Patch it**, and **Identify it**.
- A patch offers **Apply Patches** and **Weave Patches**.

The choices use the file's name. A `.zip` counts as a patch only when its name says so, as `hack.bps.zip` does.

The server must allow requests from the rom-weaver site with cross-origin resource sharing ([CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS)):

- Allow the site's origin, the `GET` and `PROPFIND` methods, and the `Authorization`, `Content-Type`, and `Depth` request headers.
- Answer the `OPTIONS` preflight request without asking for a sign-in.
- Use HTTPS. A page served over HTTPS cannot read a plain HTTP server.
- An S3 bucket must allow public listing and reading; requests are not signed.

Nextcloud does not send these headers by default, so it needs server configuration first.

In the Emulator, ROM files, patches, and archives are listed. A disc made of several files plays only from an archive. A `.cue` with its `.bin` tracks is one. Other pages list the file types they accept. To keep saves in step with a WebDAV server, see [Sync saves and settings](#sync-saves-and-settings).

## Keep saves on your own server

Saving to a server is an alpha feature and is off by default. To try it, open **Settings** and turn on **Enable alpha tools**. After you set up a WebDAV server, write exported saves to a folder on it. You can also load one back from there. A web folder listing and an S3 bucket can only be read, so exports download as usual.

1. Set up a WebDAV server as described under [Play ROMs from your own server](#play-roms-from-your-own-server).
2. Export a save or save state from the player's menu or **Saves & storage**. You can also write one in the Save editor.
3. Under **Save to your server**, open the folder to use and select **Save here**. If a file of that name is there, the button reads **Replace**. **Download to this device** downloads the file instead.

The next export opens in the same folder. To load a save, use **Import** in the player's menu. In **Saves & storage**, use **Import save**. You can also use **Add files**, then pick the file from your server.

Saving needs the server to allow the `PUT` method with CORS, in addition to the methods and headers above. Create the folder on the server first; exporting a save does not make folders.

### Sync saves and settings

Sync is part of the same alpha feature. It needs a WebDAV server and starts off.

1. Open **Settings** and find **Your server**.
2. Select **Sync saves and emulator settings**.

Sync copies in-game saves, save states, and emulator settings to `rom-weaver-sync` on the server. Each game has its own folder there, named with the SHA-1 of the ROM. PlayStation 2 games share one folder, `ps2-memory-card`. On a preset server with a save folder, `rom-weaver-sync` is inside that folder.

- Starting a game first brings its saves and your settings up to date. If the server does not answer, the game starts with the saves on this device.
- A save made here is sent as it is stored. A settings change is sent three seconds after the last change.
- **Sync now** covers your settings and every game with a save on this device. A game you have not played here gets its saves when you first start it.
- If both this device and the server changed, nothing is written until you choose. You are asked when you start a game or select **Sync now**. The other one stays on the server, in a file with `conflict` in its name.
- If a newer in-game save arrives, or you import or edit one, after you stop a game, **Resume** keeps what you save next as a conflicting copy on this device. PlayStation saves go to the newer memory card instead.
- Deleting one save state here keeps the server's copy, and it stays deleted here. Deleting all of a game's saves here restores the server's copies on its next start.

Do the same on each device. Turn sync on after entering the password, because a new tab asks for it again.

Besides the methods above, the server must allow `GET` and `PUT` with CORS. Sync also sends `MKCOL` to make folders. A server that refuses it must create missing folders on `PUT`, as built-in storage does.

## Disable save storage

1. Open **Settings**.
2. Clear **Store emulator saves on this device**.
3. Select **Save**.

New save states and SRAM are not stored while this setting is off. The Emulator warns about it beside the game. The player menu does not offer stored saves or save states then. Existing saves remain in **Saves & storage** until you delete them.

Use the **Delete** action in **Saves & storage** to remove one game's saves. It asks first, and you can select **Export** in that question to keep a copy. Use your browser's site-data controls to remove all rom-weaver data.

## Fix a game that does not start

- **No emulator core for this system:** check [browser emulator support](../reference/formats.md#browser-emulator-support).
- **WebGL 2 is required:** enable hardware acceleration or use a browser that supports WebGL 2.
- **An archive does not load:** extract it yourself, then add the ROM file. See [This archive is damaged or unsupported](browser-settings.md#this-archive-is-damaged-or-unsupported).
- **A save does not appear:** load the same ROM. rom-weaver finds saves by the ROM's SHA-1 checksum, or by a disc's save ID. See [A save won't load or doesn't appear](browser-settings.md#a-save-wont-load-or-doesnt-appear).
- **An imported save does not load:** confirm that its value matches the ROM shown in **Saves & storage**.
- **The player has no sound on iPhone or iPad:** start the game inside the player. Safari requires that direct tap before it enables audio.

The emulator and its cores download from rom-weaver's own origin. With **Keep an offline copy** on, the offline download includes every core, so [offline use](browser-settings.md#prepare-for-offline-use) needs no per-system step.
