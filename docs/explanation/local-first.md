# Why your files stay on your device

rom-weaver is a local-first tool. The webapp is a program your browser downloads and then runs on your own machine, not a service you upload files to.

This page explains what that means in practice and where the limits are.

<!-- START doctoc -->
## Table of contents

- [Nothing is uploaded](#nothing-is-uploaded)
- [Where files live while a job runs](#where-files-live-while-a-job-runs)
- [When your original files change](#when-your-original-files-change)
- [What this costs you](#what-this-costs-you)
- [Offline](#offline)
- [Related](#related)

<!-- END doctoc -->

## Nothing is uploaded

Reading, checksumming, patching, compressing, and writing all happen inside your browser tab, on your device. The hosted site sends you app code and normal web assets. The files you choose never travel back.

The patching engine is compiled to WebAssembly and runs in your browser's workers. There is no server-side patching endpoint for your files to go to, and no account to attach them to.

Remote weaves and their sources are downloaded from their hosts. Identify packs and emulator cores are downloaded as app assets when needed, or ahead of time by the offline copy. These downloads do not upload your local files.

## Where files live while a job runs

Large intermediate files are written to browser-managed local storage while a job runs, because a multi-gigabyte disc image does not fit in memory. That storage belongs to your browser and stays on your disk. Workbench files and stored emulator saves serve different purposes; clearing a workbench is not a save backup.

[Privacy](../legal/privacy.md) documents browser storage, logs, analytics, and every network request the site makes.

<a id="your-original-is-never-modified"></a>

## When your original files change

The browser reads your selected files and produces a separate result. Every browser workflow leaves the selected input unchanged except one: Playlist saving into a folder you allowed it to change.

The **in folder** format of Playlist needs write access to the game's folder, and its **Rename** choice decides what it changes there:

- **Keep the names** adds only the playlist file. The discs keep their names, and the playlist never replaces a file that already exists.
- **Rename discs and save playlist** renames the original disc and track files in place and rewrites every affected `.cue` and `.gdi` sheet to name the renamed tracks.

The **.zip** format never touches the folder: its **Rename** choice renames copies inside the ZIP. A rename in the folder that stops partway, for example because the tab closed, can leave the folder half renamed; [Make an M3U playlist](../how-to/make-playlist-browser.md#recover-an-interrupted-rename) covers recovery.

The CLI can modify files when explicitly requested: `trim --in-place` rewrites its source, and `--force` permits overwriting an existing output. [Trim a ROM from the CLI](../how-to/cli-trim.md) documents those choices. A preserved clean original remains useful for later patches.

## What this costs you

The webapp targets the last two major versions of Chrome, Edge, Firefox, Safari, and iOS Safari. These browsers still impose limits:

- **Memory and storage are the browser's, not the machine's.** A browser tab can run out of room on a large disc image long before your computer would.
- **Capabilities vary by browser.** Threaded WebAssembly, large-file storage, and installable app support are not uniform. The masthead reports offline readiness. Apply, Create, Weave, and Trim headers show the thread count. **About** in **Settings** shows build and environment details; see [Webapp runtime status](../hosting/webapp-runtime-status.md).
- **Nothing is shared between devices.** There is no account or built-in synchronization.

When a browser cannot finish a large job, the CLI is the same engine without the browser's limits. [Browser and CLI](browser-and-cli.md) covers the choice.

## Offline

With an offline copy, cached app code, every emulator core, selected identify databases, and local files can be used offline. Unselected identify databases and remote weave sources still need a connection. Browser storage eviction can remove cached assets.

[Set up offline use](../how-to/browser-settings.md#prepare-for-offline-use) covers preparation. [Back up emulator saves](../how-to/test-roms-in-browser.md#export-and-restore-a-save) covers progress stored in the browser.

## Related

- [Privacy](../legal/privacy.md) for the detailed statement.
- [Self-hosting](../hosting/self-hosting.md) if you would rather serve the app yourself.
