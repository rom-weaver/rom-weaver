# Privacy

Your files stay on your device. ROM Weaver does the work in your browser instead of uploading anything to a server.

<!-- START doctoc -->
## Table of contents

- [What happens to your files](#what-happens-to-your-files)
- [What your browser stores](#what-your-browser-stores)
- [What the app downloads](#what-the-app-downloads)
- [Playing with a friend](#playing-with-a-friend)
- [Browser agents and MCP](#browser-agents-and-mcp)
- [Links to other sites](#links-to-other-sites)
- [How to clear everything](#how-to-clear-everything)
- [Questions and changes](#questions-and-changes)

<!-- END doctoc -->

## What happens to your files

When you pick a file in any workflow, code inside your browser reads it. That includes Apply, Create, Weave, Identify, Trim, Compress, Extract, and the Emulator. The patching engine runs there too, as WebAssembly in background workers. Nothing about that requires a server.

There is no account to make, and your ROMs, disc images, patches, archives, and results are not sent to a ROM Weaver server. The command-line tool is the same story: it reads and writes the paths you give it on your own computer.

Files stay in browser memory or browser storage while you work, and are gone once you download the result and the workflow releases them, or your browser clears its own storage, or you clear it yourself.

## What your browser stores

The app keeps a few things locally so it works across reloads and can handle files too big to hold in memory:

- **Local storage**: your preferences, such as theme and settings. It also holds update state, and current and previous session logs. A log can include file names. If you connect your own server, its address and your user name. A host may preset a server. Then its type, address, user name, and save folder. For each server file you keep, the browser stores its address, size, date, and the server’s version label (ETag), if provided. With save sync on, a checksum of each synced file.
- **Session storage**: your server's password, if you entered one, until the tab closes. It also coordinates offline, update, and security-mode reloads. It remembers which documentation folders are open in the current tab, and limits automatic hidden-tab update reloads to three per session.
- **Cache storage**: the app's own files, so it loads fast and works offline.
- **Browser database (IndexedDB)**: emulator quick save states, in-game saves (SRAM), and the kept-ROM index. Saves and kept ROMs use the game's [save ID](../reference/emulator-support.md#browser-save-ids). For most systems, that is the ROM's SHA-1 checksum. All PlayStation 2 games share one memory card, so exporting or deleting that save affects every one of them. A save can also record the game code or title from the ROM, while file names are display labels. The app does not store a play history.
- **Origin Private File System**: temporary working files and outputs, plus ROMs explicitly kept from the Emulator.
- **Local folder** (Chromium-based browsers): your browser's database (IndexedDB) stores the permission link (handle) and name for your chosen folder and any saves subfolder. Folder sync records include mapped file names, sizes, and SHA-256 checksums.

For local folders, the app reads folder entries when you choose, refresh, or reconnect a folder, and when the Emulator panel opens while folder access is already granted. It reads a ROM when you play it. It reads or writes save files only when a chosen saves subfolder has sync enabled.

**Keep tested ROMs on this device** is off by default. When enabled, it keeps original files played in the Emulator, including compressed archives. ROMs you play from your own server are kept even when it is off. Apply outputs and created patches are excluded. Turning it off stops new copies; existing copies remain until you delete them. Failed copies do not stop the game.

Enabling ROM keeping requests persistent browser storage for saves and ROMs. The protection control in **Saves & storage** makes the same request. A browser can decline it. Clearing site data still removes everything.

Saves can be backed up individually or together using **Export all saves**. Browser storage is not a backup. Safari may remove script-writable data after seven days of Safari use without interaction with this site. Home-screen web apps are exempt from that inactivity limit; see [WebKit's storage policy](https://webkit.org/tracking-prevention/#intelligent-tracking-prevention-itp).

All of it belongs to the ROM Weaver site in your browser and is under your browser's control. The app sets no advertising or tracking cookies.

## What the app downloads

Opening the site downloads what any site downloads: HTML, styles, scripts, the WebAssembly module, fonts, and these pages. Opening the Emulator also downloads the selected, self-hosted EmulatorJS core; with **Keep an offline copy** on, every core downloads in the background. ROM identification, title search, and cheat lookup fetch self-hosted database packs, indexes, and cheat shards during background preparation or on demand when uncached. Those requests identify only the database asset; the ROM checksum and filename are not sent.

As with any website, whoever hosts and routes that traffic can see ordinary request information: an IP address, a browser user agent, the path requested, and a timestamp.

There are no analytics, advertising, or tracking scripts in the deployed app.

If you open a sample workflow, a weave from a URL, or any other remote file, your browser fetches that one thing from wherever it lives, and that server sees the same ordinary request information.

If you connect your own server, your browser contacts it only when you browse, search, play, open a file, or save to it. That includes opening **Add files** on any page. With alpha tools on, it also includes exporting a save with a WebDAV server set up. With save sync on, your browser also contacts the server when you:

- turn it on
- start a game
- store a save
- change an emulator setting
- select **Sync now**

It reads and writes copies of your saves, save states, and emulator settings there.

A search reads the names of all your folders and files. It keeps them in memory until you reload the page. The user name and password go to that server and nowhere else.

## Playing with a friend

[Playing with a friend](../how-to/test-roms-in-browser.md#play-with-a-friend) is an alpha feature and is off by default. Nothing below happens until you select **Invite**, or open an invite link and select **Join**.

- **Your friend** receives the picture and sound of your game as a live video. You receive the buttons they press. Your friend's page also learns which console it is, to show the right buttons. Your ROM, its name, and your saves are not sent. Everything goes directly from one browser to the other, encrypted, and not through a ROM Weaver server.
- **IP addresses:** a direct connection shows each of you the other's IP address. Share the link only with someone you trust with it. Anyone who has the link can try to join.
- **Public relays** introduce the two browsers. They are Nostr servers that other people run. Each one sees your IP address and encrypted messages under a random room name.
- **STUN servers** of Cloudflare and Google tell your browser its own public address. They see your IP address, as any website does.

The browser stores nothing about the game you shared or the friend you played with.

## Browser agents and MCP

A browser AI agent connected through WebMCP can read the open workflow's state. Depending on the workflow, that includes:

- The names and sizes of the files you added, checksums, identification results, and results of the work.
- The values of the visible form fields, such as an output name or pasted cheat codes. Password fields are left out.
- In the Save Editor, every value decoded from the open save. Examples are player names, trainer IDs, money, and inventory. It also includes the names and sizes of the Emulator saves that the page lists.

The agent can change visible form fields. Other actions, such as a run or a download, wait for your approval in a dialog. The agent cannot read a file's raw bytes or choose files for you. What the agent's provider does with the information depends on the provider's terms.

An AI assistant or MCP client that connects to `rom-weaver.com/mcp` sends its search queries to that address. That endpoint cannot reach your local files. [Use MCP and browser agents](../how-to/use-mcp.md) describes both.

## Links to other sites

Links to GitHub, Ko-fi, package registries, and anywhere else are just links. Nothing from those sites is loaded into the app page. They are contacted only when you click, and from then on their own privacy terms apply.

## How to clear everything

Use your browser's site-data controls to look at or delete ROM Weaver's local storage, cache, service worker, and private file storage. Clearing site data is the thorough option and removes everything listed above.

The app's own Reset button is not that. It clears the current workflow and its temporary working files. Saved preferences, emulator saves, kept ROMs, and offline caches stay intact.

If you would rather run the tool directly on your computer without a website or browser caching involved, use the command-line tool. Installing it and checking for updates still follows the normal behavior of whichever installer or registry you use.

## Questions and changes

This page describes the ROM Weaver webapp as it is now. If how files are handled, what the browser stores, or what the app talks to ever changes in a way that matters, this page should change in the same release.

Questions and corrections go to the [public issue tracker](https://github.com/rom-weaver/rom-weaver/issues).

Back to the [guide index](../README.md).
