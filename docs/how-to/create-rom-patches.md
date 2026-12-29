# Create a ROM patch in the browser

Create a patch from a clean ROM and your edited version, or combine an ordered set of patches and cheats into one patch for the clean ROM.

<!-- START doctoc -->
## Table of contents

- [Prepare a clean release pair](#prepare-a-clean-release-pair)
- [Add Original and Modified](#add-original-and-modified)
- [Build from patches and cheats](#build-from-patches-and-cheats)
- [Choose a patch format](#choose-a-patch-format)
- [Create and download the patch](#create-and-download-the-patch)
- [Test the downloaded patch](#test-the-downloaded-patch)
- [Write useful release notes](#write-useful-release-notes)
- [Release an update](#release-an-update)

<!-- END doctoc -->

**Original** is the clean, untouched game; **Modified** is your finished translation, fix, restoration, or hack. rom-weaver records what must change to turn one into the other, so the direction matters - swapping them creates a patch that undoes your work.

Never done this before? The [guided Create tour](https://rom-weaver.com/create-rom-patch?guide=create) runs the same workflow on two tiny homebrew ROMs.

## Prepare a clean release pair

Finish and test the Modified file before making the patch. Remove accidental save data, debug edits, temporary text, and any change you do not intend to ship.

Keep the Original clean. Do not use the result of an earlier patch unless you are deliberately making an update that requires that earlier release.

Give both files clear names. You may add supported archives: Create extracts the selected ROM entries before comparing them. Check the selected entries so you do not compare a readme, save file, or wrong disc track.

Write down the region, revision, and header state now. The Create cards will show checksums you can copy into the release notes later.

## Add Original and Modified

1. Open [Create a ROM patch](https://rom-weaver.com/create-rom-patch?mode=rom).
2. Drop both files onto **Inputs**, or choose **Add files** and select them. If more ROM candidates are available than Create can use, choose the Original and Modified files from the list. Extra files are not staged after you choose. If both files appear to be the same ROM, confirm before using them as a pair. **Modified ROM** is the default mode.
3. Check the labels on **Original** and **Modified**.
4. If they landed backwards, choose **Swap** between the two cards.
5. Wait until reading and checksum work finishes.

Each card shows the selected file, size, detected system, and checksums. Open **Checks** to copy a value or to confirm the pair you meant to use.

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

If both files have identical contents, Create warns that the patch would change nothing; check that you chose the right pair. If rom-weaver asks you to choose a file from an archive, stop and make sure you are comparing the ROM entries, not readmes, save files, or different disc tracks.

<a id="use-cheat-codes-instead-of-a-modified-rom"></a>

## Build from patches and cheats

Choose **Patches & cheats** above the file picker, or open [Create a patch from cheat codes](https://rom-weaver.com/create-rom-cheat-patch), which starts in that mode; the step becomes **Changes**. Patch uploads, including archives, select this mode automatically. Switching modes preserves your inputs.

1. Add one clean **Original** ROM; multi-file ROMs are unsupported. If an Original is already loaded, choose whether the new ROM replaces it or becomes the **Modified ROM**.
2. Add patches or choose **Add cheats to the patch order**.
3. Select database cheats or use **Add code manually**.
4. Order the enabled changes and resolve input-check or cheat warnings.
5. Choose the patch filename and format, then **Create patch & download**.

The patch reproduces these changes when applied to the Original ROM. Try the [guided cheats tour](https://rom-weaver.com/create-rom-patch?guide=create-cheats), or check [supported-code limits](use-browser-cheats.md).

Expand **Download patched ROM** for ROM compression options, or **Download the weave** to share. See [weave packaging](create-bundles.md#build-the-patch-recipe) when cheats are enabled.

## Choose a patch format

In **Modified ROM** mode, use **Patch** to name the download and choose its format.

BPS is a strong default unless your community expects otherwise; [Choosing a patch format](../explanation/patch-formats.md) compares the choices and their trade-offs. If you do publish IPS, put the Original's checksum prominently in the release notes - the format cannot carry it.

The format list in Create only offers formats rom-weaver can make for the files you selected. For example, a target smaller than the Original hides formats that cannot shrink a file, and MOD (`.pmsr`) appears only for Paper Mario (USA) v1.0.

<a id="format-size-limits"></a>

File size also limits the list:

| Format | Offered when |
| --- | --- |
| IPS and EBP | Both files are smaller than 16 MiB |
| BPS | Both files together are at most 214,748,364 bytes (about 204.8 MiB) |
| UPS, APS, BDF, and RUP | Neither file is larger than 256 MiB |
| xdelta and PPF | Any size |

To change an existing patch's format, [convert it](convert-patch-format-browser.md).

## Create and download the patch

1. Enter a patch filename without an extension.
2. Select the patch format.
3. Open **Options** when you want an archive. The download is the bare patch, such as `name.ips`; set **Type** to **.zip** or **.7z** for an archive.
4. Choose **Create & download patch**.
5. Save the browser download somewhere separate from your working files.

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

The browser reads both ROMs and creates the patch locally. None of those files are uploaded - see [why your files stay on your device](../explanation/local-first.md).

## Test the downloaded patch

For a quick first check, select **Try the patch** when Create finishes. It opens Apply with your Original and the new patch. The button is hidden while Apply holds other files.

Your Modified file working does not prove the downloaded patch works. Test the artifact another person will receive:

1. Open a fresh [Apply](https://rom-weaver.com/apply-rom-patches) page.
2. Add a fresh copy of the documented Original.
3. Add the patch you just downloaded.
4. Confirm the card accepts the Original without a checksum warning.
5. Choose **Apply & download**.
6. Compare the result's checksum with the Modified checksum shown on Create.
7. Launch the rebuilt result in the emulator or hardware you support.

Compare the same checksum algorithm on both files to check reconstruction, then play enough of the rebuilt game to test your changes. Reaching the title screen alone does not test the complete game.

Repeat the test for every supported optional-patch combination. Test from a clean browser page so loose files or old choices cannot hide a packaging mistake.

## Write useful release notes

Tell users:

- the game title, region, and revision;
- the Original checksum and algorithm;
- whether a cartridge header is required;
- the disc image layout when applicable;
- the patch format and release version;
- the expected output checksum and algorithm;
- the order for multiple patches;
- which additions are optional and which combinations work;
- what changed, who contributed, and where to report a problem.

Several patches are easier to use as one [weave](../explanation/bundles.md), which carries the order, choices, checksums, patch files, and output settings so users do not have to copy them by hand. Continue with [Share multiple ROM patches as one weave](create-bundles.md).

## Release an update

Create every normal release from the same documented clean Original and the new Modified file. This gives new users one patch to apply.

Comparing version 1's patched result with version 2 makes an incremental update. It requires users to install version 1 first and in the exact expected state. That can be intentional, but say so clearly if you choose it.

For scripts or command-line publishing, use the [CLI patch creation guide](cli-create.md).
