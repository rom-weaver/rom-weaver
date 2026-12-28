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

Open **Settings** from navigation, or **Menu** → **Settings** at the bottom-right on a phone. Change preferences, then select **Save**.

<a id="open-a-section-on-a-phone"></a>

On a computer, the other sections, such as **Offline app** and **Saves & storage**, are listed beside the settings. On a phone, each section has its own entry in **Menu**: **Offline** opens **Offline app**, and **Storage** opens **Saves & storage**. **Find** is in the top bar on a computer and at the bottom of **Menu** on a phone.

Select the information button beside a setting to read what it does.

| Group | Settings |
| --- | --- |
| Webapp | **Language**, **Accent**, **File size units**, **Log level**, **Show detailed file information**, **Keep an offline copy**, **Show practice-run links**, **Ask for support after a run**, **Enable alpha tools** |
| Compression | **Download format**, **Compression level**, **Threads** |
| Codecs and RVZ | ZIP, 7z, RVZ, CD, and DVD codecs, and the RVZ block size |
| Behavior | **What a shared weave includes**, **Download after patching**, **Open the Emulator after patching**, **Verify boot after Apply**, **Store emulator saves on this device**, **Keep tested ROMs on this device**, **Repair the header checksum**, **Name outputs after the identified title**, **Only patch ROMs whose checksum matches** |
| Emulator | **All games**, **System**, and **Game** scopes; **Video & speed**, **Audio**, **Controls & on-screen pad**, and **Core options** |

**Emulator** in **Settings** saves immediately, like **Theme**, **Accent**, and **Your server**, without waiting for **Save**. It sets defaults for **All games**, overrides for one **System**, and overrides for one **Game**, keyed by the ROM's SHA-1. It covers **Video & speed** (such as **Aspect ratio**, **Screen filter**, **Rewind**, and **Fast forward speed**), **Audio** (**Volume** and **Mute** apply to all games), **Controls & on-screen pad** bindings and pad options, and **Core options**. For playing a game and the in-player menu, see [Test ROMs in the browser](test-roms-in-browser.md).

The ones most likely to change a result:

