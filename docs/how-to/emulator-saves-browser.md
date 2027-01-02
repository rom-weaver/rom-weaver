# Save, load, and back up emulator saves

Save your place in the browser emulator, or load a save from another one. Export a backup before you clear your browser or switch devices.

Saves stay in this browser unless you export or sync them. To change what is inside a save, use the [Save Editor](edit-game-saves.md).

<!-- START doctoc -->
## Table of contents

- [Save and load your place](#save-and-load-your-place)
- [Go back to a game you left](#go-back-to-a-game-you-left)
  - [Choose when it auto saves](#choose-when-it-auto-saves)
- [Start a hack with the original game's save](#start-a-hack-with-the-original-games-save)
- [Load a save from another emulator](#load-a-save-from-another-emulator)
- [Export and restore a save](#export-and-restore-a-save)
  - [Back up every game](#back-up-every-game)
  - [Import a raw save file](#import-a-raw-save-file)
  - [Fix a conflicting or unreadable save](#fix-a-conflicting-or-unreadable-save)
- [Keep saves on your own server](#keep-saves-on-your-own-server)
  - [Sync saves and settings](#sync-saves-and-settings)
- [Disable save storage](#disable-save-storage)
- [Fix a save that does not load](#fix-a-save-that-does-not-load)
- [Related](#related)

<!-- END doctoc -->

## Save and load your place

ROM Weaver keeps two kinds of progress: **save states** (instant emulator snapshots of your exact moment) and **in-game saves** (saves made inside the game itself, often called SRAM).

**Save** in the player bar stores a save state in the next free slot. When all nine slots are in use, **Save** replaces the outlined slot. Select **Load** to see the slots as pictures and pick one to jump back to it.

Note: ROM Weaver 0.30.0 updated its emulator engines (cores), so save states from an earlier version may not load, though in-game saves are unaffected.

In **Save states**:

- Select a slot's name to replace, download, or delete it. For an empty slot, **Save here next** makes the next **Save** write there.
- Pick the picture size from the list above the slots.
- **Auto save** holds the place from your last **Stop**, or from when you [left the game without it](#go-back-to-a-game-you-left).
- **Load a state file** loads a downloaded state.
- To get a file from **Save** instead, set **When you save a state** to **Download**.

The emulator's state hotkeys use the same slots.

PlayStation 2 games have no slots, but they do get an auto save.

A message confirms each save, load, delete, and restart. Select **Undo** in it to go back. A message with **Undo** stays until you close it. It also goes away when you do something else that can be undone, or save over the slot that it restores. A restart with another save, or an imported save, removes it too.

**Undo** after a load or a restart drops the progress made since.

ROM Weaver stores the game's in-game save (static RAM, or SRAM) as you play. **In-game save** lists the recent saves and marks the one in use. Select an older one to restart the game from it. **Undo** takes you back to where you were.

**Saves to keep** sets how many the list holds: 3, 5, 10, or 20. You can also export or import a save file there. The save age on the card above the player opens this section. In fullscreen, it is in the player's title.

PlayStation 2, PSP, GameCube, Wii, and Nintendo 3DS games have no list. They save to a shared card or to folders.

Save states and SRAM stay in this browser. Save states of 8 MB or more are stored compressed. Nintendo 64, PSP, GameCube, and Wii states are often that large. A downloaded state is not compressed, so other emulators can read it.

Each save uses the ROM's SHA-1 checksum as its identity. The record also stores the file name as a display name. Thus, the same ROM finds its save after you rename the file. A PlayStation, Saturn, or GameCube disc also finds its save after you compress or extract it. Examples are BIN to CHD and ISO to RVZ. See [Browser save IDs](../reference/emulator-support.md#browser-save-ids) for the formats that share a save.

The card above the player shows the game's title, or its file name if unidentified. Open **Properties** on it for the complete SHA-1, or the save ID of a disc. **Saves & storage** shows the same value as a ROM fingerprint. You only need these values when you troubleshoot a save mismatch.

While the game is stopped, **Load** and **Menu** still open. Picking a state or a save there starts the game with it.

## Go back to a game you left

ROM Weaver auto saves your place on **Stop**. It also saves when you leave a running game without **Stop**. To go back:

1. Load the same ROM in the Emulator. **Auto save** shows how old it is.
2. Select **Resume**. Or select **Start from the beginning** to start the game from its in-game save.

ROM Weaver auto saves when you hide or close the tab. It also saves when you open another page or choose another ROM. A game that ran for less than about ten seconds gets no auto save.

Cartridge, Atari, PlayStation, and Saturn games also auto save while you play. This happens every minute, unless you [choose another interval](#choose-when-it-auto-saves). An in-game save brings the next one sooner. A large save state, such as a Nintendo 64 one, is saved less often.

If the browser closes the page without warning, you lose play since the last auto save. Some devices take more than 50 milliseconds to capture a save state. The game would visibly stall, so timed auto saves stop until it restarts. Leaving the game and **Stop** still auto save.

Each game has one current auto save, separate from its nine slots. It can also keep one earlier auto save. Some systems have limits:

- **PlayStation 2, PSP, GameCube, Wii, and Nintendo 3DS:** there are no auto saves while you play. You get one as you leave, and only on a computer. On a phone or tablet, select **Stop** before you leave.
- **GameCube and Wii:** the auto save takes a few seconds after you hide the tab or open another page. Stay away from the game until then. Before you close the tab or choose another ROM, select **Stop**.
- **Nintendo 3DS:** the state of a large game can be too large for the browser to store. Save inside the game too.
- **PlayStation 2:** the auto save takes a moment after you hide the tab. There is none while the game writes its memory card. Before you close the tab, select **Stop**.

If you start from the beginning, the auto save that you did not use stays. Find it in **Save states** as **Earlier auto save**. It stays until you start over again from a newer one. PlayStation 2 has no **Save states**, so you cannot open its earlier auto save.

If the in-game save is newer than the auto save, the Emulator says so. Start from the beginning to use that save. If you select **Resume**, what you save next goes to a [conflicting copy](#fix-a-conflicting-or-unreadable-save), so the newer save stays.

An update of ROM Weaver can change the emulator. An auto save from before may then not open, and the Emulator warns you. The in-game save still works.

### Choose when it auto saves

Open **Settings**, then **Emulator**, and find **Auto save** under **All games**. In the player, the same choices are in **Menu**, then **Save states**.

- **Auto save as you play:** turn this off to auto save only on **Stop**.
- **Auto save every:** 1, 2, 5, 10, 15, or 30 minutes while you play. The first one comes after about ten seconds.
- **Auto save on Stop:** **Yes**, **No**, or **Ask**. With **Ask**, the game waits while you choose.

After a **Stop** with no auto save, **Resume** goes back to the last one. A game with none has nothing to resume. **Stop** stores the in-game save whatever you choose.

Nothing is auto saved as you play while [save storage is off](#disable-save-storage). A backup or sync does not include auto saves.

## Start a hack with the original game's save

A hack, another revision, or another region of a game is a different ROM. It has a save of its own. When you load a ROM that has no in-game save and another version of the game has one, the Emulator offers to copy it:

1. Load the hack or the other version in the Emulator.
2. Select **Copy save** beside the save that you want to start with. The game restarts with the copy.
3. To go back, select **Undo** in the message over the game. The game restarts with the save it had before, or with none.

The offer closes after 10 seconds, or later if you are using it. The message with **Undo** stays until you close it or the game restarts with another save. You can also copy from **Menu**, then **In-game save**.

The save that you copy from stays as it is. Later progress in one version does not change the other. A copy may not work when the versions store their saves differently, so check the game's Continue menu. Save states are not copied, because a state fits only the ROM that made it.

A copy does not delete any save. Saves stored before it, or between it and **Undo**, stay in the game's recent saves. See [Versions of a game](../reference/emulator-support.md#versions-of-a-game) for how ROM Weaver recognizes them.

## Load a save from another emulator

1. Drop the save in the Emulator. Or drop it on the home page and select **Play with it**. You can drop its ROM with it. The home page then opens the Emulator without asking.
2. If you dropped the save alone, add the ROM for that game in the Emulator, unless the game is already loaded.
3. Check your progress in the game's own load menu.

The Emulator converts the save to what the game's emulator core reads. Files from other emulators, flashcarts, and cheat devices load too. The [save container table](../reference/save-editor.md#save-containers) lists them. Rename a Nintendo 64 DexDrive `.n64` file to `.mpk` first, because `.n64` is also a ROM extension.

The game restarts with the save. ROM Weaver stores the save for that ROM if the ROM has no stored save.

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
3. Choose the exported ROM Weaver ZIP file, then select **Import**.
4. Confirm that the ROM name and SHA-1 appear under **Emulator saves**.
5. Load the same ROM in the Emulator.
6. The in-game save loads automatically. For a save state, select **Load** in the player bar, then the slot's picture.

**Saves & storage** also accepts the older uncompressed JSON export.

A game that holds only an auto save shows as **Auto save**. It has no backup.

You can also drop an exported ZIP or JSON file on any page. **Saves & storage** opens with the file ready to import; select **Import** to restore it. If the drop also holds ROMs, those are opened first.

A backup replaces the in-game save only if it contains one. If it contains only save states, you keep your in-game save. Slots missing from the backup also stay on this device. The import form shows the name and date of the existing save so you can export it first.

### Back up every game

To back up every game, select **Export saves & settings** in **Saves & storage**. With no custom emulator settings, the button reads **Export all saves**. The ZIP holds one JSON backup per game plus custom settings, controls, overrides, and cheats. A game whose save cannot be exported is left out, and the panel names it. Importing it restores them and reports the count.

**Export settings** unlocks once you change an emulator setting. It downloads a `.rw-emulator-settings.json` file that you can import or drop on any page.

### Import a raw save file

To import an uncompressed save file (`.srm`, `.sav`, or `.state`):

1. Open **Settings**, then select **Saves & storage**. On a phone, open [**Menu** → **Storage**](browser-settings.md#open-a-section-on-a-phone).
2. Select **Import save**.
3. Choose the `.srm`, `.sav`, or `.state` file.
4. Select **SRAM** (for an in-game save) or **Save state** (and choose its slot).
5. Enter the ROM's 40-character SHA-1, or the disc save ID. Copy it from **Properties** on the card above the player. You can also copy it from **Saves & storage** or **Identify**.
6. Select **Import**. A save whose extension names its system, such as `.dsv` or `.eep`, is converted first.

The import merges with any other save part for the same SHA-1. You can select **Delete** before the import if you want to test the complete restore process.

To load a save without the ROM's SHA-1, [drop it in the Emulator](#load-a-save-from-another-emulator).

### Fix a conflicting or unreadable save

When a game saves after another tab or an import changed its stored save, ROM Weaver keeps both. The changed save stays. The game's own save is listed beside it as a **conflicting copy**. The next play uses the stored save. To use the copy instead, select **Export** beside it, then import that file. This restores the copy’s in-game save if it has one. For each slot already on this device, the newer state wins. If either state lacks a save time, the device keeps its state. PlayStation 2 games share one memory card. Two of them open in two tabs can do this too.

If the stored save cannot be read when a game starts, the page says so. The game then starts without it. The stored save stays, and a new in-game save goes to a conflicting copy. A new save state still replaces the stored one.

A stored PlayStation 2 card of the wrong size cannot be used. When a game starts, the card is kept in **Saves & storage** as **PlayStation 2 memory card (wrong size)**. The game then starts with a blank card that saves as usual. The page says so.

## Keep saves on your own server

Saving to a server is an alpha feature and is off by default. To try it, open **Settings** and turn on **Enable alpha tools**. After you set up a WebDAV server, write exported saves to a folder on it. You can also load one back from there. A web folder listing and an S3 bucket can only be read, so exports download as usual.

1. Set up a WebDAV server as described under [Play ROMs from your own server](play-roms-from-folder-or-server.md#play-roms-from-your-own-server).
2. Export a save or save state from the player's menu or **Saves & storage**. You can also write one in the Save editor.
3. Under **Save to your server**, open the folder to use and select **Save here**. If a file of that name is there, the button reads **Replace**. **Download to this device** downloads the file instead.

The next export opens in the same folder. To load a save, use **Import** in the player's menu. In **Saves & storage**, use **Import save**. You can also use **Add files**, then pick the file from your server.

To save, the server must also allow the `PUT` method with CORS. [Let the site read your server](play-roms-from-folder-or-server.md#let-the-site-read-your-server) lists the other methods and headers. Create the folder on the server first; exporting a save does not make folders.

### Sync saves and settings

Sync is part of the same alpha feature. It needs a WebDAV server and starts off.

1. Set up the server in **Settings**, under **Your server**.
2. Open **Saves & storage** and find **Your server**.
3. Select **Sync saves and emulator settings**.

Sync copies in-game saves, save states, and emulator settings to `rom-weaver-sync` on the server. Each game has its own folder there, named with the SHA-1 of the ROM. PlayStation 2 games share one folder, `ps2-memory-card`. A GameCube game's folder holds its whole memory card as `save.srm`. PSP games share `psp-memory-stick/psp-memory-stick.zip`, which holds their save folders. On a preset server with a save folder, `rom-weaver-sync` is inside that folder.

- Starting a game first brings its saves and your settings up to date. If the server does not answer, the game starts with the saves on this device.
- A save made here is sent as it is stored. A settings change is sent three seconds after the last change.
- **Sync now** covers your settings and every game with a save on this device. A game you have not played here gets its saves when you first start it.
- If both this device and the server changed, nothing is written until you choose. You are asked when you start a game or select **Sync now**. The other one stays on the server, in a file with `conflict` in its name, such as `psp-memory-stick.conflict-YYYYMMDD-HHmmss.zip`.
- If a newer in-game save arrives, or you import or edit one, after you stop or leave a game, **Resume** keeps what you save next as a conflicting copy on this device. PlayStation saves go to the newer memory card instead.
- Deleting one save state here keeps the server's copy, and it stays deleted here. Deleting all of a game's saves here restores the server's copies on its next start.

Do the same on each device. Turn sync on after entering the password, because a new tab asks for it again.

Besides those methods, the server must allow `GET` and `PUT` with CORS. Sync also sends `MKCOL` to make folders. A server that refuses it must create missing folders on `PUT`, as built-in storage does.

## Disable save storage

1. Open **Saves & storage**.
2. Clear **Store emulator saves on this device**.

New save states, places, and SRAM are not stored while this setting is off. The Emulator warns about it beside the game. The player menu does not offer stored saves or save states then. Existing saves remain in **Saves & storage** until you delete them.

Use the **Delete** action in **Saves & storage** to remove one game's saves. It asks first, and you can select **Export** in that question to keep a copy. Use your browser's site-data controls to remove all ROM Weaver data.

## Fix a save that does not load

- **A save does not appear:** load the same ROM. ROM Weaver finds saves by the ROM's SHA-1 checksum, or by a disc's save ID. See [A save won't load or doesn't appear](browser-settings.md#a-save-wont-load-or-doesnt-appear).
- **An imported save does not load:** confirm that its value matches the ROM shown in **Saves & storage**.

## Related

- [Play a game in the browser](test-roms-in-browser.md): loading, controls, and settings.
- [Sync saves with a local folder](play-roms-from-folder-or-server.md#play-roms-from-a-local-folder): keep saves beside your ROMs.
- [Convert a game save](convert-game-saves-browser.md): change a save's format for another emulator or a flashcart.
