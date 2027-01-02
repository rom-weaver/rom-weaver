# Create a ROM patch in the browser

Create a patch from a clean ROM and your edited version, or combine ordered patches and cheat codes into one patch.

<!-- START doctoc -->
## Table of contents

- [Add Original and Modified](#add-original-and-modified)
- [Create and download the patch](#create-and-download-the-patch)
- [Build from patches and cheats](#build-from-patches-and-cheats)
- [Choose a patch format](#choose-a-patch-format)
- [Test the downloaded patch](#test-the-downloaded-patch)
- [Prepare a clean release pair](#prepare-a-clean-release-pair)
- [Write useful release notes](#write-useful-release-notes)
- [Release an update](#release-an-update)

<!-- END doctoc -->

**Original** is the clean, untouched game. **Modified** is your finished translation, fix, restoration, or hack. ROM Weaver records what changes from Original to Modified, so order matters. Swapping them creates a patch that undoes your work.

Never done this before? The [guided Create tour](https://rom-weaver.com/create-rom-patch?guide=create) runs the same workflow on two tiny homebrew ROMs.

## Add Original and Modified

1. Open [Create a ROM patch](https://rom-weaver.com/create-rom-patch?mode=rom).
2. Drop both files onto **Inputs**, or choose **Add files** and select them. If a `.zip` or `.7z` archive holds several files, pick the game file itself, not a readme, save file, or audio track. Extra files are ignored after you pick. If both files look identical, confirm before using them as a pair. (**Modified ROM** is the default mode.)
3. Check the labels on **Original** and **Modified**.
4. If they landed in the wrong slots, choose **Swap** between the two cards.
5. Wait until reading and checksum (digital fingerprint) checks finish.

Each card shows the file name, size, detected system, and checksums. Open **Properties** to copy a fingerprint for your release notes or confirm you picked the right files.

<figure class="docs-screenshot">
  <picture data-docs-screenshot-theme="light">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/create-inputs-mobile-light.avif" width="1170" height="869">
    <source type="image/avif" srcset="../screenshots/create-inputs-desktop-light.avif" width="1770" height="785">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/create-inputs-mobile-light.webp" width="1170" height="869">
    <img src="../screenshots/create-inputs-desktop-light.webp" alt="Cropped Create workflow showing the Original and Modified homebrew sample cards in the light theme" width="1770" height="785" loading="lazy" decoding="async">
  </picture>
  <picture data-docs-screenshot-theme="dark">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/create-inputs-mobile-dark.avif" width="1170" height="869">
    <source type="image/avif" srcset="../screenshots/create-inputs-desktop-dark.avif" width="1770" height="785">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/create-inputs-mobile-dark.webp" width="1170" height="869">
    <img src="../screenshots/create-inputs-desktop-dark.webp" alt="Cropped Create workflow showing the Original and Modified homebrew sample cards in the dark theme" width="1770" height="785" loading="lazy" decoding="async">
  </picture>
  <figcaption>Original is the clean starting file. Modified is the result your patch must rebuild.</figcaption>
</figure>

If both files are identical, Create warns that the patch would change nothing. Check that you picked the right pair. If ROM Weaver asks you to pick a file from an archive, select the game ROM, not a readme, save file, or different disc track.

## Create and download the patch

1. Under **Patch**, enter a patch filename without an extension.
2. Keep the preselected format (such as `.bps`), or pick another format from the dropdown beside the filename box. See [Choose a patch format](#choose-a-patch-format) for size limits.
3. Open **Options** if you want a compressed archive instead of a bare patch file like `name.ips`, and set **Type** to **.zip** or **.7z**. (**Options** and **Type** appear only in **Modified ROM** mode; **Patches & cheats** mode downloads the raw patch file.)
4. Choose **Create & download patch**.
5. Save the download in its own folder, separate from your working files.

<figure class="docs-screenshot">
  <picture data-docs-screenshot-theme="light">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/create-output-mobile-light.avif" width="1170" height="666">
    <source type="image/avif" srcset="../screenshots/create-output-desktop-light.avif" width="1770" height="568">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/create-output-mobile-light.webp" width="1170" height="666">
    <img src="../screenshots/create-output-desktop-light.webp" alt="Cropped Create output card with patch name, BPS format, options, and CREATE &amp; DOWNLOAD PATCH button in the light theme" width="1770" height="568" loading="lazy" decoding="async">
  </picture>
  <picture data-docs-screenshot-theme="dark">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/create-output-mobile-dark.avif" width="1170" height="666">
    <source type="image/avif" srcset="../screenshots/create-output-desktop-dark.avif" width="1770" height="568">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/create-output-mobile-dark.webp" width="1170" height="666">
    <img src="../screenshots/create-output-desktop-dark.webp" alt="Cropped Create output card with patch name, BPS format, options, and CREATE &amp; DOWNLOAD PATCH button in the dark theme" width="1770" height="568" loading="lazy" decoding="async">
  </picture>
  <figcaption>The output controls set the patch name, format, and archive type.</figcaption>
</figure>

Your browser reads both ROMs and creates the patch on your device. No files are uploaded—see [why your files stay on your device](../explanation/local-first.md).

<a id="use-cheat-codes-instead-of-a-modified-rom"></a>

## Build from patches and cheats

Choose **Patches & cheats** above the file picker, or open [Create a patch from cheat codes](https://rom-weaver.com/create-rom-cheat-patch), which starts in that mode. The patch list step is labeled **Changes**. Adding a patch file (including inside an archive) switches to this mode automatically, and switching modes keeps your loaded files.

1. Add one clean **Original** ROM. In this mode, multi-file ROMs are unsupported (such as CUE/BIN disc games). If an Original ROM is already loaded, the **Use this ROM as** dialog asks whether to **Replace the Original ROM** or **Use as the Modified ROM**.
2. Add patches or choose **Add cheats to the patch order**.
3. Select database cheats or use **Add code manually**.
4. Put the enabled changes in order, and fix any warnings about the wrong ROM or invalid cheat codes.
5. Under **Create patch**, enter a patch filename, choose a format from the dropdown beside it, and select **Create patch & download**. (This mode downloads the raw patch file only; there is no **Options** → **Type** menu.)

The downloaded patch reproduces all enabled changes when applied to the Original ROM. Try the [guided cheats tour](https://rom-weaver.com/create-rom-patch?guide=create-cheats), or check [supported-code limits](use-browser-cheats.md).

Expand **Patched ROM** to apply and download the patched game (with ROM compression settings inside its **Options**). Expand **Weave file** to download a weave—one bundled file carrying your patches, apply order, and settings. See [weave packaging](create-bundles.md#build-the-patch-recipe) when cheats are enabled.

## Choose a patch format

In **Modified ROM** mode, use **Patch** to name the download and choose its format.

BPS is a strong default unless your community expects another format. [Choosing a patch format](../explanation/patch-formats.md) compares the formats and their trade-offs. If you publish an IPS patch, put the Original ROM's checksum prominently in your release notes because IPS cannot store one.

The format dropdown only shows formats that work for the two files you loaded. For example, if the **Modified** ROM is smaller than the **Original** ROM, formats that cannot shrink a file are hidden. `.pmsr` appears only for Paper Mario (USA) v1.0.

<a id="format-size-limits"></a>

File size also limits which formats appear:

| Format | Offered when |
| --- | --- |
| IPS and EBP | Both files are smaller than 16 MiB |
| BPS | Both files together are at most 167,772,160 bytes (160 MiB) |
| UPS, APS, BDF, and RUP | Neither file is larger than 256 MiB |
| xdelta and PPF | Any size |

When the two files are too large for BPS, Create says so under the output.

To change an existing patch's format, [convert it](convert-patch-format-browser.md).

## Test the downloaded patch

For a quick check, select **Try the patch** after Create finishes. It opens Apply with your Original ROM and the new patch. The button is hidden if Apply already holds other files.

Seeing your Modified ROM work does not prove the downloaded patch works. Test the exact file you plan to share:

1. Open a fresh [Apply](https://rom-weaver.com/apply-rom-patches) page.
2. Add your clean Original ROM (Apply never modifies your original file).
3. Add the patch you just downloaded.
4. Confirm the card accepts the Original ROM with no checksum warning.
5. Choose **Apply & download**.
6. Compare the result's checksum with the Modified ROM's checksum shown in Create. Use the same fingerprint type (such as SHA-1 or CRC32) on both files to verify they match byte for byte.
7. Launch the rebuilt game in the emulator or hardware you support.

Play far enough to test your changes; the title screen alone is not enough. Repeat this test for every optional patch combination you support, using a clean browser page so leftover files do not hide a mistake.

## Prepare a clean release pair

Finish and test your **Modified** ROM before making a final patch. Remove stray save data, debug edits, temporary text, and any change you do not mean to ship.

Keep your **Original** ROM clean. Do not build from an earlier patched ROM unless you are deliberately making an update that requires that earlier release first.

Give both files clear names, and note the game's region, revision, and header state (whether an NES or SNES ROM has an extra copier header at the front). You can copy the exact checksums from the Create cards for your release notes.

## Write useful release notes

Tell players:

- the game title, region, and revision;
- the Original ROM's checksum and fingerprint type (such as SHA-1 or CRC32);
- whether a cartridge copier header is required (for NES or SNES ROMs);
- the disc image layout when applicable (single file vs. multi-track CUE/BIN or CHD);
- the patch format and release version;
- the expected patched ROM checksum and fingerprint type;
- the apply order for multiple patches;
- which additions are optional and which combinations work together;
- what changed, who contributed, and where to report a problem.

Multiple patches are easier to share as one [weave](../explanation/bundles.md), which bundles the apply order, choices, checksums, patch files, and output settings so players do not have to copy them by hand. Continue with [Share multiple ROM patches as one weave](create-bundles.md).

## Release an update

Build every normal update from the same clean **Original** ROM and your new **Modified** ROM. That gives new players a single patch to apply.

Comparing version 1's patched result with version 2 creates an incremental update. Players must install version 1 in the exact expected state first, so say so clearly if you choose that route.

For scripts or command-line publishing, use the [CLI patch creation guide](cli-create.md).
