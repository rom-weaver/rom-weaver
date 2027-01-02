# ROM Weaver documentation

Patch, convert, identify, cheat, edit saves for, and play the games you already have, in your browser or a terminal. Your files stay on your device.

**First time?** [Make your first patch](tutorials/first-patch.md) with supplied practice files. There is nothing to install.

**Prefer a terminal?** [Install the CLI](how-to/install-cli.md), then [run your first apply](tutorials/cli-first-weave.md).

<!-- START doctoc -->
## Table of contents

- [What do you want to do?](#what-do-you-want-to-do)
  - [Patch a game](#patch-a-game)
  - [Share your own changes](#share-your-own-changes)
  - [Check a file](#check-a-file)
  - [Convert or shrink a file](#convert-or-shrink-a-file)
  - [Play, cheat, and save](#play-cheat-and-save)
  - [Set up the app](#set-up-the-app)
- [Look something up](#look-something-up)
- [Every other page](#every-other-page)
  - [Practice runs](#practice-runs)
  - [Terminal guides](#terminal-guides)
  - [Background reading](#background-reading)
  - [Hosting, development, and the project](#hosting-development-and-the-project)
  - [Guides in other languages](#guides-in-other-languages)

<!-- END doctoc -->

<a id="new-here"></a>

<a id="choose-a-task"></a>

## What do you want to do?

<a id="how-to-guides"></a>

<a id="in-the-browser"></a>

### Patch a game

- [Apply a patch](how-to/apply-rom-patches.md): [BPS](how-to/apply-bps-patch-browser.md), [IPS](how-to/apply-ips-patch-browser.md), [UPS](how-to/apply-ups-patch-browser.md), [xdelta](how-to/apply-xdelta-patch-browser.md), [PPF](how-to/apply-ppf-patch-browser.md), and more
- By console: [GBA](how-to/patch-gba-roms-browser.md), [SNES](how-to/patch-snes-roms-browser.md), [DS](how-to/patch-ds-roms-browser.md), [PS1](how-to/patch-ps1-games-browser.md), [PS2](how-to/patch-ps2-games-browser.md), [3DS](how-to/patch-3ds-roms-browser.md), [GameCube and Wii](how-to/patch-gamecube-wii-games-browser.md)
- [Fix a checksum mismatch or "needs a different ROM" error](how-to/fix-checksum-errors.md)
- [Undo a PPF patch](how-to/undo-ppf-browser.md)

<a id="create-and-share-patches"></a>

### Share your own changes

- [Create a patch](how-to/create-rom-patches.md), or [convert one to another format](how-to/convert-patch-format-browser.md)
- [Bundle several patches as a weave](how-to/create-bundles.md)
- [Put an Apply button on your release page](hosting/webapp-integration.md#add-an-apply-button)

<a id="identify-and-check-files"></a>

### Check a file

- [Find out which game and revision it is](how-to/identify-roms-browser.md)
- [Search by checksum or name](how-to/search-rom-checksums-browser.md) without a file
- [Compare a checksum](how-to/checksum-roms-browser.md), or [get a RetroAchievements hash](how-to/retroachievements-hash-browser.md)
- [Add, remove, or fix a ROM header](how-to/edit-rom-headers-browser.md)

<a id="convert-compress-and-extract"></a>

### Convert or shrink a file

| You have | You want |
| --- | --- |
| ISO or BIN/CUE | [CHD](how-to/convert-to-chd-browser.md) |
| CHD | [ISO, BIN/CUE, or GDI](how-to/extract-chd-browser.md) |
| GameCube or Wii ISO | [RVZ](how-to/convert-to-rvz-browser.md) |
| RVZ | [ISO](how-to/convert-rvz-to-iso-browser.md) |
| WBFS, GCZ, WIA, or CISO | [ISO](how-to/convert-wbfs-to-iso-browser.md) |
| CSO or ZSO | [ISO](how-to/convert-cso-to-iso-browser.md) |
| ECM | [BIN](how-to/convert-ecm-to-bin-browser.md) |
| PS1 EBOOT.PBP | [BIN and CUE](how-to/extract-pbp-browser.md) |
| 3DS ROM | [Z3DS or ZCCI](how-to/convert-to-z3ds-browser.md) |
| Z3DS or ZCCI | [CCI](how-to/extract-z3ds-browser.md) |
| 3DS CIA | [CCI](how-to/convert-cia-to-cci-browser.md) |

- [Extract an archive or disc image](how-to/extract-files-browser.md), [compress files](how-to/convert-roms-browser.md), or [convert in one step](how-to/convert-files-browser.md)
- [Trim a ROM's padding](how-to/trim-roms-browser.md), or [merge or split BIN/CUE](how-to/merge-bin-cue-browser.md)
- Make a playlist: [M3U for a multi-disc game](how-to/make-playlist-browser.md), or [a RetroArch list by game name](how-to/identify-roms-browser.md#make-a-retroarch-playlist)

<a id="play-cheats-and-saves"></a>

### Play, cheat, and save

- [Play a game](how-to/test-roms-in-browser.md), or [use cheats](how-to/use-browser-cheats.md)
- Play by console: [PS2](how-to/play-ps2-games-browser.md), [GameCube and Wii](how-to/play-gamecube-wii-games-browser.md), [3DS](how-to/play-3ds-roms-browser.md)
- [Play from a folder or your own server](how-to/play-roms-from-folder-or-server.md), or [with a friend online](how-to/test-roms-in-browser.md#play-with-a-friend)
- [Save, load, and back up your progress](how-to/emulator-saves-browser.md)
- [Test a patched game](how-to/test-patched-roms-browser.md)
- [Edit a save](how-to/edit-game-saves.md), [start a fresh one](how-to/create-game-saves-browser.md), or [convert one for another emulator](how-to/convert-game-saves-browser.md)
- Save guides by console: [GBA](how-to/edit-gba-saves-browser.md), [DS](how-to/edit-ds-saves-browser.md), [SNES](how-to/edit-snes-saves-browser.md), [N64](how-to/edit-n64-saves-browser.md), [GameCube](how-to/edit-gamecube-saves-browser.md), [PS1](how-to/edit-ps1-saves-browser.md), [PS2](how-to/edit-ps2-saves-browser.md)
- Save guides by series: [Pokémon](how-to/edit-pokemon-saves-browser.md), [Zelda](how-to/edit-zelda-saves-browser.md), [Mario](how-to/edit-mario-saves-browser.md)

<a id="deploying-and-integrating"></a>

### Set up the app

- [Change settings](how-to/browser-settings.md), or [use it offline](how-to/browser-settings.md#prepare-for-offline-use)
- [Connect an AI agent](how-to/use-mcp.md)
- [Host your own copy](hosting/self-hosting.md)

<a id="reference"></a>

<a id="quick-answers"></a>

## Look something up

- [Every feature](reference/features.md), with its browser and CLI guide
- [Supported formats](reference/formats.md)
- [Emulator support](reference/emulator-support.md)
- [CLI reference](reference/cli.md)
- [Games the Save Editor supports](reference/save-editor.md)
- [Cheat systems](reference/cheat-database.md)
- [FAQ](faq.md)

If ROM Weaver helps you, [a GitHub star or a coffee](legal/support.md) keeps it going.

## Every other page

<a id="tutorials"></a>

### Practice runs

- [Guided practice runs](reference/guided-runs.md): every guided run in the app, its steps, and its files.
- [Patch a compressed CHD disc](tutorials/patch-compressed-disc.md): apply two supplied patches and check the result.
- Guided runs in the app: [Apply](https://rom-weaver.com/apply-rom-patches?guide=apply), [Create](https://rom-weaver.com/create-rom-patch?guide=create), [Weave](https://rom-weaver.com/weave-rom-patches?guide=weave), [ROM Emulator](https://rom-weaver.com/rom-emulator?guide=play), and cheats in [Apply](https://rom-weaver.com/apply-rom-patches?guide=apply-cheats) or [Create](https://rom-weaver.com/create-rom-patch?guide=create-cheats)

<a id="from-the-terminal"></a>

### Terminal guides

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

<a id="explanation"></a>

### Background reading

- [How ROM patching works](explanation/how-patching-works.md): why the exact starting file matters, what a checksum proves, why order matters, and what every term means.
- [ROM cheats](explanation/rom-cheats.md): why ROM Weaver bakes cheats into the ROM instead of running them at emulation time.
- [Why your files stay on your device](explanation/local-first.md): the benefits and limits of local processing.
- [BPS vs IPS, UPS, xdelta and PPF](explanation/patch-formats.md): checksum protection, size limits, and suitable uses for BPS, IPS, UPS, xdelta, and PPF.
- [Choosing a compression format](explanation/compression-formats.md): which format each emulator or console reads, and when trimming beats compressing.
- [What a weave is](explanation/bundles.md): the portable patch recipe.
- [Browser and CLI](explanation/browser-and-cli.md): one engine, two front ends, and how to pick.
- [Where identify data comes from](explanation/identify-sources.md): Libretro metadata, OpenGood fallback records, and local lookup.
- [Release provenance](explanation/release-provenance.md): what download verification proves and why the checks are shaped the way they are.
- [Comparison with RomPatcher.js and similar tools](explanation/comparisons.md): where ROM Weaver overlaps with RomPatcher.js, Flips, MultiPatch, xdelta3, chdman, and Dolphin tool. It also covers which one fits your job.

<a id="develop-and-contribute"></a>

### Hosting, development, and the project

- [Self-hosting](hosting/self-hosting.md): Docker, static deployment, reverse proxies, subpaths, HTTPS, and COOP/COEP.
- [Webapp integration](hosting/webapp-integration.md): preload `?weave=...` and `?rom=...&patch=...` URLs, or feed same-origin OPFS files into the pipeline.
- [Hosted deployment channels](development/ci.md#deploy-channels): production, beta, nightly, and pull-request previews.
- [Man pages](reference/cli.md#man-pages): generate `rom-weaver(1)` and one page per visible command from Clap.
- [`rom-weaver-weave.json` schema](rom-weaver-weave-v2.schema.json): the machine-readable weave format.
- [Runtime configuration](hosting/env-vars.md): environment variables and browser diagnostic handles.
- [Webapp masthead metadata](hosting/webapp-runtime-status.md): build version tag, offline status indicator, workflow thread count, and build details.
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
- [About](legal/about.md): who makes ROM Weaver, its licence, and what it is built on.
- [Support the project](legal/support.md): a GitHub star, a one-time tip, or a monthly sponsorship.
- [Privacy](legal/privacy.md): browser storage, logs, analytics, and network requests.
- [Notices](https://rom-weaver.com/docs/notices): licensing and third-party components.

### Guides in other languages

**Português do Brasil:**

- [Converter CHD em ISO, BIN/CUE ou GDI](pt-br/how-to/extract-chd-browser.md)
- [Converter ISO ou BIN/CUE em CHD](pt-br/how-to/convert-to-chd-browser.md)
- [Converter RVZ em ISO](pt-br/how-to/convert-rvz-to-iso-browser.md)
- [Aplicar um patch em uma ROM](pt-br/how-to/apply-rom-patches.md)
- [Converter Z3DS ou ZCCI em CCI](pt-br/how-to/extract-z3ds-browser.md)
- [Converter ISO em RVZ](pt-br/how-to/convert-to-rvz-browser.md)
- [Converter 3DS em Z3DS e ZCCI](pt-br/how-to/convert-to-z3ds-browser.md)
- [Converter CIA em CCI](pt-br/how-to/convert-cia-to-cci-browser.md)
- [Aplicar um patch BPS em uma ROM](pt-br/how-to/apply-bps-patch-browser.md)
- [Aplicar um patch IPS em uma ROM](pt-br/how-to/apply-ips-patch-browser.md)
- [Aplicar patch xdelta em ROM ou disco](pt-br/how-to/apply-xdelta-patch-browser.md)
- [Corrigir erros de checksum de uma ROM](pt-br/how-to/fix-checksum-errors.md)
- [Editar saves de Pokémon](pt-br/how-to/edit-pokemon-saves-browser.md)
- [Jogar e testar ROMs no navegador](pt-br/how-to/test-roms-in-browser.md)

**Español:**

- [Convertir CHD a ISO, BIN/CUE o GDI](es/how-to/extract-chd-browser.md)
- [Convertir ISO o BIN/CUE a CHD](es/how-to/convert-to-chd-browser.md)
- [Convertir RVZ a ISO](es/how-to/convert-rvz-to-iso-browser.md)
- [Parchear una ROM](es/how-to/apply-rom-patches.md)
- [Convertir Z3DS o ZCCI a CCI](es/how-to/extract-z3ds-browser.md)
- [Convertir ISO a RVZ](es/how-to/convert-to-rvz-browser.md)
- [Convertir 3DS a Z3DS y ZCCI](es/how-to/convert-to-z3ds-browser.md)
- [Convertir CIA a CCI](es/how-to/convert-cia-to-cci-browser.md)
- [Aplicar un parche BPS a una ROM](es/how-to/apply-bps-patch-browser.md)
- [Aplicar un parche IPS a una ROM](es/how-to/apply-ips-patch-browser.md)
- [Aplicar un parche xdelta a ROM o disco](es/how-to/apply-xdelta-patch-browser.md)
- [Corregir errores de suma de verificación](es/how-to/fix-checksum-errors.md)
- [Editar partidas de Pokémon](es/how-to/edit-pokemon-saves-browser.md)
- [Jugar y probar ROMs en el navegador](es/how-to/test-roms-in-browser.md)

**Bahasa Indonesia:**

- [Ubah CHD ke ISO, BIN/CUE, atau GDI](id/how-to/extract-chd-browser.md)
- [Ubah ISO atau BIN/CUE ke CHD](id/how-to/convert-to-chd-browser.md)
- [Ubah RVZ ke ISO](id/how-to/convert-rvz-to-iso-browser.md)
- [Menerapkan patch ROM](id/how-to/apply-rom-patches.md)
- [Ubah Z3DS atau ZCCI ke CCI](id/how-to/extract-z3ds-browser.md)
- [Ubah ISO ke RVZ](id/how-to/convert-to-rvz-browser.md)
- [Mengompres 3DS ke Z3DS dan ZCCI](id/how-to/convert-to-z3ds-browser.md)
- [Mengubah CIA ke CCI](id/how-to/convert-cia-to-cci-browser.md)
- [Menerapkan patch BPS ke ROM](id/how-to/apply-bps-patch-browser.md)
- [Menerapkan patch IPS ke ROM](id/how-to/apply-ips-patch-browser.md)
- [Menerapkan patch xdelta ke ROM atau cakram](id/how-to/apply-xdelta-patch-browser.md)
- [Memperbaiki galat checksum ROM](id/how-to/fix-checksum-errors.md)
- [Mengedit save Pokémon](id/how-to/edit-pokemon-saves-browser.md)
- [Bermain dan menguji ROM di browser](id/how-to/test-roms-in-browser.md)

**Deutsch:**

- [CHD in ISO, BIN/CUE oder GDI umwandeln](de/how-to/extract-chd-browser.md)
- [ISO oder BIN/CUE in CHD umwandeln](de/how-to/convert-to-chd-browser.md)
- [RVZ in ISO umwandeln](de/how-to/convert-rvz-to-iso-browser.md)
- [ROMs patchen: BPS, IPS, UPS und xdelta](de/how-to/apply-rom-patches.md)
- [Z3DS oder ZCCI in CCI umwandeln](de/how-to/extract-z3ds-browser.md)
- [ISO in RVZ umwandeln](de/how-to/convert-to-rvz-browser.md)
- [3DS zu Z3DS und ZCCI komprimieren](de/how-to/convert-to-z3ds-browser.md)
- [CIA in CCI umwandeln](de/how-to/convert-cia-to-cci-browser.md)
- [BPS-Patch auf eine ROM anwenden](de/how-to/apply-bps-patch-browser.md)
- [IPS-Patch auf eine ROM anwenden](de/how-to/apply-ips-patch-browser.md)
- [xdelta-Patch auf ROM oder Disc anwenden](de/how-to/apply-xdelta-patch-browser.md)
- [Prüfsummenfehler einer ROM beheben](de/how-to/fix-checksum-errors.md)
- [Pokémon-Spielstände online bearbeiten](de/how-to/edit-pokemon-saves-browser.md)
- [ROMs im Browser spielen und testen](de/how-to/test-roms-in-browser.md)

**Français:**

- [Convertir CHD en ISO, BIN/CUE ou GDI](fr/how-to/extract-chd-browser.md)
- [Convertir ISO ou BIN/CUE en CHD](fr/how-to/convert-to-chd-browser.md)
- [Convertir RVZ en ISO](fr/how-to/convert-rvz-to-iso-browser.md)
- [Comment patcher une ROM](fr/how-to/apply-rom-patches.md)
- [Décompresser Z3DS ou ZCCI en CCI](fr/how-to/extract-z3ds-browser.md)
- [Convertir ISO en RVZ](fr/how-to/convert-to-rvz-browser.md)
- [Compresser 3DS en Z3DS et ZCCI](fr/how-to/convert-to-z3ds-browser.md)
- [Convertir CIA en CCI](fr/how-to/convert-cia-to-cci-browser.md)
- [Appliquer un patch BPS à une ROM](fr/how-to/apply-bps-patch-browser.md)
- [Appliquer un patch IPS à une ROM](fr/how-to/apply-ips-patch-browser.md)
- [Appliquer un patch xdelta](fr/how-to/apply-xdelta-patch-browser.md)
- [Corriger une erreur de somme de contrôle](fr/how-to/fix-checksum-errors.md)
- [Modifier des sauvegardes Pokémon](fr/how-to/edit-pokemon-saves-browser.md)
- [Jouer et tester des ROM dans le navigateur](fr/how-to/test-roms-in-browser.md)
