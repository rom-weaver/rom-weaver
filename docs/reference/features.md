# What ROM Weaver supports

ROM Weaver works with game files you already have. It can change them, make them smaller, identify them, and test supported games.

The browser needs no account or installation. The CLI is the terminal version, useful for scripts and large jobs. Both process files on your device.

<!-- START doctoc -->
## Table of contents

- [Change a game](#change-a-game)
- [Check and prepare files](#check-and-prepare-files)
- [Play and manage saves](#play-and-manage-saves)
- [App and automation](#app-and-automation)

<!-- END doctoc -->

## Change a game

| Feature | In plain words | Browser guide | CLI guide |
| --- | --- | --- | --- |
| Apply patches | Combine your game with someone else's changes, such as a translation. | [Apply](../how-to/apply-rom-patches.md) | [Apply](../how-to/cli-apply.md) |
| Create patches | Compare an original file with your edited file to make a patch. | [Create](../how-to/create-rom-patches.md) | [Create](../how-to/cli-create.md) |
| Ordered patches | Run several changes in order, with input and output checks when available. | [Patch order](../how-to/apply-rom-patches.md#apply-multiple-patches-in-order) | [Patch chains](../how-to/cli-apply.md) |
| Cheat codes | Bake supported codes into a ROM, or turn them into a patch. | [Cheats](../how-to/use-browser-cheats.md) | [Cheats](../how-to/bake-cheat-codes.md) |
| Patch weaves | Package patches with their order, names, choices, and expected ROM checks. | [Weaves](../how-to/create-bundles.md) | [Weaves](../how-to/cli-bundles.md) |
| Convert a patch format | Turn a patch into another format, using the original ROM it was made for. | [Convert a patch](../how-to/convert-patch-format-browser.md) | [Convert a patch](../how-to/cli-create.md#convert-a-patch-to-another-format) |
| MSU-1 audio packs | Rename a Super Nintendo audio pack to match its ROM. | [Rename a pack](../how-to/apply-rom-patches.md#rename-an-msu-1-audio-pack) | [`rename`](cli.md#rename) |

Applying and creating have different format limits. The [patch format table](formats.md#patch-formats) lists both, including Dreamcast DCP, which rebuilds a whole GD-ROM disc in the browser or the CLI.

Cheat support covers writes to the ROM. Codes that need live game memory cannot be baked. The [cheat reference](cheat-database.md) lists supported systems and matching limits.

## Check and prepare files

| Feature | In plain words | Browser guide | CLI guide |
| --- | --- | --- | --- |
| Identify | Match a file's fingerprint to a known game, region, and revision. Search by name or checksum without a file, too. | [Identify](../how-to/identify-roms-browser.md) | [Identify](../how-to/identify-and-hash-files.md) |
| Checksums | Calculate a fingerprint to compare two files, even if their names differ. | [Checksum a file](../how-to/checksum-roms-browser.md) | [Hash files](../how-to/identify-and-hash-files.md#hash-a-file) |
| Extract | Take files out of an archive or disc image. Nested archives are supported. | [Extract files](../how-to/extract-files-browser.md) | [Extract files](../how-to/work-with-archives.md#extract-an-archive) |
| Compress and convert | Put a ROM into a smaller container, or change its container. This does not port a game to another console. | [How to compress ROMs to CHD, RVZ or Z3DS](../how-to/convert-roms-browser.md); one-step [Convert](../how-to/convert-files-browser.md) | [Archives and disc images](../how-to/work-with-archives.md); one-step [`convert`](../how-to/work-with-archives.md#convert-a-rom-or-disc-image) |
| Trim | Remove padding from supported files, or restore it. Padding is space around the useful data. | [Trim and restore padding](../how-to/trim-roms-browser.md) | [Trim and restore padding](../how-to/cli-trim.md) |
| Headers and byte order | Add or remove extra cartridge backup (copier) headers and swap Nintendo 64 byte order so patches expect the right bytes. | [Resolve layout differences](../how-to/fix-checksum-errors.md#cartridge-header-differences) | [Header options](cli.md#header-and-byte-order-flags) |
| CIA to CCI | Turn a decrypted Nintendo 3DS install package into a cartridge image. | [Convert CIA to CCI](../how-to/convert-cia-to-cci-browser.md) | [Convert CIA to CCI](../how-to/work-with-archives.md#convert-a-3ds-cia-to-cci) |
| Verify a CHD | Check a CHD's data against the checksums in its header, including delta (differential) CHDs that depend on a base CHD. | [Check a CHD](../how-to/checksum-roms-browser.md#check-a-chd) (no parent file) | [`verify`](cli.md#verify) |
| Rename disc sets | Give every disc of a game a matching name. | [Rename the discs](../how-to/make-playlist-browser.md#rename-the-discs) | [`rename`](cli.md#rename) |
| M3U playlist | Write an `.m3u` for a multi-disc game, ordering discs from names such as `Disc 1` and `.disc02`, alone or in a ZIP with the discs, renamed and arranged for an emulator or game launcher. | [Make a playlist](../how-to/make-playlist-browser.md); saving into a folder and renaming discs in place in Chrome and Edge only | [Playlist](../how-to/cli-playlist.md) |
| PPF undo | Undo a PPF3 patch if it includes undo data (common on older PlayStation patches) to get your original ROM back. It can unpack inputs and compress the restored output too. | [Undo PPF](../how-to/undo-ppf-browser.md) | [Undo a PPF3 patch](cli.md#undo-a-ppf3-patch) |

The browser's Extract tool downloads selected files, or several files as one ZIP. The CLI also creates archives from directories.

The [format reference](formats.md) owns the complete container, codec, checksum, trim, and header tables. Reading a format does not imply creating it.

## Play and manage saves

| Feature | In plain words | Availability |
| --- | --- | --- |
| Play and test a ROM | Play a supported game or check a patched result with the built-in emulator, with controller input and saves. | [Browser](../how-to/test-roms-in-browser.md) ([PS2](../how-to/play-ps2-games-browser.md), [GameCube and Wii](../how-to/play-gamecube-wii-games-browser.md), [3DS](../how-to/play-3ds-roms-browser.md)), from [a folder or server](../how-to/play-roms-from-folder-or-server.md), or [after patching](../how-to/test-patched-roms-browser.md); [supported systems](emulator-support.md) |
| Play with a friend (alpha) | Share a running game with one friend, who sees it as video and plays as player 2. Needs a direct connection between the two browsers. | [Browser only](../how-to/test-roms-in-browser.md#play-with-a-friend), with alpha tools on |
| Boot-check a ROM | Start a ROM without a window for a fixed number of frames and save the last frame. No controller input or gameplay. | [CLI](../how-to/test-roms-cli.md) with the optional native emulator runtime for Linux x86-64, macOS, and Windows x64; [CLI cores](emulator-support.md#native-cli-testing-cores) and flags in [Native ROM testing](cli.md#native-rom-testing) |
| Store and export emulator saves | Keep progress in this browser and download a backup for another device. | [Browser only](../how-to/emulator-saves-browser.md#export-and-restore-a-save) |
| Edit a game save | Change supported properties in the game's saved progress, then download a separate copy. | [Browser](../how-to/edit-game-saves.md) and [CLI](../how-to/cli-save.md) |
| Create a game save | Make a fresh supported save, or use an existing save as a template. | [Browser](../how-to/create-game-saves-browser.md) and [CLI](../how-to/create-game-saves-cli.md) |
| Convert a game save | Move a save between emulator, flashcart, and RetroArch layouts, split a memory card into its saves, join or split Nintendo 64 saves, and pad or trim a save. | [Browser](../how-to/convert-game-saves-browser.md) and [CLI](../how-to/convert-game-saves-cli.md) |

The [Save Editor reference](save-editor.md) lists the exact games, layouts, fields, and generation limits. A game save and an emulator save state are different files. The editor does not edit save states.

Patching support, emulator support, cheat support, and save editing support are separate. A console can have patch support without a browser emulator or save editor.

## App and automation

| Feature | Support and limits |
| --- | --- |
| Offline use | The offline copy caches the app, every emulator core, and selected databases. Remote links and unselected databases need a connection. [Offline setup](../how-to/browser-settings.md#prepare-for-offline-use). |
| Browser preferences | Theme, accent, language, byte units, guided help, output defaults, compression settings, and worker threads. [Settings](../how-to/browser-settings.md). |
| Browser agents and MCP | A browser AI assistant can set up workflows and asks you to approve each action. Its MCP endpoint lets AI tools search the docs and list formats. [Use MCP and browser agents](../how-to/use-mcp.md). |
| Guided practice runs | Step-by-step cards for Apply, Create, Weave, the Emulator, and the two cheat workflows, using homebrew practice files. Guided Apply waits for you to add files. [Guided practice runs](guided-runs.md). |
| Scripts and pipelines | The CLI has file selection, dry runs, standard input/output, JSON results, JSON event streams, shell completions, and man pages. [CLI reference](cli.md). |
| Hosting and integration | Static or Docker hosting, subpaths, URL-loaded ROMs and patches, weaves, and same-origin file integration. [Hosting](../hosting/self-hosting.md), [integration](../hosting/webapp-integration.md). |

There is no account, cloud synchronization, or ROM download library. The supplied [practice files](guided-runs.md#practice-files) are homebrew samples. [Privacy](../legal/privacy.md) lists storage and network behavior.
