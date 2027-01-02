# Play and test ROMs online: browser emulator

Emulate, play, and test local ROMs and patched games before downloading them. Open [ROM Emulator](https://rom-weaver.com/rom-emulator) to play local games in the built-in browser emulator.

Play games for these systems:

- Nintendo: NES, Famicom Disk System, SNES, Game Boy, Game Boy Color, GBA, Virtual Boy, Nintendo 64, DS, 3DS, GameCube, Wii
- Sega: Master System, Game Gear, Mega Drive, 32X, Saturn
- Atari: 2600, 7800, Lynx
- NEC: PC Engine, TurboGrafx-16, SuperGrafx
- SNK: Neo Geo Pocket and Color
- Bandai: WonderSwan and WonderSwan Color
- Sony: PlayStation, PlayStation 2, PSP

Your ROM stays on your device; no upload or account is required.

If you need a practice file, open [guided ROM Emulator](https://rom-weaver.com/rom-emulator?guide=play). It loads a tiny homebrew NES ROM from this project.

<a id="play-and-test-a-rom-in-your-browser"></a>

<!-- START doctoc -->
## Table of contents

- [Load a ROM](#load-a-rom)
- [Find the guide you need](#find-the-guide-you-need)
- [Check platform support](#check-platform-support)
  - [Play from a CHD](#play-from-a-chd)
- [Play a weave](#play-a-weave)
- [Use the on-screen pad](#use-the-on-screen-pad)
- [Change emulator settings](#change-emulator-settings)
- [Use rewind and fullscreen](#use-rewind-and-fullscreen)
- [Play with a friend](#play-with-a-friend)
- [Switch games or stop](#switch-games-or-stop)
- [Console notes](#console-notes)
  - [Nintendo 3DS controls](#nintendo-3ds-controls)
  - [Saturn memory cartridge](#saturn-memory-cartridge)
  - [Bundled BIOS files](#bundled-bios-files)
- [Play with an MSU-1 audio pack](#play-with-an-msu-1-audio-pack)
- [Fix a game that does not start](#fix-a-game-that-does-not-start)

<!-- END doctoc -->

## Load a ROM

1. Open [ROM Emulator](https://rom-weaver.com/rom-emulator).
2. Drop your ROM onto **Load a game**, or select that area to choose a file. A ZIP or 7z works too—if it holds several games, choose one. A `.cue` sheet and its `.bin` track files count as one choice.
3. If the player shows **Play**, select it.
4. Use the control bar beside the game to save, load, or open **Menu**. Menu pauses the game. Select **Resume** to go back.

The game pauses when you switch away or lock the screen, and carries on when you return. If Safari stays silent after that, tap once. On iPhone and iPad, the game keeps its sound in silent mode.

**Menu** has these sections: **Play**, **Save states**, **In-game save**, **Picture**, **Capture**, **Controls**, **Cheats**, and **Core options**. **Find a setting** searches all of them.

<figure class="docs-screenshot">
  <picture data-docs-screenshot-theme="light">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/test-player-mobile-light.avif" width="1170" height="2314">
    <source type="image/avif" srcset="../screenshots/test-player-desktop-light.avif" width="1770" height="1489">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/test-player-mobile-light.webp" width="1170" height="2314">
    <img src="../screenshots/test-player-desktop-light.webp" alt="Emulator player showing the HELLO WORLD homebrew ROM in the light theme" width="1770" height="1489" loading="lazy" decoding="async">
  </picture>
  <picture data-docs-screenshot-theme="dark">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/test-player-mobile-dark.avif" width="1170" height="2314">
    <source type="image/avif" srcset="../screenshots/test-player-desktop-dark.avif" width="1770" height="1489">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/test-player-mobile-dark.webp" width="1170" height="2314">
    <img src="../screenshots/test-player-desktop-dark.webp" alt="Emulator player showing the HELLO WORLD homebrew ROM in the dark theme" width="1770" height="1489" loading="lazy" decoding="async">
  </picture>
  <figcaption>The supplied homebrew ROM runs in the Emulator. The fingerprint identifies the file used for stored saves.</figcaption>
</figure>

## Find the guide you need

<a id="use-saves-and-fullscreen"></a>

<a id="start-a-hack-with-the-original-games-save"></a>

<a id="load-a-save-from-another-emulator"></a>

<a id="export-and-restore-a-save"></a>

<a id="keep-saves-on-your-own-server"></a>

<a id="sync-saves-and-settings"></a>

<a id="disable-save-storage"></a>

<a id="play-roms-from-a-local-folder"></a>

<a id="play-roms-from-your-own-server"></a>

<a id="search-your-server"></a>

<a id="choose-what-to-do-with-a-file"></a>

<a id="keep-tested-roms-across-visits"></a>

<a id="test-an-apply-result"></a>

<a id="check-that-an-apply-result-boots"></a>

- **By console:** [PlayStation 2](play-ps2-games-browser.md), [GameCube and Wii](play-gamecube-wii-games-browser.md), [Nintendo 3DS](play-3ds-roms-browser.md), and the [full emulator support reference](../reference/emulator-support.md) for all 26 supported systems.
- **Saves:** [save and load your place](emulator-saves-browser.md#save-and-load-your-place), [start a hack with the original game's save](emulator-saves-browser.md#start-a-hack-with-the-original-games-save), [load one from another emulator](emulator-saves-browser.md#load-a-save-from-another-emulator), [export a backup](emulator-saves-browser.md#export-and-restore-a-save), [sync to your server](emulator-saves-browser.md#keep-saves-on-your-own-server), or [turn storage off](emulator-saves-browser.md#disable-save-storage).
- **Your ROM library:** play from [a folder](play-roms-from-folder-or-server.md#play-roms-from-a-local-folder) or [your own server](play-roms-from-folder-or-server.md#play-roms-from-your-own-server), or [keep ROMs in the browser](play-roms-from-folder-or-server.md#keep-tested-roms-across-visits).
- **Patched games:** [test an Apply result](test-patched-roms-browser.md#test-an-apply-result), or [check that it boots](test-patched-roms-browser.md#check-that-an-apply-result-boots).

## Check platform support

| Console | What is different |
| --- | --- |
| [PlayStation 2](play-ps2-games-browser.md) | Beta. All games share one memory card. Stop keeps your place. Save state slots, rewind, fast forward, and slow motion are not available. |
| [Nintendo 3DS](play-3ds-roms-browser.md) | Beta. Needs a decrypted ROM. Tap or click the lower picture to use the touch screen. See [Nintendo 3DS controls](#nintendo-3ds-controls). |
| [GameCube](play-gamecube-wii-games-browser.md) | Add a disc image (`.iso`, `.gcm`, `.rvz`, `.wia`, `.gcz`, `.ciso`) or a standalone GameCube program (`.dol` file). |
| [Wii](play-gamecube-wii-games-browser.md) | Beta. No Wii game has been tested yet. Wii saves cannot be loaded or imported. |
| Saturn | Starts with the 4 MB RAM expansion cartridge inserted. For broken graphics or a freeze, see [Saturn memory cartridge](#saturn-memory-cartridge). |
| Sega CD, Dreamcast | These do not play here. Use an emulator for that console. |

Beta games may run slowly or not work. The player shows a notice over the picture. It closes after 10 seconds, or later if you are using it. [Emulator support](../reference/emulator-support.md) lists every console, its file formats, and its limits. Converting, patching, or identifying a ROM does not mean the player supports it.

### Play from a CHD

PlayStation, PlayStation 2, and Mega Drive (Genesis) CHDs open directly. A CHD for any other console, including Saturn, is extracted first.

A CHD inside a ZIP or 7z works too. A PlayStation or Saturn disc with several tracks can need extracting, such as when it is inside an archive. It then needs more memory than a single-track disc.

## Play a weave

1. Open [ROM Emulator](https://rom-weaver.com/rom-emulator).
2. Drop the [weave](../explanation/bundles.md) onto the page. Add the matching ROM with it if the weave does not include one. You can also drop the weave on the home page and select **ROM Emulator**.
3. ROM Weaver applies the weave on the Apply page, then opens the game. It does not download the result; download it from Apply if you want the file.

A weave with optional patches or recorded cheats stops on Apply first. Make your choices, then apply it to play. That run follows your download setting. A weave without its ROM waits there until you add it.

To link straight to a game, open a hosted weave on the Emulator page: `https://rom-weaver.com/rom-emulator?weave=<weave URL>`.

## Use the on-screen pad

A system with a known layout gets its own buttons. Other consoles get a generic pad. The pad appears by itself on a touch screen and hides while a gamepad is connected.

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

## Use rewind and fullscreen

To use rewind, select **Menu**, turn **Rewind** on under **Play**, and select **Restart to apply**. Hold the rewind button in the player bar, or in **Play**, to go back.

Select **Full** in the player bar to enter fullscreen, and **Exit** to leave. With a mouse, the bar floats over the picture. It hides after 3 seconds without movement.

On iPhone and iPad, the button uses a full-viewport player. Safari does not offer fullscreen for this type of content.

A narrow player shows fewer buttons. The other actions are in **Menu**.

## Play with a friend

Two people can play one game over the internet. The game runs on your device. Your friend sees it as video and plays as player 2, so they need no ROM. This is an alpha feature and may not work on every device or network.

1. Open **Settings** and turn on **Enable alpha tools**.
2. Start a game for two players.
3. Select **Menu**. Under **Play**, find **Play with a friend (alpha)** and select **Invite**.
4. Send the link under the player to your friend. Keep the page open and on your screen: a game in the background pauses.
5. Your friend opens the link and selects **Join**. They do not need to turn on alpha tools.

Your friend can use the on-screen pad, a gamepad, or the keyboard. The keys are the ones that player 1 has by default, without Tab. Your friend hears the game at the volume you set, and nothing while it is muted.

Select **Stop sharing** to send your friend away. The link works until then, and for one friend at a time. Restarting or stopping the game also ends it.

- **Your friend cannot connect:** the two browsers need a direct connection. Some mobile, office, and hotel networks refuse one. Try another network, such as home Wi-Fi, on either side.
- **The picture lags:** your device sends the video, so use a fast connection there. Close other downloads and video calls.

[Playing with a friend](../legal/privacy.md#playing-with-a-friend) says what the two of you and others can see.

## Switch games or stop

Select **Choose another ROM** to replace the current game.

Select **Stop** in the player bar to stop the game. ROM Weaver stores your place and the in-game save, and keeps the ROM:

- Select **Resume** to return to the same place.
- Select **Start from the beginning** to start the game again.

After you reload or close the page, add the same ROM to get **Resume** back. The next **Stop** replaces the stored place. A game whose core has no state support offers only **Start from the beginning**. Select **Stop** again on a stopped game, and confirm, to close it.

The game pauses when you leave the Emulator page or hide the browser tab. It resumes when you return.

A paused game larger than 128 MiB, such as a disc image, closes when another action starts, for example Apply or Compress. It also closes when you add more than 1 GiB of files at once on another page. This frees memory for that work. A banner on the other pages warns while such a game is paused. ROM Weaver stores the game's in-game save when it pauses, but progress since the last in-game save is lost. Load the game again to continue.

## Console notes

### Nintendo 3DS controls

Tap or click the lower picture to use the touch screen. [Play Nintendo 3DS ROMs online](play-3ds-roms-browser.md#controls-and-touch-screen) lists the touch-screen pad layout and default keyboard bindings.

### Saturn memory cartridge

Some Saturn games need the cartridge to boot. In-game saves work with it, but a save state never restores the cartridge's memory. A game that uses it can then show broken graphics or freeze.

To play without the cartridge:

1. Select **Menu**, then open **Core options**.
2. Set **yabause addon cartridge** to `none`.
3. Reload the page and start the game again. The **Restart** button keeps the cartridge.

The browser remembers the choice for that game.

### Bundled BIOS files

PlayStation 2 runs on [OpenPS2BIOS](https://github.com/rom-weaver/OpenPS2BIOS), Saturn on [SaturnOpenBios](https://github.com/rom-weaver/saturn-open-bios), and Famicom Disk System on [FreeDiskSysROM](https://github.com/rom-weaver/FreeDiskSysROM), so you do not need to add your own console startup firmware (BIOS file). The shared PlayStation 2 memory card is kept with your other emulator saves. See [Browser requirements and bundled files](../reference/emulator-support.md#browser-requirements-and-bundled-files) for every bundled system file.

## Play with an MSU-1 audio pack

An MSU-1 audio pack adds CD-quality music to a Super Nintendo game made for it. The Emulator offers the pack controls only for a Super Nintendo ROM.

1. Load the Super Nintendo ROM.
2. Under step **2 Play** (above the game screen), select **Add MSU-1 pack**. Choose the pack's `.msu` data file and `.pcm` tracks together, or one ZIP or `.msu1` archive. You can also drop those files on the page while the game is loaded.
3. Wait for **MSU-1 pack attached**, then play.

The pack's files do not need the ROM's name. The Emulator renames its own copy of the pack to match the game and leaves your files as they are.

To use different files, select **Replace MSU-1 pack** and choose the new pack. To play without a pack, select **Remove MSU-1 pack**.

When you test an Apply result, the Emulator keeps the pack chosen in [Rename an MSU-1 audio pack](apply-rom-patches.md#rename-an-msu-1-audio-pack).

Two warnings can appear under **MSU-1 pack attached**:

- **The pack has no .msu file.** Most emulators turn MSU-1 on only when the `.msu` data file is present, so the game can play its original music instead. Add the pack's `.msu` file together with its tracks.
- **Check the header, audio frames or loop point of tracks** followed by track numbers. Those tracks lack the `MSU1` signature, have no audio or a partial audio frame, or loop past their end. They can play silence or noise. Get those tracks from the pack again.

**MSU-1 pack attached** means the files reached the emulator. It does not show that the game plays them. To check playback, play to a scene that uses a track from the pack and listen.

## Fix a game that does not start

- **A game stops while loading:** the player retries by itself. It first downloads the emulator again if the server is reachable. It then uses default settings. Your saves and settings are kept. If it still does not start, select **Copy details** on the message. Add the details to a bug report. Do not clear the site data, which deletes your saves.
- **No emulator core for this system:** check [Emulator support](../reference/emulator-support.md) to see if that console is supported.
- **WebGL 2 is required:** enable hardware acceleration in your browser settings, or use a browser that supports 3D graphics (WebGL 2).
- **An archive does not load:** extract it yourself, then add the ROM file. See [This archive is damaged or unsupported](browser-settings.md#this-archive-is-damaged-or-unsupported).
- **The player has no sound on iPhone or iPad:** start the game inside the player. Safari requires that direct tap before it enables audio.
- **A save is missing or does not load:** see [Fix a save that does not load](emulator-saves-browser.md#fix-a-save-that-does-not-load).

The emulator and its cores download from ROM Weaver's own origin. With **Keep an offline copy** on, the offline download includes every core, so [offline use](browser-settings.md#prepare-for-offline-use) needs no per-system step.
