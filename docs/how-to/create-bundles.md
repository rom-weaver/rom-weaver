# Share multiple ROM patches as one weave

Package multiple ROM patches, their apply order, optional cheat codes, and expected checksums into one weave download in your browser.

<a id="create-and-share-a-patch-weave-in-the-browser"></a>

<a id="create-and-share-a-patch-bundle-in-the-browser"></a>

<!-- START doctoc -->
## Table of contents

- [Choose what to include](#choose-what-to-include)
- [Build the patch recipe](#build-the-patch-recipe)
- [Turn on weave output and download it](#turn-on-weave-output-and-download-it)
- [Include an MSU-1 audio pack](#include-an-msu-1-audio-pack)
- [Test the finished download](#test-the-finished-download)
- [Publish a useful release](#publish-a-useful-release)
- [Open a hosted weave](#open-a-hosted-weave)

<!-- END doctoc -->

See [What a weave is](../explanation/bundles.md) for background, or try the [guided Weave Patches tour](https://rom-weaver.com/weave-rom-patches?guide=weave) with homebrew files.

## Choose what to include

Leave **Include ROM in weave** clear for a patch-only release. The archive contains the recipe, patches, and expected ROM checksums. Each user supplies the matching ROM.

Select **Include ROM in weave** only for a ROM you can redistribute, such as your own homebrew. Packaging does not grant redistribution rights.

Choose ZIP for broad compatibility, or 7z. This selects the recipe archive format, not the recipient’s patched ROM container.

## Build the patch recipe

1. Open [Weave](https://rom-weaver.com/weave-rom-patches).
2. Add the clean ROM and every patch. Add supported ROM cheats through **Add cheats to the patch order** when needed.
3. Put the patches in execution order. Drag a numbered handle, click it to choose a position, or focus it and use the arrow keys.
4. Open each patch's three-dot **Patch actions** menu → **Edit details**. Add a readable name and any description, version, and author users need.
5. Open **Checks** → **Add** for a known input or output CRC32, MD5, SHA-1, or byte count. Input checks describe the expected bytes. Embedded output checks verify the standalone result, not a combined stack whose earlier patches changed the source. Never guess values.

Set **Applies to** on each patch to the state its checks describe. The first enabled patch always reads the original ROM, so **Simple** view shows the menu from the next patch on:

1. Keep **Automatic** to let the checks select the state. It then shows the detected state, such as **Original ROM (detected)**.
2. Choose **Original ROM** when the patch was made from the clean ROM.
3. Choose **Previous patch's result** when the patch was made from the result above it.
4. Choose **Output of** a named patch for a dependency. Keep that patch enabled and ordered before its dependent patch.

For a disc, choose the **Track** and leave **Applies to** on **Automatic**. Test optional switches after reopening the exported weave.

When you set **Applies to** yourself, keep both the patch and the one it builds on in the same track. Cross-track recipes require the [CLI](cli-apply.md); the browser rejects them before applying.

To include a disc ROM, add an archive containing the disc sheet and every track. A loose CUE or GDI sheet cannot package its track files.

Leave each required patch **On**. Turn a genuine add-on **Off** to make it optional and off by default.

Built-in checks, such as BPS checksums, cannot be edited. Add only values from the author or your tested Original and Modified files.

Reorder only when the patch supports that input state. Test optional combinations as described below, including dependencies.

Each enabled ROM cheat becomes a separate patch at its chosen position. Recipients can toggle each cheat independently. Original patches keep their metadata and optional switches.

Cheat patches record the resolved ROM writes. Compare codes resolve against the enabled changes above them during export. Test optional combinations after reopening the archive.

<a id="turn-on-bundle-output-and-download-it"></a>

## Turn on weave output and download it

1. In the main **Weave** output step, enter the expected output name. It is also used to name the downloaded archive.
2. Choose **.zip** or **.7z** in its format selector.
3. Open **Options** and leave **Include ROM in weave** clear for a patch-only release.
4. Select **Share weave** and wait for the checks and download.
5. Save the archive. The control becomes **Download ZIP weave** or **Download 7z weave** for another copy.

Expand the secondary **Download this ROM** step to test the recipe. Its name and compression settings are shared with Weave: 7z selects a 7z weave; other Apply formats select ZIP. Recheck the Weave format before sharing.

On **Apply**, expand **Download the weave**. On **Create**, this appears in [Patches & cheats mode](create-rom-patches.md#build-from-patches-and-cheats).

For one patch instead, expand **Download a combined patch** on Apply or Weave.

Checksums verify content; a filename mismatch alone does not block Apply.

Weave creation runs preceding enabled changes when resolving ROM cheats. Download the patched ROM separately.

Files are read locally. Patch-only weaves contain ROM checksums, not ROM bytes.

## Include an MSU-1 audio pack

A Super Nintendo weave can carry an MSU-1 audio pack. Include only a pack that you may redistribute.

1. Add the Super Nintendo ROM and the patches, and enter the output name.
2. Open **Rename an MSU-1 audio pack**. It is under the **Weave** step on Weave and under the **Apply** step on Apply. Choose the pack with **Choose pack folder** or **Choose pack files**.
3. Check the drawer's summary: the track count and the name the pack takes, plus any tracks with no file or with damaged audio.
4. Select **Include the selected MSU-1 pack**. On Weave it is in the **Weave** step's **Options**. On Apply it is in **Download the weave**. The option appears only after you choose a pack.
5. Download the weave as in [Turn on weave output and download it](#turn-on-bundle-output-and-download-it).

The weave stores the pack's `.msu` and `.pcm` files. When someone opens the weave on Apply, **Rename an MSU-1 audio pack** holds the pack, named for their output ROM, and the Emulator plays the result with it.

## Test the finished download

Test the actual archive you will publish:

1. Open a fresh [Apply](https://rom-weaver.com/apply-rom-patches) page.
2. Add the downloaded weave archive.
3. For a patch-only weave, add a fresh copy of the documented Original.
4. Confirm the displayed patch order, names, required switches, and optional switches match the release.
5. Run **Apply & download**.
6. Compare the result checksum with your intended Modified file.
7. Launch the result in the emulator or hardware you support.
8. Repeat for every optional combination you promise works.

Test rejection too: add a harmless wrong sample file and confirm the weave requests the matching ROM instead of producing output.

For a weave with an MSU-1 pack, check the pack after reopening the archive. Open **Rename an MSU-1 audio pack**. Confirm that its track count matches the pack and that it lists no missing or damaged tracks. Then open the result in the Emulator, confirm **MSU-1 pack attached**, and listen to a scene that uses a track from the pack. The attached status shows only that the files arrived; listening shows that they play.

Compare the same checksum algorithm on both files. Playing tests only the paths you exercise, not every patch combination.

## Publish a useful release

Follow the [release-notes checklist](create-rom-patches.md#write-useful-release-notes). Also include the weave archive's checksum and a link to [Open a weave](apply-rom-patches.md#open-a-bundle).

Explain what the download changes on its release page; do not rely on the recipe alone.

For updates, rebuild from the same clean Original and new patches, update their details, and retest the archive from a fresh page.

<a id="open-a-hosted-bundle-in-apply"></a>

<a id="open-a-hosted-weave-in-apply"></a>

## Open a hosted weave

Share a link that preloads the public weave:

```text
https://rom-weaver.com/weave-rom-patches?weave=https%3A%2F%2Fexample.com%2Frelease.zip
```

Weave links open **Weave**, including links that start on the Apply route. A link on the Emulator page (`/rom-emulator?weave=…`) [plays the weave](test-roms-in-browser.md#play-a-weave) instead. Recipients add their matching ROM, review the recipe, expand **Download this ROM**, and choose **Apply & download**. Opening the link does not apply patches automatically.

Use the [copyable Apply-button examples](../hosting/webapp-integration.md#add-an-apply-button) for HTML and Markdown release pages.

The host must allow CORS. ROMs stay local. Relative patch URLs resolve against the recipe URL.

See [webapp integration](../hosting/webapp-integration.md) for URL parameters, hosting headers, and errors, or the [CLI weave guide](cli-bundles.md) for scripted creation.
