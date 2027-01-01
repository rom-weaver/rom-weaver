# Share multiple ROM patches as one weave

Package multiple ROM patches, their apply order, optional cheat codes, and expected checksums into one weave download in your browser.

<a id="create-and-share-a-patch-weave-in-the-browser"></a>

<a id="create-and-share-a-patch-bundle-in-the-browser"></a>

<!-- START doctoc -->
## Table of contents

- [Choose what to include](#choose-what-to-include)
- [Build the patch recipe](#build-the-patch-recipe)
- [Turn on weave output and download it](#turn-on-weave-output-and-download-it)
  - [Add checks, dependencies, and disc tracks](#add-checks-dependencies-and-disc-tracks)
- [Include an MSU-1 audio pack](#include-an-msu-1-audio-pack)
- [Test the finished download](#test-the-finished-download)
- [Publish a useful release](#publish-a-useful-release)
- [Open a hosted weave](#open-a-hosted-weave)

<!-- END doctoc -->

A **weave** is a single file that bundles patches, their apply order, optional switches, and ROM checks so players do not have to set them up by hand. See [What a weave is](../explanation/bundles.md) for background, or try the [guided Weave Patches tour](https://rom-weaver.com/weave-rom-patches?guide=weave) with homebrew files.

## Choose what to include

Leave **Include ROM in weave** unchecked for a patch-only release (each player adds their own ROM). Check it only for a ROM you have permission to share, such as your own homebrew.

## Build the patch recipe

1. Open [Weave](https://rom-weaver.com/weave-rom-patches).
2. Add your clean ROM and every patch file. Add supported ROM cheats with **Add cheats to the patch order** if needed.
3. Put the patches in the order they should apply. Drag a numbered handle, click it to choose a position, or press `Tab` to select it and move it with the arrow keys.
4. Leave each required patch switched **On**. Turn an add-on patch **Off** to make it optional and off by default.
5. Open each patch's three-dot **Patch actions** menu → **Edit details**. Add a readable name and any description, version, and author notes players should see.

<a id="turn-on-bundle-output-and-download-it"></a>

## Turn on weave output and download it

1. In the main **Weave** output step, enter the filename you want for the patched game. This also names your downloaded weave file.
2. Choose **.zip** or **.7z** in the format dropdown beside the filename box. (**.zip** works on the widest range of devices; this chooses the weave file format, not the player's patched ROM format.)
3. Open **Options** and leave **Include ROM in weave** unchecked for a patch-only release. Check **Include ROM in weave** only for a ROM you have permission to share, such as your own homebrew—packaging a file does not grant redistribution rights.
4. Select **Share weave** and wait for the checks and download to finish.
5. Save the download. The button changes to **Download ZIP weave** or **Download 7z weave** (or **Download ZIP ROM weave** / **Download 7z ROM weave** when **Include ROM in weave** is checked) if you need another copy.

To test the patched game before sharing, expand the **Patched ROM** drawer under **Weave**. Changing the format inside **Patched ROM** also updates the **Weave** format (**.7z** sets **.7z**; any other choice resets **Weave** to **.zip**), so recheck the **Weave** format before sharing.

On **Apply**, you can export a weave by expanding **Weave file**. On **Create**, it appears in [Patches & cheats mode](create-rom-patches.md#build-from-patches-and-cheats). If you want one merged patch file instead of a weave, expand **Combined patch** on Apply or Weave.

All files stay on your device. Patch-only weaves store ROM checksums (digital fingerprints) to verify the player's file, never the ROM itself.

### Add checks, dependencies, and disc tracks

Open **Properties** → **Add** on any patch to add a known input or output CRC32, MD5, SHA-1, or byte size. Input checks verify the bytes before that patch runs; built-in checks (such as BPS checksums) cannot be edited. Built-in output checks verify a patch running alone, not after earlier patches already changed the ROM. Never guess checksum values—only use values from the author or from files you tested.

Most weaves detect what each patch applies to automatically. Only change **Applies to** when a patch builds on a specific earlier patch instead of the file directly above it:

1. Keep **Automatic** to let checks choose the starting file. It then shows **Original ROM (detected)** or **Previous patch's result (detected)**.
2. Choose **Original ROM** when the patch was made from the clean ROM.
3. Choose **Previous patch's result** when the patch was made from the result right above it.
4. Choose **Output of** a named patch when this patch depends on an earlier patch by name. Keep that earlier patch switched **On** and ordered above the patch that depends on it.

Reorder patches only when every patch supports the input state it receives, and test every optional switch combination after reopening the weave.

For a multi-track disc game, choose the **Track** on each patch and leave **Applies to** on **Automatic**. If you set **Applies to** by hand, keep both the patch and the patch it builds on assigned to the same track; weaves that cross between tracks require the [CLI](cli-apply.md) and are rejected by the browser.

To include a disc ROM inside the weave, add a `.zip` or `.7z` archive containing both the disc sheet (`.cue` or `.gdi`) and all of its track files. A loose `.cue` or `.gdi` file on its own cannot package its track files.

Each enabled ROM cheat becomes its own switchable patch at its chosen position, so players can turn cheats on or off individually. Normal patches keep their own names, details, and optional switches.

When a weave includes cheats, ROM Weaver runs the earlier enabled patches first so any "compare" cheat codes (codes that check an existing byte before editing it) record the exact byte writes. Checksums verify file contents, so a filename mismatch alone does not block Apply. Download the patched ROM separately if you want a playable ROM right away.

## Include an MSU-1 audio pack

A Super Nintendo weave can carry an **MSU-1 audio pack**—replacement CD-quality soundtrack files for compatible SNES games. Include an audio pack only if you have permission to share it.

1. Add the Super Nintendo ROM and your patches, and enter the output filename.
2. Expand **MSU-1 audio pack** under **Weave** (or under **Apply** on the Apply page), then choose the pack with **Choose pack folder** or **Choose pack files**.
3. Check the summary for the track count, the pack name, and any warnings about missing or damaged audio tracks.
4. Open **Options** under **Weave** and select **Include the selected MSU-1 pack** (on Apply, open **Weave file** instead). The checkbox appears only after you choose a pack.
5. Download the weave as in [Turn on weave output and download it](#turn-on-weave-output-and-download-it).

The weave stores the pack's `.msu` and `.pcm` files. When a player opens the weave on Apply, **MSU-1 audio pack** holds the soundtrack named to match their patched ROM, and the built-in Emulator plays the game with it.

## Test the finished download

Test the actual weave file you plan to publish:

1. Open a fresh [Apply](https://rom-weaver.com/apply-rom-patches) page.
2. Add the downloaded weave file.
3. For a patch-only weave, add your clean Original ROM (Apply never modifies your original file, so no duplicate copy is needed).
4. Confirm the displayed patch order, names, and required or optional switches match your release.
5. Run **Apply & download**.
6. Compare the patched ROM's fingerprint with your intended Modified ROM, using the same fingerprint type (such as SHA-1) on both files.
7. Launch the result in the emulator or hardware you support.
8. Repeat for every optional switch combination you say works.

Test wrong-ROM rejection too: try adding a different ROM and confirm Apply asks for the matching ROM instead of producing a broken file.

For a weave with an MSU-1 pack, check the pack after reopening the weave. Open **MSU-1 audio pack** and confirm the track count matches and no tracks are missing or damaged. Launch the result in the Emulator, confirm **MSU-1 pack attached** appears, and listen to a scene that uses a custom track—the attached badge shows only that the files loaded, not that every track plays cleanly.

Playing checks only the scenes you test, not every patch switch combination.

## Publish a useful release

Follow the [release-notes checklist](create-rom-patches.md#write-useful-release-notes). Also include the weave file's checksum and a link to [Open a weave](apply-rom-patches.md#open-a-bundle).

Explain what the weave changes on its release page; do not rely on the weave file alone.

For updates, rebuild from the same clean Original ROM and updated patches, update their details, and retest the archive from a fresh browser page.

<a id="open-a-hosted-bundle-in-apply"></a>

<a id="open-a-hosted-weave-in-apply"></a>

## Open a hosted weave

Share a link that preloads a public weave:

```text
https://rom-weaver.com/weave-rom-patches?weave=https%3A%2F%2Fexample.com%2Frelease.zip
```

Weave links open **Weave**, even if the link starts on the Apply route. A link on the Emulator page (`/rom-emulator?weave=…`) [plays the weave](test-roms-in-browser.md#play-a-weave) instead. Players still add their matching ROM, review the patches, expand **Patched ROM**, and choose **Apply & download**. Opening the link never applies patches automatically.

Use the [copyable Apply-button examples](../hosting/webapp-integration.md#add-an-apply-button) for HTML and Markdown release pages.

The server hosting the file must allow browser downloads from `rom-weaver.com` (CORS). If your weave links to separate patch files using relative paths, they load from the same folder as the weave file. Players' ROMs always stay on their own devices.

See [webapp integration](../hosting/webapp-integration.md) for URL parameters, hosting headers, and errors, or the [CLI weave guide](cli-bundles.md) for scripted creation.
