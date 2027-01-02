# Frequently asked questions

Find ROM Weaver guides for ROM patching, checksum errors, supported files, privacy, and offline use.

<!-- START doctoc -->
## Table of contents

- [Getting started](#getting-started)
  - [What can ROM Weaver do?](#what-can-rom-weaver-do)
  - [Can I try it without a game file?](#can-i-try-it-without-a-game-file)
  - [Where is the Save Editor?](#where-is-the-save-editor)
- [Files and privacy](#files-and-privacy)
  - [Are my ROMs or patches uploaded?](#are-my-roms-or-patches-uploaded)
  - [Does ROM Weaver include games?](#does-rom-weaver-include-games)
  - [Will it overwrite my original?](#will-it-overwrite-my-original)
  - [Can I share the result?](#can-i-share-the-result)
- [Applying a patch](#applying-a-patch)
  - [Which page should I use?](#which-page-should-i-use)
  - [Can I patch a Game Boy Advance, Super Nintendo, NES, Nintendo DS, or PlayStation 1 game?](#can-i-patch-a-game-boy-advance-super-nintendo-nes-nintendo-ds-or-playstation-1-game)
  - [How do I apply a BPS, IPS, UPS, or xdelta patch?](#how-do-i-apply-a-bps-ips-ups-or-xdelta-patch)
  - [How do I apply a PPF patch?](#how-do-i-apply-a-ppf-patch)
  - [Which patch format should I choose?](#which-patch-format-should-i-choose)
  - [Can I drop a ZIP or 7z without extracting it?](#can-i-drop-a-zip-or-7z-without-extracting-it)
  - [Why does the expected filename not match?](#why-does-the-expected-filename-not-match)
  - [What does a source ROM checksum mismatch mean?](#what-does-a-source-rom-checksum-mismatch-mean)
  - [Does patch order matter?](#does-patch-order-matter)
  - [Why is Apply and Download disabled?](#why-is-apply-and-download-disabled)
- [Creating a patch](#creating-a-patch)
  - [What are Original and Modified?](#what-are-original-and-modified)
  - [How do I know the patch really works?](#how-do-i-know-the-patch-really-works)
  - [What belongs in release notes?](#what-belongs-in-release-notes)
  - [Can I convert a BPS patch to IPS?](#can-i-convert-a-bps-patch-to-ips)
- [Weaves](#weaves)
  - [What is a weave?](#what-is-a-weave)
  - [Does a weave contain the ROM?](#does-a-weave-contain-the-rom)
  - [How do I make one?](#how-do-i-make-one)
  - [Can a link open my hosted weave?](#can-a-link-open-my-hosted-weave)
- [Identify, prepare, and save](#identify-prepare-and-save)
  - [Why is my ROM unknown?](#why-is-my-rom-unknown)
  - [Can I find a ROM from its checksum without a file?](#can-i-find-a-rom-from-its-checksum-without-a-file)
  - [How do I calculate a RetroAchievements hash?](#how-do-i-calculate-a-retroachievements-hash)
  - [Can I compress or extract without a patch?](#can-i-compress-or-extract-without-a-patch)
  - [How do I merge or split BIN/CUE files?](#how-do-i-merge-or-split-bincue-files)
  - [Can I decompress CHD to ISO?](#can-i-decompress-chd-to-iso)
  - [Can I make a trimmed ROM larger again?](#can-i-make-a-trimmed-rom-larger-again)
  - [Can I undo a patch?](#can-i-undo-a-patch)
  - [Can I edit a save state?](#can-i-edit-a-save-state)
  - [Where are the console save editor guides?](#where-are-the-console-save-editor-guides)
  - [Which consoles can I play in the browser?](#which-consoles-can-i-play-in-the-browser)
  - [How do I back up my progress?](#how-do-i-back-up-my-progress)
- [Devices, browsers, and offline](#devices-browsers-and-offline)
  - [Does it work on a phone or tablet?](#does-it-work-on-a-phone-or-tablet)
  - [Does it work offline?](#does-it-work-offline)
  - [Which browser should I use?](#which-browser-should-i-use)
  - [Can I change the theme?](#can-i-change-the-theme)
  - [How do I fix a storage, memory, save, or archive error?](#how-do-i-fix-a-storage-memory-save-or-archive-error)
- [CLI and support](#cli-and-support)
  - [Should I use the browser or the CLI?](#should-i-use-the-browser-or-the-cli)
  - [How does ROM Weaver compare with the patcher I already use?](#how-does-rom-weaver-compare-with-the-patcher-i-already-use)
  - [How do I install the CLI?](#how-do-i-install-the-cli)
  - [Where can I report a bug?](#where-can-i-report-a-bug)

<!-- END doctoc -->

## Getting started

### What can ROM Weaver do?

[Every feature in plain words](reference/features.md), or [choose a task](README.md#choose-a-task).

### Can I try it without a game file?

Yes. [Your first patch](tutorials/first-patch.md) uses supplied homebrew (free, community-made) test files, and so does every [guided practice run](reference/guided-runs.md).

<a id="where-are-save-editor-and-make-playlist"></a>

### Where is the Save Editor?

Open [Save Editor](https://rom-weaver.com/rom-save-editor) from the app navigation. [Edit a game save](how-to/edit-game-saves.md) walks through it.

## Files and privacy

### Are my ROMs or patches uploaded?

No. Your browser does the work, and your files are not sent to a ROM Weaver server. [What happens to your files](legal/privacy.md#what-happens-to-your-files) covers storage and downloads.

### Does ROM Weaver include games?

No. You supply your own games. It includes only small homebrew (free, community-made) practice files. See [a patch is not a game](explanation/how-patching-works.md#a-patch-is-not-a-game).

### Will it overwrite my original?

No, with one exception: Playlist can rename discs in a folder you let it change. The CLI changes originals only when you rename them in place with `rename` or `playlist --rename`. It also changes them with `--mode move`, `--in-place`, or `--force`. [When your original files change](explanation/local-first.md#when-your-original-files-change) has the details.

### Can I share the result?

[Weaves and redistribution](explanation/bundles.md#what-it-is-not).

## Applying a patch

### Which page should I use?

[How to patch a ROM](how-to/apply-rom-patches.md), or [practise with supplied files](tutorials/first-patch.md).

### Can I patch a Game Boy Advance, Super Nintendo, NES, Nintendo DS, or PlayStation 1 game?

Patch a [Game Boy Advance](how-to/patch-gba-roms-browser.md), [Super Nintendo](how-to/patch-snes-roms-browser.md), [NES](how-to/patch-nes-roms-browser.md), [Nintendo DS](how-to/patch-ds-roms-browser.md), or [PlayStation 1](how-to/patch-ps1-games-browser.md) game.

### How do I apply a BPS, IPS, UPS, or xdelta patch?

[Apply a BPS patch](how-to/apply-bps-patch-browser.md), [an IPS patch](how-to/apply-ips-patch-browser.md), [a UPS patch](how-to/apply-ups-patch-browser.md), or [an xdelta patch](how-to/apply-xdelta-patch-browser.md).

### How do I apply a PPF patch?

[Apply a PPF patch](how-to/apply-ppf-patch-browser.md) to a PS1 or PS2 ISO or BIN/CUE disc.

### Which patch format should I choose?

[Choosing a patch format](explanation/patch-formats.md).

### Can I drop a ZIP or 7z without extracting it?

Yes, and RAR too. [Add the archive in the browser](how-to/apply-rom-patches.md#add-the-files), or [work with archives from the CLI](how-to/work-with-archives.md).

### Why does the expected filename not match?

[Checksums and filenames](explanation/how-patching-works.md#what-a-checksum-proves-and-what-a-filename-does-not).

<a id="why-does-the-checksum-not-match"></a>

### What does a source ROM checksum mismatch mean?

<!-- Not a yes-or-no question, but search results show this entry for the
     error text, so it answers before it links. -->

Your ROM is not the exact file the patch was made for (its digital fingerprint, or checksum, does not match). The usual causes are the wrong region or revision, extra header bytes, or a copy that is already patched. Work through [Fix a source ROM checksum mismatch](how-to/fix-checksum-errors.md).

### Does patch order matter?

Yes. A later patch can overwrite an earlier one, and some patches need another one's result. Follow the author's order, or use a weave that records it. See [why patch order matters](explanation/how-patching-works.md#why-patch-order-matters).

### Why is Apply and Download disabled?

[Check why Apply & download is disabled](how-to/apply-rom-patches.md#choose-the-output-and-apply).

## Creating a patch

### What are Original and Modified?

[Original and Modified](how-to/create-rom-patches.md#add-original-and-modified).

### How do I know the patch really works?

[Test the downloaded patch](how-to/create-rom-patches.md#test-the-downloaded-patch).

### What belongs in release notes?

[Write useful release notes](how-to/create-rom-patches.md#write-useful-release-notes).

### Can I convert a BPS patch to IPS?

Yes, with the original ROM it was made for. [Convert a patch format](how-to/convert-patch-format-browser.md).

<a id="bundles"></a>

## Weaves

<a id="what-is-a-bundle"></a>

### What is a weave?

[What a weave is](explanation/bundles.md).

<a id="does-a-bundle-contain-the-rom"></a>

### Does a weave contain the ROM?

A patch-only weave does not. It records checksums, and each person adds their own matching ROM. A weave can include the ROM, but that does not give anyone the right to share it. See [what a weave is not](explanation/bundles.md#what-it-is-not).

### How do I make one?

[Share multiple ROM patches as one weave](how-to/create-bundles.md), or [from the CLI](how-to/cli-bundles.md).

<a id="can-a-link-open-my-hosted-bundle"></a>

### Can a link open my hosted weave?

Yes. See how to [open a hosted weave](how-to/create-bundles.md#open-a-hosted-bundle-in-apply).

## Identify, prepare, and save

### Why is my ROM unknown?

[Read an identification result](how-to/identify-roms-browser.md#identify-a-file).

### Can I find a ROM from its checksum without a file?

Yes, with a CRC32, MD5, or SHA-1. [Search ROM checksums](how-to/search-rom-checksums-browser.md).

### How do I calculate a RetroAchievements hash?

[Calculate and compare a RetroAchievements hash](how-to/retroachievements-hash-browser.md) (the game fingerprint RetroAchievements checks).

### Can I compress or extract without a patch?

[Extract files in the browser](how-to/extract-files-browser.md) or [compress a ROM in the browser](how-to/convert-roms-browser.md). For disc formats, see [RVZ to ISO](how-to/convert-rvz-to-iso-browser.md) and [CHD to ISO, BIN/CUE, or GDI](how-to/extract-chd-browser.md). See [WBFS, GCZ, WIA, or CISO to ISO](how-to/convert-wbfs-to-iso-browser.md) and [CSO or ZSO to ISO](how-to/convert-cso-to-iso-browser.md). See [ECM to BIN](how-to/convert-ecm-to-bin-browser.md) and [extract a PS1 PBP](how-to/extract-pbp-browser.md).

For terminal workflows, use [CLI archive commands](how-to/work-with-archives.md).

### How do I merge or split BIN/CUE files?

[Merge or split BIN/CUE disc images](how-to/merge-bin-cue-browser.md).

### Can I decompress CHD to ISO?

Yes, if it holds a DVD. A CD comes out as BIN/CUE, and a Dreamcast disc as BIN/CUE or GDI. [Extract the CHD](how-to/extract-chd-browser.md).

### Can I make a trimmed ROM larger again?

Only for supported formats where unused filler bytes (padding) were removed from the end. See [restoration limits](reference/formats.md#trim-support) and [the CLI procedure](how-to/cli-trim.md#put-the-padding-back).

### Can I undo a patch?

Only a PPF3 patch that includes undo data. [Undo it](how-to/undo-ppf-browser.md). For any other patch, go back to your original ROM.

### Can I edit a save state?

No. Save inside the game and edit that save instead. See [unsupported data](reference/save-editor.md#unsupported-data).

### Where are the console save editor guides?

[Game Boy Advance](how-to/edit-gba-saves-browser.md), [GameCube](how-to/edit-gamecube-saves-browser.md), [Nintendo DS](how-to/edit-ds-saves-browser.md), [Nintendo 64](how-to/edit-n64-saves-browser.md), [PlayStation 1](how-to/edit-ps1-saves-browser.md), [PlayStation 2](how-to/edit-ps2-saves-browser.md), and [Super Nintendo](how-to/edit-snes-saves-browser.md) saves each have a step-by-step guide.

### Which consoles can I play in the browser?

[Emulator support](reference/emulator-support.md) lists all 26 supported browser systems, file formats, and limits. For step-by-step guides, see [Play and test ROMs](how-to/test-roms-in-browser.md) or the console guides for [PlayStation 2](how-to/play-ps2-games-browser.md), [GameCube and Wii](how-to/play-gamecube-wii-games-browser.md), and [Nintendo 3DS](how-to/play-3ds-roms-browser.md).

### How do I back up my progress?

[Export and restore emulator saves](how-to/emulator-saves-browser.md#export-and-restore-a-save).

## Devices, browsers, and offline

### Does it work on a phone or tablet?

Yes, in current mobile browsers. A large disc image can run out of memory or storage, so use a computer or the CLI for those. See the [browser limits](explanation/local-first.md#what-this-costs-you).

### Does it work offline?

Yes, once the offline copy has finished downloading. That is on by default. See how to [prepare for offline use](how-to/browser-settings.md#prepare-for-offline-use) and the [offline limits](explanation/local-first.md#offline).

### Which browser should I use?

Any of the last two major versions of Chrome, Edge, Firefox, or Safari. See the [browser limits](explanation/local-first.md#what-this-costs-you).

### Can I change the theme?

[Change browser preferences](how-to/browser-settings.md#change-preferences).

### How do I fix a storage, memory, save, or archive error?

Each error has its own steps:

- [browser storage is full](how-to/browser-settings.md#browser-storage-is-full)
- [there wasn't enough memory](how-to/browser-settings.md#there-wasnt-enough-memory-to-finish-this)
- [a save won't load](how-to/browser-settings.md#a-save-wont-load-or-doesnt-appear)
- [an archive is damaged or unsupported](how-to/browser-settings.md#this-archive-is-damaged-or-unsupported)

## CLI and support

### Should I use the browser or the CLI?

[Browser and CLI](explanation/browser-and-cli.md) compares them.

### How does ROM Weaver compare with the patcher I already use?

[Comparison with similar tools](explanation/comparisons.md).

### How do I install the CLI?

[Install the CLI](how-to/install-cli.md).

### Where can I report a bug?

[Report a problem](../CONTRIBUTING.md#report-a-problem). For vulnerabilities, use the [security policy](../.github/SECURITY.md).

Still looking? The [documentation index](README.md) lists every page.