- **Only patch ROMs whose checksum matches** (on by default) stops Apply when a patch was made for a different ROM.
- **Repair the header checksum** (off by default) corrects the checksum stored inside the patched game, for systems that have one.
- **Name outputs after the identified title** (on by default) uses the identified game name. Turn it off to name outputs after the input file.
- **Verify boot after Apply** (off by default) boots the result in a hidden emulator, for systems the Emulator can play.
- **Keep tested ROMs on this device** (off by default) keeps a copy of each ROM you play in the Emulator.
- **Enable alpha tools** (off by default) adds [saving exported saves to a WebDAV server](test-roms-in-browser.md#keep-saves-on-your-own-server).

**Show practice-run links** adds links such as **Patch a practice ROM** below empty drop zones for [practice runs](../reference/guided-runs.md). **Ask for support after a run** shows a small card under the download after a successful run, with links to buy a coffee or star the project; turning it off, or choosing **Don’t ask** on the card, stops it. **Advanced** shows **Threads**, the codecs, and the RVZ block size. Keep automatic thread selection unless limiting resources.

A self-hosted copy can choose other starting values; your saved changes still apply there, and **Defaults** returns to that copy's values.

Apart from **Enable alpha tools**, no setting hides or unlocks a feature. The Save Editor's **Beta** badge marks a newer tool that is open to everyone.

On phones, leave Settings with bottom-right **Close**, a right swipe from the left edge, or the browser's back gesture.

Navigation’s separate **Theme** (light, dark, or system) and **Accent** (highlight color) controls apply immediately, as do the Theme and Accent choices inside the Settings dialog. **Optional ROM databases** download or delete immediately. Toggling **Advanced** persists immediately, while edits to the fields it reveals wait for **Save**.

**Emulator** settings save immediately too. Live changes to shaders, speed, controls, and volume apply to a running game. **Rewind** and **Aspect ratio** apply after restarting the game. Other settings in **Webapp**, **Compression**, **Codecs and RVZ**, and **Behavior** wait for **Save**.

## Prepare for offline use

1. While online, confirm **Keep an offline copy** is on in **Settings** (it starts on). If you turned it off, enable it and select **Save**. If browser data saver is on, open **Offline app** (on a phone, **Menu** → **Offline**) and select **Download offline copy**.
2. Wait for the app's offline download to finish.
3. Reopen **Settings** and select the **Optional ROM databases** you need. These choices download immediately.

**Offline active** in **Offline app** confirms caching is complete. It covers the app, built-in identify and cheat databases, every emulator core, and selected **Optional ROM databases**. Keep ROMs and patches locally. Browser-menu installation does not verify these resources.

Before relying on offline use, disconnect, reopen rom-weaver, and run a small local job.

Remote weaves need network access unless their files are local. Browser storage eviction can remove cached assets.

[Offline behavior](../explanation/local-first.md#offline) explains these limits. [Test a ROM](test-roms-in-browser.md) covers emulator controls.

## Back up saves and manage storage

Before clearing site data, [export emulator saves](test-roms-in-browser.md#export-and-restore-a-save). **Export saves & settings** in **Saves & storage**, under **Emulator saves**, also backs up your emulator settings, controls, per-system and per-game overrides, and cheats, and importing that backup restores them. **Export settings** becomes available after you change an emulator setting and saves your emulator settings on their own.

Inspect saves in **Saves & storage** (on a phone, **Menu** → **Storage**); enable **Advanced** to include working files. Clear an **Optional ROM databases** selection in Settings to remove that group's cached data.

Remove only unneeded data: browser site-data controls can erase the entire app cache.

See [Privacy](../legal/privacy.md) for stored data and [Webapp status](../hosting/webapp-runtime-status.md) for version/offline labels.

## Fix storage, memory, save, and archive errors

Paste an error into **Find** to reach its steps here. Storage and memory are different limits. Storage is the disk space the browser lets rom-weaver keep between jobs. Memory is what a job holds while it runs. Freeing storage does not fix a memory error.

### Browser storage is full

The job's error reads "Couldn't save the result. Free up storage, or choose a folder the browser can write to."

1. Select **Open Saves & storage** in the error, or open **Settings**, then **Saves & storage**. On a phone, open **Menu** → **Storage**.
2. Delete kept ROMs you no longer need. Deleting a kept ROM keeps its save.
3. Clear any **Optional ROM databases** selection you do not use. You can download it again later.
4. Close **Saves & storage**, then select **Try again**.

If you saved into a folder, choose one the browser can write to, or download the result instead. Free disk space on the device too, because browsers base their storage limit on it. Before you clear site data, [export your saves](test-roms-in-browser.md#export-and-restore-a-save): clearing site data removes saves, kept ROMs, and the offline copy. See [Keep tested ROMs across visits](test-roms-in-browser.md#keep-tested-roms-across-visits) for how kept ROMs use storage.

### There wasn't enough memory to finish this

The browser ran out of memory during the job, so it stopped before writing a result.

1. Close other tabs and apps that use a lot of memory.
2. Reload rom-weaver, then run the job again.
3. On a phone or tablet, try a computer. Mobile browsers allow a page less memory.

If the error keeps coming back for the same file, use the [native CLI](../tutorials/cli-first-weave.md), which is not bound by a browser tab's memory limit.

### A save won't load or doesn't appear

rom-weaver finds a save by the ROM's SHA-1 checksum, not its file name. A patched, trimmed, or differently dumped ROM has another SHA-1, so it does not find the original ROM's save. PlayStation, Saturn, and GameCube discs use a save ID instead, which [most formats of a disc share](../reference/formats.md#browser-save-ids).

1. Load the ROM in the Emulator. The panel above the player shows its file name and SHA-1, or its save ID for a disc.
2. Open **Settings**, then **Saves & storage** (on a phone, **Menu** → **Storage**), and compare that value with each save's ROM fingerprint.
3. If no fingerprint matches, load the exact ROM you played before, or [import the save](test-roms-in-browser.md#export-and-restore-a-save) with the value shown for the ROM you load now.

New saves are not stored while **Store emulator saves on this device** is off. A save dropped without its ROM waits in the Emulator until you add a ROM for the same system.

### This archive is damaged or unsupported

The job's error reads "This archive is damaged or unsupported. Choose another archive or extract it on your device first." rom-weaver could not read the archive, so it could not find the ROM or patch inside.

1. Open **Technical details** in the error to see what failed.
2. Check that the [archive format is supported](../reference/formats.md#container-and-compression-formats).
3. Download the archive again. An incomplete download can cause this error. If the source lists a checksum, [compare it](checksum-roms-browser.md).
4. If it still fails, extract the archive on your device and add the file inside.

rom-weaver opens archives inside other archives, up to 8 levels deep. If a job stops because they are nested deeper, extract the outer archive on your device, then add the file inside or the inner archive.
