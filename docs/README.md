# rom-weaver documentation

rom-weaver applies BPS, IPS, UPS, and xdelta ROM patches. It converts discs to and from CHD and RVZ, and identifies ROMs.

It also compresses 3DS ROMs to Z3DS and tests games you already have. Your files stay on your device.

[What rom-weaver supports](reference/features.md) explains every feature in plain words, with links to exact support limits.

If rom-weaver helps you, [a GitHub star or a coffee](legal/support.md) keeps it going. A star also helps other people find it.

These pages are organised by what you need right now: learning, doing, looking up, or understanding.

<!-- START doctoc -->
## Table of contents

- [New here?](#new-here)
- [Choose a task](#choose-a-task)
- [Tutorials](#tutorials)
- [How-to guides](#how-to-guides)
  - [In the browser](#in-the-browser)
    - [Patch a game](#patch-a-game)
    - [Create and share patches](#create-and-share-patches)
    - [Identify and check files](#identify-and-check-files)
    - [Convert, compress, and extract](#convert-compress-and-extract)
    - [Play, cheats, and saves](#play-cheats-and-saves)
    - [Set up the app](#set-up-the-app)
    - [Guides in other languages](#guides-in-other-languages)
  - [From the terminal](#from-the-terminal)
  - [Deploying and integrating](#deploying-and-integrating)
- [Reference](#reference)
- [Explanation](#explanation)
- [Quick answers](#quick-answers)
- [Develop and contribute](#develop-and-contribute)

<!-- END doctoc -->

## New here?

Start in the browser. No account, installation, or commercial game is needed for the practice run.

1. Follow [your first patch](tutorials/first-patch.md) with the supplied homebrew files.
2. Check the result against the tutorial's checksum.
3. Choose your own task below. Keep a clean backup of your files.

Prefer the terminal? Start with [Install the CLI](how-to/install-cli.md), then [your first CLI apply](tutorials/cli-first-weave.md).

Guided runs in the app: [Apply](https://rom-weaver.com/apply-rom-patches?guide=apply), [Create](https://rom-weaver.com/create-rom-patch?guide=create), [Weave](https://rom-weaver.com/weave-rom-patches?guide=weave), and [ROM Emulator](https://rom-weaver.com/rom-emulator?guide=play), plus cheat runs for [Apply](https://rom-weaver.com/apply-rom-patches?guide=apply-cheats) and [Create](https://rom-weaver.com/create-rom-patch?guide=create-cheats). Guided Apply waits for you to add files, and its **Continue** uses the practice files when you have none. [Guided practice runs](reference/guided-runs.md) lists what each run covers and where it starts.

## Choose a task

| I want to… | Browser guide |
| --- | --- |
| Add a translation or other game change | [Apply a patch](how-to/apply-rom-patches.md) |
| Patch a GameCube, Wii, PS2, or 3DS game | [GameCube or Wii](how-to/patch-gamecube-wii-games-browser.md), [PS2](how-to/patch-ps2-games-browser.md), or [3DS](how-to/patch-3ds-roms-browser.md) |
| Patch a GBA, SNES, DS, or PlayStation 1 game | [GBA](how-to/patch-gba-roms-browser.md), [SNES](how-to/patch-snes-roms-browser.md), [DS](how-to/patch-ds-roms-browser.md), or [PlayStation 1](how-to/patch-ps1-games-browser.md) |
| Fix a checksum mismatch or "needs a different ROM" error | [Fix a source ROM checksum mismatch](how-to/fix-checksum-errors.md) |
| Change a patch's format, such as BPS to IPS | [Convert a patch](how-to/convert-patch-format-browser.md) |
| Apply a PPF patch to a PS1 or PS2 disc | [Apply a PPF patch](how-to/apply-ppf-patch-browser.md) |
| Remove a PPF patch from a game | [Undo a PPF patch](how-to/undo-ppf-browser.md) |
| Add a patch recipe to my release page | [Add an Apply button](hosting/webapp-integration.md#add-an-apply-button) |
| Share changes I made | [Create a patch](how-to/create-rom-patches.md) or [weave a recipe](how-to/create-bundles.md) |
| Find which game or revision a file contains | [Identify a ROM by checksum](how-to/identify-roms-browser.md) |
| Remove, add, or fix a ROM header | [Add or remove a ROM header](how-to/edit-rom-headers-browser.md) |
| Find a ROM from an existing CRC32, MD5, or SHA-1 hash | [Search ROM checksums](how-to/search-rom-checksums-browser.md) |
| Check a file against an expected checksum | [Checksum a file](how-to/checksum-roms-browser.md) |
| Calculate a RetroAchievements hash | [Calculate an RA hash](how-to/retroachievements-hash-browser.md) |
| Take files out of an archive | [Extract files](how-to/extract-files-browser.md) |
| Package files or compress a disc image | [Compress files](how-to/convert-roms-browser.md) |
| Convert a ROM or disc image in one step | [Convert files](how-to/convert-files-browser.md) |
| Make a game's file smaller | [Compress files](how-to/convert-roms-browser.md), or [trim padding](how-to/trim-roms-browser.md) |
| Decompress RVZ to ISO | [Extract an ISO from RVZ](how-to/convert-rvz-to-iso-browser.md) |
| Decompress WBFS, GCZ, WIA, or CISO to ISO | [Extract a GameCube or Wii disc](how-to/convert-wbfs-to-iso-browser.md) |
| Decode an ECM CD image to BIN | [Decode ECM to BIN](how-to/convert-ecm-to-bin-browser.md) |
| Decompress CSO or ZSO to ISO | [Decompress CSO or ZSO](how-to/convert-cso-to-iso-browser.md) |
| Extract a PlayStation 1 EBOOT.PBP | [Extract a PS1 PBP](how-to/extract-pbp-browser.md) |
| Merge or split BIN/CUE disc tracks | [Merge or split BIN/CUE](how-to/merge-bin-cue-browser.md) |
| Compress ISO or BIN/CUE to CHD | [Create a CHD](how-to/convert-to-chd-browser.md) |
| Decompress CHD to ISO, BIN/CUE, or GDI | [Extract a disc from CHD](how-to/extract-chd-browser.md) |
| Let an emulator change discs of a multi-disc game | [Make an M3U playlist](how-to/make-playlist-browser.md) |
| List a system's games in RetroArch by name | [Make a RetroArch playlist](how-to/identify-roms-browser.md#make-a-retroarch-playlist) |
| Compress a GameCube or Wii ISO | [Compress ISO to RVZ](how-to/convert-to-rvz-browser.md) |
| Compress a Nintendo 3DS ROM | [Create a Z3DS file](how-to/convert-to-z3ds-browser.md) |
| Decompress Z3DS, ZCCI, ZCXI, ZCIA, or Z3DSX | [Extract a Nintendo 3DS file](how-to/extract-z3ds-browser.md) |
| Convert a Nintendo 3DS CIA to CCI | [Convert CIA to CCI](how-to/convert-cia-to-cci-browser.md) |
| Use cheat codes | [Add cheats](how-to/use-browser-cheats.md) |
| Play a game or back up progress | [Play and test a ROM](how-to/test-roms-in-browser.md) |
| Change saved progress | [Edit a save](how-to/edit-game-saves.md) or [create a fresh save](how-to/create-game-saves-browser.md) |
| Edit console saves | [GameCube](how-to/edit-gamecube-saves-browser.md), [Nintendo DS](how-to/edit-ds-saves-browser.md), [Nintendo 64](how-to/edit-n64-saves-browser.md), [PS2](how-to/edit-ps2-saves-browser.md), or [Super Nintendo](how-to/edit-snes-saves-browser.md) |
| Use a save in another emulator or flashcart | [Convert a save](how-to/convert-game-saves-browser.md) |
| Work without an internet connection | [Set up offline use](how-to/browser-settings.md#prepare-for-offline-use) |
| Connect an AI agent | [Use MCP and browser agents](how-to/use-mcp.md) |

For terminal equivalents and availability limits, use the [feature map](reference/features.md).

## Tutorials

Guided practice runs. Follow them start to finish; everything you need is supplied.

- [Your first patch in the browser](tutorials/first-patch.md): patch a homebrew ROM and verify the result byte for byte.
- [Patch a compressed CHD disc](tutorials/patch-compressed-disc.md): apply two supplied patches and verify the decompressed result.
- [Your first apply in the terminal](tutorials/cli-first-weave.md): the same job, plus creating a patch and a weave, from a command line.

## How-to guides

Procedures for specific tasks.

### In the browser

#### Patch a game

- [How to patch a ROM](how-to/apply-rom-patches.md)
- [Apply a BPS patch](how-to/apply-bps-patch-browser.md)
- [Apply an IPS patch](how-to/apply-ips-patch-browser.md)
- [Apply a UPS patch](how-to/apply-ups-patch-browser.md)
- [Apply an xdelta patch](how-to/apply-xdelta-patch-browser.md)
- [Apply a PPF patch](how-to/apply-ppf-patch-browser.md)
- [Patch a GameCube or Wii game](how-to/patch-gamecube-wii-games-browser.md)
- [Patch a PS2 game](how-to/patch-ps2-games-browser.md)
- [Patch a 3DS ROM](how-to/patch-3ds-roms-browser.md)
- [Patch a GBA ROM](how-to/patch-gba-roms-browser.md)
- [Patch a SNES ROM](how-to/patch-snes-roms-browser.md)
- [Patch a Nintendo DS ROM](how-to/patch-ds-roms-browser.md)
- [Patch a PlayStation 1 game](how-to/patch-ps1-games-browser.md)
- [Fix a source ROM checksum mismatch](how-to/fix-checksum-errors.md)
- [Undo a PPF patch](how-to/undo-ppf-browser.md)

#### Create and share patches

- [Create a ROM patch](how-to/create-rom-patches.md)
- [Convert BPS to IPS and other patch formats](how-to/convert-patch-format-browser.md)
- [Share multiple ROM patches as one weave](how-to/create-bundles.md)
- [Add an Apply button to a release](hosting/webapp-integration.md#add-an-apply-button)

#### Identify and check files

- [Identify a ROM by checksum](how-to/identify-roms-browser.md)
- [Search ROM checksums](how-to/search-rom-checksums-browser.md)
- [Checksum a file](how-to/checksum-roms-browser.md)
- [Calculate a RetroAchievements hash](how-to/retroachievements-hash-browser.md)
- [Add or remove a ROM header](how-to/edit-rom-headers-browser.md)

#### Convert, compress, and extract

- [Convert ROMs and disc images in one step](how-to/convert-files-browser.md)
- [Compress files or disc images](how-to/convert-roms-browser.md)
- [Extract files from an archive or disc image](how-to/extract-files-browser.md)
- [CHD converter: ISO or BIN/CUE to CHD](how-to/convert-to-chd-browser.md)
- [Decompress CHD to ISO, BIN/CUE, or GDI](how-to/extract-chd-browser.md)
- [Compress GameCube or Wii ISO to RVZ](how-to/convert-to-rvz-browser.md)
- [Decompress RVZ to ISO](how-to/convert-rvz-to-iso-browser.md)
- [Convert WBFS, GCZ, WIA, or CISO to ISO](how-to/convert-wbfs-to-iso-browser.md)
- [Decode ECM CD images to BIN](how-to/convert-ecm-to-bin-browser.md)
- [Decompress CSO or ZSO to ISO](how-to/convert-cso-to-iso-browser.md)
- [Extract PS1 EBOOT.PBP to BIN and CUE](how-to/extract-pbp-browser.md)
- [Merge or split BIN/CUE disc images](how-to/merge-bin-cue-browser.md)
- [Compress 3DS ROMs to Z3DS or ZCCI](how-to/convert-to-z3ds-browser.md)
- [Decompress Z3DS or ZCCI to CCI](how-to/extract-z3ds-browser.md)
- [Convert CIA to CCI](how-to/convert-cia-to-cci-browser.md)
- [Trim a ROM](how-to/trim-roms-browser.md)
- [Make an M3U playlist](how-to/make-playlist-browser.md)

#### Play, cheats, and saves

- [Play and test ROMs in the browser](how-to/test-roms-in-browser.md)
- [Use cheats in the browser](how-to/use-browser-cheats.md)
- [Edit a game save](how-to/edit-game-saves.md)
- [Edit Pokémon saves](how-to/edit-pokemon-saves-browser.md)
- [Edit Zelda saves](how-to/edit-zelda-saves-browser.md)
- [Edit GBA saves](how-to/edit-gba-saves-browser.md)
- [Edit Mario saves](how-to/edit-mario-saves-browser.md)
- [Edit PS1 memory card saves](how-to/edit-ps1-saves-browser.md)
- [Edit GameCube saves](how-to/edit-gamecube-saves-browser.md)
- [Edit Nintendo DS saves](how-to/edit-ds-saves-browser.md)
- [Edit Nintendo 64 saves](how-to/edit-n64-saves-browser.md)
- [Edit PS2 memory card saves](how-to/edit-ps2-saves-browser.md)
- [Edit Super Nintendo saves](how-to/edit-snes-saves-browser.md)
- [Create game saves in the browser](how-to/create-game-saves-browser.md)
- [Convert game saves in the browser](how-to/convert-game-saves-browser.md)

#### Set up the app

- [Settings and offline use](how-to/browser-settings.md)
- [Use MCP and browser agents](how-to/use-mcp.md)

#### Guides in other languages

- [Converter CHD em ISO, BIN/CUE ou GDI (português do Brasil)](pt-br/how-to/extract-chd-browser.md)
- [Converter ISO ou BIN/CUE em CHD (português do Brasil)](pt-br/how-to/convert-to-chd-browser.md)
- [Converter RVZ em ISO (português do Brasil)](pt-br/how-to/convert-rvz-to-iso-browser.md)
- [Aplicar um patch em uma ROM (português do Brasil)](pt-br/how-to/apply-rom-patches.md)
- [Converter Z3DS ou ZCCI em CCI (português do Brasil)](pt-br/how-to/extract-z3ds-browser.md)
- [Converter ISO em RVZ (português do Brasil)](pt-br/how-to/convert-to-rvz-browser.md)
- [Converter 3DS em Z3DS e ZCCI (português do Brasil)](pt-br/how-to/convert-to-z3ds-browser.md)
- [Converter CIA em CCI (português do Brasil)](pt-br/how-to/convert-cia-to-cci-browser.md)
- [Aplicar um patch BPS em uma ROM (português do Brasil)](pt-br/how-to/apply-bps-patch-browser.md)
- [Aplicar um patch IPS em uma ROM (português do Brasil)](pt-br/how-to/apply-ips-patch-browser.md)
- [Aplicar patch xdelta em ROM ou disco (português do Brasil)](pt-br/how-to/apply-xdelta-patch-browser.md)
- [Corrigir erros de checksum de uma ROM (português do Brasil)](pt-br/how-to/fix-checksum-errors.md)
- [Editar saves de Pokémon (português do Brasil)](pt-br/how-to/edit-pokemon-saves-browser.md)
- [Jogar e testar ROMs no navegador (português do Brasil)](pt-br/how-to/test-roms-in-browser.md)
- [Convertir CHD a ISO, BIN/CUE o GDI (español)](es/how-to/extract-chd-browser.md)
- [Convertir ISO o BIN/CUE a CHD (español)](es/how-to/convert-to-chd-browser.md)
- [Convertir RVZ a ISO (español)](es/how-to/convert-rvz-to-iso-browser.md)
- [Parchear una ROM (español)](es/how-to/apply-rom-patches.md)
- [Convertir Z3DS o ZCCI a CCI (español)](es/how-to/extract-z3ds-browser.md)
- [Convertir ISO a RVZ (español)](es/how-to/convert-to-rvz-browser.md)
- [Convertir 3DS a Z3DS y ZCCI (español)](es/how-to/convert-to-z3ds-browser.md)
- [Convertir CIA a CCI (español)](es/how-to/convert-cia-to-cci-browser.md)
- [Aplicar un parche BPS a una ROM (español)](es/how-to/apply-bps-patch-browser.md)
- [Aplicar un parche IPS a una ROM (español)](es/how-to/apply-ips-patch-browser.md)
- [Aplicar un parche xdelta a ROM o disco (español)](es/how-to/apply-xdelta-patch-browser.md)
- [Corregir errores de suma de verificación (español)](es/how-to/fix-checksum-errors.md)
- [Editar partidas de Pokémon (español)](es/how-to/edit-pokemon-saves-browser.md)
- [Jugar y probar ROMs en el navegador (español)](es/how-to/test-roms-in-browser.md)
- [Ubah CHD ke ISO, BIN/CUE, atau GDI (Bahasa Indonesia)](id/how-to/extract-chd-browser.md)
- [Ubah ISO atau BIN/CUE ke CHD (Bahasa Indonesia)](id/how-to/convert-to-chd-browser.md)
- [Ubah RVZ ke ISO (Bahasa Indonesia)](id/how-to/convert-rvz-to-iso-browser.md)
- [Menerapkan patch ROM (Bahasa Indonesia)](id/how-to/apply-rom-patches.md)
- [Ubah Z3DS atau ZCCI ke CCI (Bahasa Indonesia)](id/how-to/extract-z3ds-browser.md)
- [Ubah ISO ke RVZ (Bahasa Indonesia)](id/how-to/convert-to-rvz-browser.md)
- [Mengompres 3DS ke Z3DS dan ZCCI (Bahasa Indonesia)](id/how-to/convert-to-z3ds-browser.md)
- [Mengubah CIA ke CCI (Bahasa Indonesia)](id/how-to/convert-cia-to-cci-browser.md)
- [Menerapkan patch BPS ke ROM (Bahasa Indonesia)](id/how-to/apply-bps-patch-browser.md)
- [Menerapkan patch IPS ke ROM (Bahasa Indonesia)](id/how-to/apply-ips-patch-browser.md)
- [Menerapkan patch xdelta ke ROM atau cakram (Bahasa Indonesia)](id/how-to/apply-xdelta-patch-browser.md)
- [Memperbaiki galat checksum ROM (Bahasa Indonesia)](id/how-to/fix-checksum-errors.md)
- [Mengedit save Pokémon (Bahasa Indonesia)](id/how-to/edit-pokemon-saves-browser.md)
- [Bermain dan menguji ROM di browser (Bahasa Indonesia)](id/how-to/test-roms-in-browser.md)
- [CHD in ISO, BIN/CUE oder GDI umwandeln (Deutsch)](de/how-to/extract-chd-browser.md)
- [ISO oder BIN/CUE in CHD umwandeln (Deutsch)](de/how-to/convert-to-chd-browser.md)
- [RVZ in ISO umwandeln (Deutsch)](de/how-to/convert-rvz-to-iso-browser.md)
- [ROMs patchen: BPS, IPS, UPS und xdelta (Deutsch)](de/how-to/apply-rom-patches.md)
- [Z3DS oder ZCCI in CCI umwandeln (Deutsch)](de/how-to/extract-z3ds-browser.md)
- [ISO in RVZ umwandeln (Deutsch)](de/how-to/convert-to-rvz-browser.md)
- [3DS zu Z3DS und ZCCI komprimieren (Deutsch)](de/how-to/convert-to-z3ds-browser.md)
- [CIA in CCI umwandeln (Deutsch)](de/how-to/convert-cia-to-cci-browser.md)
- [BPS-Patch auf eine ROM anwenden (Deutsch)](de/how-to/apply-bps-patch-browser.md)
- [IPS-Patch auf eine ROM anwenden (Deutsch)](de/how-to/apply-ips-patch-browser.md)
- [xdelta-Patch auf ROM oder Disc anwenden (Deutsch)](de/how-to/apply-xdelta-patch-browser.md)
- [Prüfsummenfehler einer ROM beheben (Deutsch)](de/how-to/fix-checksum-errors.md)
- [Pokémon-Spielstände online bearbeiten (Deutsch)](de/how-to/edit-pokemon-saves-browser.md)
- [ROMs im Browser spielen und testen (Deutsch)](de/how-to/test-roms-in-browser.md)
- [Convertir CHD en ISO, BIN/CUE ou GDI (français)](fr/how-to/extract-chd-browser.md)
- [Convertir ISO ou BIN/CUE en CHD (français)](fr/how-to/convert-to-chd-browser.md)
- [Convertir RVZ en ISO (français)](fr/how-to/convert-rvz-to-iso-browser.md)
- [Comment patcher une ROM (français)](fr/how-to/apply-rom-patches.md)
- [Décompresser Z3DS ou ZCCI en CCI (français)](fr/how-to/extract-z3ds-browser.md)
- [Convertir ISO en RVZ (français)](fr/how-to/convert-to-rvz-browser.md)
- [Compresser 3DS en Z3DS et ZCCI (français)](fr/how-to/convert-to-z3ds-browser.md)
- [Convertir CIA en CCI (français)](fr/how-to/convert-cia-to-cci-browser.md)
- [Appliquer un patch BPS à une ROM (français)](fr/how-to/apply-bps-patch-browser.md)
- [Appliquer un patch IPS à une ROM (français)](fr/how-to/apply-ips-patch-browser.md)
- [Appliquer un patch xdelta (français)](fr/how-to/apply-xdelta-patch-browser.md)
- [Corriger une erreur de somme de contrôle (français)](fr/how-to/fix-checksum-errors.md)
- [Modifier des sauvegardes Pokémon (français)](fr/how-to/edit-pokemon-saves-browser.md)
- [Jouer et tester des ROM dans le navigateur (français)](fr/how-to/test-roms-in-browser.md)

### From the terminal

- [Install the CLI](how-to/install-cli.md)
- [Verify a download](how-to/verify-downloads.md)
- [Test a ROM from the CLI](how-to/test-roms-cli.md)
- [Apply patches from the CLI](how-to/cli-apply.md)
- [Create patches from the CLI](how-to/cli-create.md)
- [Weaves from the CLI](how-to/cli-bundles.md)
- [Identify and hash files](how-to/identify-and-hash-files.md)
- [Bake cheat codes into a ROM](how-to/bake-cheat-codes.md)
- [Edit a game save from the CLI](how-to/cli-save.md)
- [Create game saves with the CLI](how-to/create-game-saves-cli.md)
- [Convert game saves with the CLI](how-to/convert-game-saves-cli.md)
- [Trim a ROM from the CLI](how-to/cli-trim.md)
- [Make an M3U playlist from the CLI](how-to/cli-playlist.md)
- [Extract, convert, and compress archives](how-to/work-with-archives.md)
- [Fix a permission error](how-to/fix-permission-errors.md)

### Deploying and integrating

- [Self-hosting](hosting/self-hosting.md): Docker, static deployment, reverse proxies, subpaths, HTTPS, and COOP/COEP.
- [Webapp integration](hosting/webapp-integration.md): preload `?weave=...` and `?rom=...&patch=...` URLs, or feed same-origin OPFS files into the pipeline.
- [Hosted deployment channels](development/ci.md#deploy-channels): production, beta, nightly, and pull-request previews.

## Reference

Facts to look up. No advice, no steps.

- [Supported formats](reference/formats.md): the full patch, container, codec, checksum, trim, and header support tables.
- [What rom-weaver supports](reference/features.md): every feature in plain words, browser and CLI availability, and links to exact limits.
- [Cheat database](reference/cheat-database.md): supported systems, delivery classes, matching, storage, and licensing.
- [Guided practice runs](reference/guided-runs.md): every guided browser run, its steps and practice files, where it starts, and every way files get into Apply.
- [CLI reference](reference/cli.md): every command, global flag, patching flag, JSON output, exit code, and permission check.
- [Save Editor support](reference/save-editor.md): supported games, editable fields, recognition rules, and integrity checks.
- [Man pages](reference/cli.md#man-pages): generate `rom-weaver(1)` and one page per visible command from Clap.
- [`rom-weaver-weave.json` schema](rom-weaver-weave-v2.schema.json): the machine-readable weave format.
- [Runtime configuration](hosting/env-vars.md): environment variables and browser diagnostic handles.
- [Webapp masthead metadata](hosting/webapp-runtime-status.md): build version tag, offline status indicator, workflow thread count, and build details.

## Explanation

Background on the engine, formats, and design decisions.

- [How ROM patching works](explanation/how-patching-works.md): why the exact starting file matters, what a checksum proves, why order matters, and what every term means.
- [ROM cheats](explanation/rom-cheats.md): why rom-weaver bakes cheats into the ROM instead of running them at emulation time.
- [Why your files stay on your device](explanation/local-first.md): the benefits and limits of local processing.
- [BPS vs IPS, UPS, xdelta and PPF](explanation/patch-formats.md): checksum protection, size limits, and suitable uses for BPS, IPS, UPS, xdelta, and PPF.
- [Choosing a compression format](explanation/compression-formats.md): which format each emulator or console reads, and when trimming beats compressing.
- [What a weave is](explanation/bundles.md): the portable patch recipe.
- [Browser and CLI](explanation/browser-and-cli.md): one engine, two front ends, and how to pick.
- [Where identify data comes from](explanation/identify-sources.md): Libretro metadata, OpenGood fallback records, and local lookup.
- [Release provenance](explanation/release-provenance.md): what download verification proves and why the checks are shaped the way they are.
- [Comparison with RomPatcher.js and similar tools](explanation/comparisons.md): where rom-weaver overlaps with RomPatcher.js, Flips, MultiPatch, xdelta3, chdman, and Dolphin tool. It also covers which one fits your job.

## Quick answers

- [FAQ](faq.md): common questions, each pointing at the page that owns the answer.
- [About](legal/about.md): who makes rom-weaver, its licence, and what it is built on.
- [Support the project](legal/support.md): a GitHub star, a one-time tip, or a monthly sponsorship.
- [Privacy](legal/privacy.md): browser storage, logs, analytics, and network requests.
- [Notices](https://rom-weaver.com/docs/notices): licensing and third-party components.

## Develop and contribute

- [Contribution guide](../CONTRIBUTING.md): reporting bugs, proposing changes, validation, and contribution licensing.
- [Development guide](development/development.md): prerequisites, setup, native and WASM builds, the dev server, tests, generated files, and worktrees.
- [Architecture](development/ARCHITECTURE.md): workspace layout, crate graph, command core, browser boundary, OPFS, workers, and test organization.
- [ROM identify data](development/identify-data.md): rebuild the Libretro and OpenGood packs.
- [PBP emulator verification](development/emulator-pbp-verification.md): legal homebrew inputs and real-core boot evidence.
- [Save Editor development](development/save-editor.md): shared handler architecture, integrity boundary, and the eight-step contributor flow.
- [Native emulator runtime](development/emulator-runtime.md): build, verify, smoke-test, and release the optional native emulator runtime for Linux x86-64, macOS, and Windows x64.
- [ROM patch and disc format specifications](development/references.md): format specifications and upstream reference implementations.

- [CI workflows](development/ci.md) and [local CI checks](development/reproduce-ci-locally.md).
- [Commit conventions](development/commits.md) and the [release guide](../.github/RELEASING.md).
- [CHD, RVZ, ZIP, and 7z speed benchmarks](development/performance.md), [browser concurrency](development/browser-concurrency.md), and [Mobile Safari verification](development/mobile-safari-verification.md).
- [Vendored code](development/vendor-code.md), [trim footer format](development/trim-revert-footer.md), and [screenshots](development/screenshots.md).
- [CLA](../CLA.md), [code of conduct](../.github/CODE_OF_CONDUCT.md), [security policy](../.github/SECURITY.md), and [commercial licensing](../COMMERCIAL.md).
