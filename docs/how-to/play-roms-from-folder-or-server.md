# Play ROMs from a folder or your own server

Play your ROM library in the browser emulator without picking each game's file again. Use a folder on your device or a server you run.

Playing from a folder needs a Chromium-based browser. For one game at a time, [load a ROM](test-roms-in-browser.md#load-a-rom).

<!-- START doctoc -->
## Table of contents

- [Play ROMs from a local folder](#play-roms-from-a-local-folder)
  - [Sync saves with a folder](#sync-saves-with-a-folder)
- [Play ROMs from your own server](#play-roms-from-your-own-server)
  - [Let the site read your server](#let-the-site-read-your-server)
  - [Search your server](#search-your-server)
  - [Choose what to do with a file](#choose-what-to-do-with-a-file)
- [Keep tested ROMs across visits](#keep-tested-roms-across-visits)
- [Related](#related)

<!-- END doctoc -->

## Play ROMs from a local folder

In Chrome, Edge, Brave, and other Chromium-based browsers, the Emulator plays ROMs straight from a folder on your device without copying them into browser storage. Safari and Firefox lack this folder picker, so they hide **Local folder**—use **Load a game** or [Keep tested ROMs across visits](#keep-tested-roms-across-visits) instead.

1. Open [ROM Emulator](https://rom-weaver.com/rom-emulator).
2. Under **Load a game**, find **Local folder** and select **Choose ROMs folder**.
3. Choose the folder that holds your games and allow read access. ROM Weaver never asks for write access to your ROMs folder.
4. Search or scroll the listed ROMs, then select **Play**. The game reads from the file in your folder.
5. On a later visit, select **Reconnect folder** if the page asks for access again.

To play from a different folder, select **Change folder**. **Forget folder** removes ROM Weaver's stored access to the folder. It leaves the files in it untouched.

### Sync saves with a folder

Select **Choose saves folder** and pick a subfolder or another folder. Do not pick the ROMs folder itself or a folder above it. Then:

- Keep **Sync saves with this folder** checked to sync saves to that folder. For most games, it writes in-game saves as `<game>.srm` and save-state slots 1–9 as `<game>.slot<N>.state`. They go in the same subfolders as the ROM. If another ROM already synced under `<game>`, the new one uses a longer name, so it does not overwrite those saves. PlayStation 2 games sync only their shared `ps2-memory-card.ps2` at the saves folder's root. A GameCube game syncs its whole memory card as `<game>.srm`. All PSP games share one memory stick, which syncs as `psp-memory-stick.zip` at the saves folder's root.
- Select **Sync now** to reconcile the saves folder with browser saves. Use it after reconnecting or changing saves outside ROM Weaver. A running game keeps its in-game save: if that save changed in the folder, ROM Weaver loads it the next time you play the game from that folder.
- Select **Reconnect saves folder** if the browser asks for access again.
- **Disconnect saves folder** stops syncing and removes stored access and sync metadata for that folder. It leaves the files on disk.

If a save changed on disk and in the browser, ROM Weaver keeps your browser save. It leaves the disk file alone. A browser save then writes `<game>.conflict-YYYYMMDD-HHmmss.srm` instead of overwriting the disk file. A save state uses `<game>.slot<N>.conflict-YYYYMMDD-HHmmss.state`, PlayStation 2 uses `ps2-memory-card.conflict-YYYYMMDD-HHmmss.ps2`, and PSP uses `psp-memory-stick.conflict-YYYYMMDD-HHmmss.zip`.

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

In the Emulator, ROM files, patches, and archives are listed. A disc made of several files plays only from an archive. A `.cue` with its `.bin` tracks is one. Other pages list the file types they accept.

To keep saves in step with a WebDAV server, see [Sync saves and settings](emulator-saves-browser.md#sync-saves-and-settings).

### Let the site read your server

Your server must use HTTPS (not plain HTTP), and public S3 buckets must allow anonymous listing and reading. It must also allow requests from ROM Weaver using cross-origin resource sharing ([CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/Guides/CORS))—allowing ROM Weaver's origin, `GET` and `PROPFIND`, and the `Authorization`, `Content-Type`, and `Depth` headers, while answering `OPTIONS` preflight checks without requiring sign-in.

Nextcloud does not send these CORS headers by default, so configure them on the server first.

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

## Keep tested ROMs across visits

1. Open **Saves & storage** and enable **Keep tested ROMs on this device**.
2. Accept the browser's persistent-storage prompt if shown.
3. Open a ROM in the Emulator and start the game.
4. After keeping finishes, reload the page. Find it under **Kept ROMs**.
5. Select **Play** to prepare the original file again and load its matching save.

The setting starts off. It keeps original files, including compressed archives, after the game starts. A failed copy shows a notice while the game keeps running. Apply outputs and created patches are excluded. ROMs played [from your own server](#play-roms-from-your-own-server) are kept whether the setting is on or off.

Select **Delete** beside the ROM in the Emulator or in **Saves & storage**, then confirm. This keeps its save. Turning the setting off stops new copies and keeps existing ones.

When storage fills, select **Open Saves & storage** in the job's error message. Delete unneeded kept ROMs, close **Saves & storage**, then select **Try again**. The app never evicts kept ROMs automatically. [Browser storage is full](browser-settings.md#browser-storage-is-full) lists other space you can free.

Use **Protect saves and ROMs from automatic removal** in **Saves & storage** to request persistent storage separately. Browsers can decline. Back up saves before clearing site data; see [Privacy](../legal/privacy.md#what-your-browser-stores) for browser-removal limits.

## Related

- [Play a game in the browser](test-roms-in-browser.md): loading, controls, and settings.
- [Save, load, and back up emulator saves](emulator-saves-browser.md): save states, exports, and syncing with a WebDAV server.
- [Store ROMs and saves on a self-hosted server](../hosting/self-hosting.md#store-roms-and-saves-on-the-server): set up the server side.
