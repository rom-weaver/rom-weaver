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

Shared patch recipes (remote weaves) and their files are downloaded from where they are hosted. Game-lookup databases (identify packs) and browser emulator software (cores) are downloaded as app files when needed, or saved ahead of time in your offline copy. These downloads do not upload your local files.

## Where files live while a job runs

Large temporary files are written to browser-managed local storage while a job runs, because a multi-gigabyte disc image does not fit in memory. That storage belongs to your browser and stays on your disk. Temporary working files and stored emulator saves serve different purposes. Pressing **Reset** clears your current workflow, not your saved game backups.

[Privacy](../legal/privacy.md) documents browser storage, logs, analytics, and every network request the site makes.

<a id="your-original-is-never-modified"></a>

## When your original files change

The browser reads your selected files and produces a separate result. Every browser workflow leaves the selected input unchanged except one: Playlist saving into a folder you allowed it to change.

Playlist can add a playlist file to a game folder you open. It can also rename the original disc and track files there. When it renames them, it also rewrites the `.cue` and `.gdi` sheets that name them. A rename that stops partway, for example because the tab closed, can leave the folder half renamed. When it saves a ZIP instead, it only renames copies. [Make an M3U playlist](../how-to/make-playlist-browser.md#rename-the-discs) covers the choices and [recovery](../how-to/make-playlist-browser.md#recover-an-interrupted-rename).

The CLI changes or moves originals only when you ask for it: `rename` and `playlist --rename` rename files where they are unless you pass an output folder, `--mode copy`, or `--mode hardlink`, `--mode move` moves them into an output folder, `trim --in-place` rewrites its source, and `--force` allows overwriting an existing output. [Trim a ROM from the CLI](../how-to/cli-trim.md) and [Make an M3U playlist from the CLI](../how-to/cli-playlist.md) document those choices. A preserved clean original remains useful for later patches.

## What this costs you

The webapp targets the last two major versions of Chrome, Edge, Firefox, Safari, and iOS Safari. These browsers still impose limits:

- **Memory and storage are the browser's, not the machine's.** A browser tab can run out of room on a large disc image long before your computer would.
- **Capabilities vary by browser.** Multi-threaded WebAssembly, large-file storage, and installable app support differ across browsers. The top bar reports offline readiness. In **Detailed** view, the Apply, Create, Weave, and Trim headers show the thread count. The **About** tab (next to **Settings** and **Offline app**) shows build and environment details; see [Webapp runtime status](../hosting/webapp-runtime-status.md).
- **Nothing is shared between devices.** There is no account or built-in synchronization.

When a browser cannot finish a large job, the CLI is the same engine without the browser's limits. [Browser and CLI](browser-and-cli.md) covers the choice.

## Offline

With an offline copy, cached app code, every emulator core, selected identify databases, and local files can be used offline. Unselected identify databases and remote weave sources still need a connection. Browser storage eviction can remove cached assets.

[Set up offline use](../how-to/browser-settings.md#prepare-for-offline-use) covers preparation. [Back up emulator saves](../how-to/emulator-saves-browser.md#export-and-restore-a-save) covers progress stored in the browser.

## Related

- [Privacy](../legal/privacy.md) for the detailed statement.
- [Self-hosting](../hosting/self-hosting.md) if you would rather serve the app yourself.
