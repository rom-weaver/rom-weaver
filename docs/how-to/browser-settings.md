# Settings and offline use

Change preferences, prepare offline assets, back up game saves, and manage local browser storage in **Settings** without leaving the app.

<a id="set-up-the-browser-app"></a>

<!-- START doctoc -->
## Table of contents

- [Change preferences](#change-preferences)
- [Prepare for offline use](#prepare-for-offline-use)
- [Back up saves and manage storage](#back-up-saves-and-manage-storage)
- [Fix storage, memory, save, and archive errors](#fix-storage-memory-save-and-archive-errors)
  - [Browser storage is full](#browser-storage-is-full)
  - [There wasn't enough memory to finish this](#there-wasnt-enough-memory-to-finish-this)
  - [A save won't load or doesn't appear](#a-save-wont-load-or-doesnt-appear)
  - [This archive is damaged or unsupported](#this-archive-is-damaged-or-unsupported)

<!-- END doctoc -->

<a id="enable-beta-tools"></a>

## Change preferences

1. Open **Settings** from the navigation bar, or **Menu** → **Settings** at the bottom-right on a phone.
2. Change the settings you want. Select the information button beside any setting to read what it does.
3. Every change saves as you make it. A field marked as not valid keeps its last saved value.

To restore starting values, select **Defaults** and confirm. **Emulator** and **Your server** settings stay as they are.

On phones, leave Settings with bottom-right **Close**, a right swipe from the left edge, or your browser's back gesture.

<a id="open-a-section-on-a-phone"></a>

Select a group under **Settings** at the side, or along the top on a phone. That jumps to the group.

On a computer, **Offline app** and **Saves & storage** sit beside Settings, and **Find** is in the top bar. On a phone, **Menu** holds separate entries for **Settings**, **Offline** (opens **Offline app**), **Storage** (opens **Saves & storage**), and **Find**.

The settings most likely to change how a job behaves:

- **Only patch ROMs whose checksum matches** (on by default): stops patching if your ROM does not match the file the patch expects.
- **Repair the header checksum** (off by default): updates the internal checksum inside the patched ROM on systems that use one.
- **Name outputs after the identified title** (on by default): names downloads using the matched game title instead of the input filename.
- **Verify boot after Apply** (off by default): tests whether the patched game boots in a hidden emulator on supported systems.
- **Enable alpha tools** (off by default): adds [saving exported saves to your own WebDAV server](emulator-saves-browser.md#keep-saves-on-your-own-server).
- **Show practice-run links** and **Ask for support after a run**: toggle sample links under empty drop zones for [practice runs](../reference/guided-runs.md) and the optional support card shown after a run.
- **Advanced**: reveals **Threads** (parallel CPU workers; keep automatic unless your device slows down or runs low on memory), **Codecs**, **RVZ**, and **File names**.

In **Emulator**, **All games** holds defaults, **System** overrides one console, and **Game** overrides one ROM. Live changes to screen filters (shaders), speed, controls, and volume apply to a running game immediately; **Rewind** and **Aspect ratio** apply after restarting the game. See [Test ROMs in the browser](test-roms-in-browser.md) for the in-player menu.

Apart from **Enable alpha tools**, no setting hides or unlocks a feature. The Save Editor's **Beta** badge marks a newer tool that is open to everyone. A self-hosted copy can set different starting values, and **Defaults** returns to that copy's values.

| Group | Settings |
| --- | --- |
| Webapp | **Theme**, **Language**, **Accent**, **File size units**, **Log level**, **Show detailed file information**, **Keep an offline copy**, **Show practice-run links**, **Ask for support after a run**, **Enable alpha tools** |
| Compression | **Download format**, **Compression level**, and (with **Advanced** on) **Threads** |
| Codecs *(Advanced)* | **ZIP**, **7z**, **RVZ**, **CD**, and **DVD** compression methods |
| RVZ *(Advanced)* | **Block size** |
| File names *(Advanced)* | **Replacement character** and **Keep original file names** |
| Behavior | **What a shared weave includes**, **Download after patching**, **Open the Emulator after patching**, **Verify boot after Apply**, **Repair the header checksum**, **Name outputs after the identified title**, **Only patch ROMs whose checksum matches** |
| Emulator | **All games**, **System**, and **Game** scopes; **Video & speed**, **Audio**, **Auto save** (under **All games** only), **Controls & on-screen pad**, and **Core options** (system-specific settings) |
| Your server | Connect a personal file server (WebDAV, web folder listing, or public S3 bucket) to browse and play ROMs from it |

A few choices sit beside what they control instead:

- **Saves & storage:** **Store emulator saves on this device** (on by default), and [syncing](emulator-saves-browser.md#sync-saves-and-settings).
- **Saves & storage:** **Keep tested ROMs on this device** (off by default). It keeps a copy of each ROM you play in the Emulator, so you do not have to pick it again.
- **Offline app:** **Optional ROM databases**, the extra game-identification databases to keep for offline use.

## Prepare for offline use

1. While online, confirm **Keep an offline copy** is on in **Settings** (it starts on). If you turned it off, enable it. If your browser's data-saver mode is on, open **Offline app** (on a phone, **Menu** → **Offline**) and select **Download offline copy**.
2. Wait for the app's offline download to finish.
3. In **Offline app**, select the **Optional ROM databases** you need. These choices download immediately.

**Offline active** in **Offline app** confirms caching is complete. It covers the app, built-in identify and cheat databases, every emulator core, and selected **Optional ROM databases**. Keep ROMs and patches on your device; installing the site from a browser menu does not verify these resources on its own.

Before relying on offline use, disconnect, reopen ROM Weaver, and run a small local job.

Shared links that fetch files online still need internet access. Your browser may automatically clear cached files if your device runs low on disk space.

[Offline behavior](../explanation/local-first.md#offline) explains these limits. [Play and test a ROM](test-roms-in-browser.md) covers emulator controls.

## Back up saves and manage storage

Before clearing site data, [export emulator saves](emulator-saves-browser.md#export-and-restore-a-save). Select **Export all saves** (which changes to **Export saves & settings** if you have saved custom emulator settings).

Inspect saves in **Saves & storage** (on a phone, **Menu** → **Storage**). Enable **Advanced** to include temporary working files. Uncheck an **Optional ROM databases** entry in **Offline app** to remove that group's cached data.

Remove only unneeded data: browser site-data controls can erase the entire app cache.

See [Privacy](../legal/privacy.md) for stored data and [Webapp status](../hosting/webapp-runtime-status.md) for version and offline labels.

## Fix storage, memory, save, and archive errors

Paste an error into **Find** to reach its steps here. Storage is the disk space the browser lets ROM Weaver keep between jobs, while memory is what a job uses while it runs. Freeing storage does not fix a memory error.

### Browser storage is full

The job's error reads "Couldn't save the result. Free up storage, or choose a folder the browser can write to."

1. Select **Open Saves & storage** in the error, or open **Settings**, then **Saves & storage** (on a phone, **Menu** → **Storage**).
2. Delete kept ROMs you no longer need. Deleting a kept ROM keeps its save.
3. In **Offline app**, turn off any **Optional ROM databases** you do not use. You can download them again later.
4. Close **Settings**, then select **Try again**.

If you saved into a folder, choose one the browser can write to, or download the result instead. Free disk space on your device too, because browsers base their storage limit on it. Before clearing site data, [export your saves](emulator-saves-browser.md#export-and-restore-a-save), because clearing it removes saves, kept ROMs, and the offline copy. See [Keep tested ROMs across visits](play-roms-from-folder-or-server.md#keep-tested-roms-across-visits) for how kept ROMs use storage.

### There wasn't enough memory to finish this

The browser ran out of memory during the job, so it stopped before writing a result.

If you were creating a `.bps` patch, first choose the `.xdelta` format instead and create it again.

1. Close other tabs and apps that use a lot of memory.
2. Reload ROM Weaver, then run the job again.
3. On a phone or tablet, try a computer. Mobile browsers allow a page less memory.

If the error keeps coming back for the same file, use the native [command-line interface (CLI)](../tutorials/cli-first-weave.md), which is not bound by a browser tab's memory limit.

### A save won't load or doesn't appear

ROM Weaver matches each save to the exact game file using its SHA-1 digital fingerprint, not its filename. Renaming a file keeps your save, while patching, trimming, or using a different copy creates a new file that will not see the old save. PlayStation, Saturn, and GameCube discs share a **Save ID** across formats instead.

1. Load the ROM in the Emulator. Open **Properties** on the card above the player. It shows the SHA-1, or the **Save ID** for a disc.
2. Open **Settings**, then **Saves & storage** (on a phone, **Menu** → **Storage**). Compare that value with each save's ROM fingerprint.
3. If no fingerprint matches, load the exact ROM you played before, or [import the save](emulator-saves-browser.md#export-and-restore-a-save) using the value shown for the ROM you load now.

New saves are not stored while **Store emulator saves on this device** is off. A save dropped without its ROM waits in the Emulator until you add a ROM for the same system.

### This archive is damaged or unsupported

The job's error reads "This archive is damaged or unsupported. Choose another archive or extract it on your device first." ROM Weaver could not read the archive, so it could not find the ROM or patch inside.

1. Open **Technical details** in the error to see what failed.
2. Check that the [archive format is supported](../reference/formats.md#container-and-compression-formats).
3. Download the archive again. An incomplete download can cause this error. If the source lists a checksum, [compare it](checksum-roms-browser.md).
4. If it still fails, extract the archive on your device and add the file inside.

ROM Weaver opens archives inside other archives, up to 8 levels deep. If they are nested deeper, extract the outer archive on your device first, then add the file or inner archive inside.
