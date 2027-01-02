# How to patch a ROM: BPS, IPS, UPS, or xdelta

Apply a BPS, IPS, UPS, xdelta, or PPF patch with the free [online ROM patcher](https://rom-weaver.com/apply-rom-patches). Works for translations and ROM hacks with no uploads.

No game handy? [Practice on supplied files](../tutorials/first-patch.md).

<a id="how-to-apply-bps-ips-ups-and-xdelta-patches"></a>

<a id="apply-bps-ips-ups-and-xdelta-rom-patches-online"></a>

<a id="rom-patcher-online-apply-bps-ips-ups-and-xdelta-patches"></a>

<!-- START doctoc -->
## Table of contents

- [What do you need?](#what-do-you-need)
- [Patch a ROM in four steps](#patch-a-rom-in-four-steps)
- [Guides for your format or console](#guides-for-your-format-or-console)
- [Apply multiple patches in order](#apply-multiple-patches-in-order)
- [Add cheats to the patch order](#add-cheats-to-the-patch-order)
- [Choose the output and apply](#choose-the-output-and-apply)
  - [Output details](#output-details)
- [Download one combined patch](#download-one-combined-patch)
- [Open a weave](#open-a-weave)
- [Rename an MSU-1 audio pack](#rename-an-msu-1-audio-pack)
- [Apply a Dreamcast DCP patch](#apply-a-dreamcast-dcp-patch)
- [Apply another patch format](#apply-another-patch-format)
- [Read the ROM and patch cards](#read-the-rom-and-patch-cards)
- [If the ROM does not match](#if-the-rom-does-not-match)
- [Use the result safely](#use-the-result-safely)

<!-- END doctoc -->

## What do you need?

- **The patch**, such as a `.bps`, `.ips`, `.ups`, or `.xdelta` file. It holds only changes, so an emulator cannot run it. You can leave it zipped.
- **Your own copy of the exact release the author names**, with the same region and revision.

Read the author's notes before you start. Look for a checksum (a file's digital fingerprint), whether the ROM needs a header (extra 512 bytes on some cartridge dumps), and the order if there are several patches. Match the checksum, not the filename. [How patching works](../explanation/how-patching-works.md#what-a-checksum-proves-and-what-a-filename-does-not) explains why.

<a id="add-the-files"></a>

## Patch a ROM in four steps

1. Open [Apply](https://rom-weaver.com/apply-rom-patches) and drop both files into **Inputs**, or choose **Add files**. A folder, ZIP, 7z, or RAR works too. If asked, choose the file the author named.
2. Wait for **Properties** on the patch card:
   - **A check mark:** select the check mark to see what matched. If it says “The input matches what this patch produces,” the patch will undo it. To patch the game, start with the clean ROM.
   - **Ready, not checked:** this patch cannot tell. [Compare the author's checksum](checksum-roms-browser.md) yourself.
   - **This patch needs a different ROM:** [fix the mismatch](fix-checksum-errors.md) first.
3. Choose **Apply & download**. You get a new file, and your original stays as it was.
4. If **Play it** is available, choose it to [test the result](test-patched-roms-browser.md#test-an-apply-result).

Keep your clean copy. You need it for the next version of the patch.

<a id="apply-a-bps-patch"></a>

<a id="apply-an-ips-or-ips32-patch"></a>

<a id="apply-a-ups-patch"></a>

<a id="apply-an-xdelta-or-vcdiff-patch"></a>

<a id="apply-a-ppf-patch"></a>

## Guides for your format or console

- By format: [BPS](apply-bps-patch-browser.md), [IPS and IPS32](apply-ips-patch-browser.md), [UPS](apply-ups-patch-browser.md), [xdelta and VCDIFF](apply-xdelta-patch-browser.md), [PPF](apply-ppf-patch-browser.md), [Dreamcast DCP](#apply-a-dreamcast-dcp-patch), or [another format](#apply-another-patch-format).
- By console: [Game Boy Advance](patch-gba-roms-browser.md), [Super Nintendo](patch-snes-roms-browser.md), [NES](patch-nes-roms-browser.md), [Nintendo DS](patch-ds-roms-browser.md), [PlayStation 1](patch-ps1-games-browser.md), [PlayStation 2](patch-ps2-games-browser.md), [3DS](patch-3ds-roms-browser.md), or [GameCube and Wii](patch-gamecube-wii-games-browser.md).

<a id="put-several-patches-in-order"></a>

## Apply multiple patches in order

Patches run top to bottom. Set **Applies to** on each patch to choose what it changes. The first enabled patch always reads the original ROM, so **Simple** view shows the menu from the next patch on:

- Keep **Automatic** so ROM Weaver figures out which file each patch expects.
- Choose **Original ROM** for the clean source.
- Choose **Previous patch's result** for the preceding result.

Once checks run, **Automatic** shows what they detected, such as **Original ROM (detected)**.

Drag a numbered handle to reorder; keyboard users can focus it and follow its announced controls. Switch optional patches **On** or **Off** only in tested combinations. Skipping a required base can break dependent patches.

Recheck **Properties** after changing order, inputs, or switches. Input checks show what a patch expects before it runs. Built-in output checks show what one patch produces on its own, not necessarily the final result after several patches run together.

For a worked multi-patch example, see [Patch the supplied compressed disc](../tutorials/patch-compressed-disc.md).

## Add cheats to the patch order

To start with a ROM and cheat codes, open [Apply cheat codes](https://rom-weaver.com/apply-cheats).

In **Patches & Cheats**, select **Add cheats** (it reads **Add cheats to the patch order** on the main Apply page). Choose database entries or **Add code manually**. Place each code where it must run; it changes the preceding result. Check the game and revision when matching by title, and fix any unsupported-code or write-conflict errors (two codes trying to change the same spot). [Use cheats](use-browser-cheats.md) covers validation, export, and offline use.

## Choose the output and apply

If **Apply & download** is disabled, wait for checksumming and resolve the nearby warning. In **Apply**, choose a format:

| You want | Pick |
| --- | --- |
| The game as it was, patched | Its own extension, such as **.gba**. This is already chosen for most games. |
| A smaller disc image | A disc format, such as **.chd**. This is already chosen for disc images. |
| The raw disc files | **.bin/.cue**, **.gdi**, **.iso**, or **None** (for an unidentified CD CHD). Multi-file discs download together in one uncompressed ZIP. |
| An archive | **.zip** or **.7z** |

Type the filename without an extension; the format adds it. Then choose **Apply & download**, wait, and save the new file.

Open **Options** for compression settings, **Output Header**, or what happens after patching (such as **Open the Emulator after patching**). For one BIN per track on a multi-track disc, turn on **Split BIN by track** there ([merge or split BIN/CUE](merge-bin-cue-browser.md)).

<figure class="docs-screenshot">
  <picture data-docs-screenshot-theme="light">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/apply-output-mobile-light.avif" width="1170" height="912">
    <source type="image/avif" srcset="../screenshots/apply-output-desktop-light.avif" width="1770" height="784">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/apply-output-mobile-light.webp" width="1170" height="912">
    <img src="../screenshots/apply-output-desktop-light.webp" alt="Cropped Apply output card with filename, format, options, and APPLY &amp; DOWNLOAD button in the light theme" width="1770" height="784" loading="lazy" decoding="async">
  </picture>
  <picture data-docs-screenshot-theme="dark">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/apply-output-mobile-dark.avif" width="1170" height="912">
    <source type="image/avif" srcset="../screenshots/apply-output-desktop-dark.avif" width="1770" height="784">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/apply-output-mobile-dark.webp" width="1170" height="912">
    <img src="../screenshots/apply-output-desktop-dark.webp" alt="Cropped Apply output card with filename, format, options, and APPLY &amp; DOWNLOAD button in the dark theme" width="1770" height="784" loading="lazy" decoding="async">
  </picture>
  <figcaption>Choose the output name and format before applying.</figcaption>
</figure>

### Output details

- **Filenames:** `:` becomes ` - `, or a space beside a `-`. The other characters Windows rejects (`< > " / \ | ? *`) become spaces. The characters are removed at a name's start or end, or before its extension. That includes `:`. This applies to the saved file, archive entries, and cue sheet references. The field keeps what you typed. A name with nothing usable left gets the automatic name.
- **`.bin` files:** the format starts on **.chd** only when the contents show a CD image ([content check](../reference/formats.md#container-and-compression-formats)) or a supplied cue sheet names the file. A cartridge `.bin` stays on **.bin**.
- **Disc files:** with one disc, the saved CUE or GDI takes the output filename. The BINs of a CUE disc do too. GDI track files keep their names, which some Dreamcast loaders require.

## Download one combined patch

Expand **Combined patch**, set its filename and format, then choose **Create patch & download**. It reproduces the enabled patches and ROM cheats in order when applied to your Original ROM. Use one ROM file; multi-file ROMs are unsupported.

[Create](create-rom-patches.md#build-from-patches-and-cheats) also supports this workflow.

<a id="open-a-bundle"></a>

## Open a weave

A weave ZIP dropped on Home, Docs, or What's New opens in **Apply Patches** or **Weave Patches**.

Add the `.zip` or `.json` weave file (a packaged list of patches and settings; see [what weaves are](../explanation/bundles.md)) to **Inputs**, or open the author's link. The page you land on decides where the download is:

- **A weave file added to Apply:** supply the matching ROM for a patch-only weave. Review the optional switches, and choose **Apply & download**.
- **A link that opens the weave:** it opens the **Weave** page. Add your matching ROM and review the optional switches. Then expand **Patched ROM**, and choose **Apply & download**. **Share weave** downloads the weave again, not the patched ROM.

To publish one, follow [Create a weave](create-bundles.md).

## Rename an MSU-1 audio pack

An MSU-1 audio pack adds custom CD-quality soundtracks to Super Nintendo hacks. It plays only when its `.msu` and `.pcm` files match the ROM's name. For a Super Nintendo ROM, open **MSU-1 audio pack** under the Apply step. Use **Choose pack folder** or **Choose pack files**.

The drawer names the pack after the output file. It lists missing track numbers and `.pcm` tracks missing the `MSU1` tag inside the audio file. **Download renamed pack** saves a ZIP of the renamed files; unzip it beside the patched ROM. For the command-line version, see [Apply patches from the CLI](cli-apply.md#bring-an-msu-1-audio-pack-along).

The chosen pack goes with the result to the Emulator; see [Play with an MSU-1 audio pack](test-roms-in-browser.md#play-with-an-msu-1-audio-pack). To share it in a weave, follow [Include an MSU-1 audio pack](create-bundles.md#include-an-msu-1-audio-pack).

<a id="dreamcast-dcp-patches-need-the-cli"></a>

## Apply a Dreamcast DCP patch

1. Add the Dreamcast GD-ROM disc: a `.gdi` or `.cue` with every track file, a GD-ROM `.chd`, or a ZIP or 7z holding them. Standard GD-ROM disc dumps work here, not burned self-boot CD-Rs.
2. Check that the disc matches the DCP author's required release. A DCP carries no checksums, so Apply cannot check it for you.
3. Add the `.dcp` as the only patch, with no cheats turned on. Its card targets the whole disc and has no track, header, or checks controls.
4. [Choose the output and apply](#choose-the-output-and-apply): CHD, ZIP, 7z, or the uncompressed disc.

ROM Weaver rebuilds the disc's GD-ROM data track and keeps every other track as it was. If the card says the DCP must be applied on its own, remove or turn off the other patches and cheats. If it asks for a GD-ROM disc, add the full disc instead of a single file. For the command-line version, see [Apply a Dreamcast DCP patch](cli-apply.md#apply-a-dreamcast-dcp-patch).

<a id="apply-aps-apsgba-rup-and-other-patch-formats"></a>

<a id="apply-an-hdiffpatch-or-hpatchz-patch"></a>

## Apply another patch format

The same steps cover APS, APSGBA, RUP, SOLID, GDIFF, PAT/FireFlower, EBP, BDF/BSDIFF40, BSP, MOD/PMSR, DLDI, and DPS. They also cover single-file HDiffPatch and HPatchZ patches (`.hdiff`, `.hpatchz`). Compare the author's checksum before you apply.

Some HDiffPatch files are recognized but unsupported: folder patches, windowed patches, and patches using certain compression formats. Use the author's own patching tool for those. NINJA1 and PDS patches cannot be applied.

[Patch formats](../reference/formats.md#patch-formats) lists every extension and limit.

## Read the ROM and patch cards

The ROM card shows filename, size, system, and checksums. A filename mismatch is just a heads-up if the size and checksums match. A size or checksum mismatch stops patching. Open **Properties** for details.

Patch cards show format, position, and input/output checks. The three-dot **Patch actions** menu edits details, replaces the file, or removes it. **ROM header** controls appear for cartridge systems that use copier headers.

<figure class="docs-screenshot">
  <picture data-docs-screenshot-theme="light">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/apply-patches-mobile-light.avif" width="1170" height="1537">
    <source type="image/avif" srcset="../screenshots/apply-patches-desktop-light.avif" width="1770" height="783">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/apply-patches-mobile-light.webp" width="1170" height="1537">
    <img src="../screenshots/apply-patches-desktop-light.webp" alt="Cropped Apply patch stack with two ordered practice patches in the light theme" width="1770" height="783" loading="lazy" decoding="async">
  </picture>
  <picture data-docs-screenshot-theme="dark">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/apply-patches-mobile-dark.avif" width="1170" height="1537">
    <source type="image/avif" srcset="../screenshots/apply-patches-desktop-dark.avif" width="1770" height="783">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/apply-patches-mobile-dark.webp" width="1170" height="1537">
    <img src="../screenshots/apply-patches-desktop-dark.webp" alt="Cropped Apply patch stack with two ordered practice patches in the dark theme" width="1770" height="783" loading="lazy" decoding="async">
  </picture>
  <figcaption>Patches run from top to bottom. Each card shows the checks for that step.</figcaption>
</figure>

## If the ROM does not match

Apply shows **This patch needs a different ROM** and stops. Select **Choose another ROM** and add the release the patch names.

**Patch it anyway** skips the check after a confirmation. The game may not start, or may break later. **Only patch ROMs whose checksum matches** in **Settings** is on by default. Turning it off patches without stopping.

[Fix checksum errors](fix-checksum-errors.md) checks region, revision, archive selection, headers, byte order, patch order, and earlier edits. Do not bypass a mismatch to repair it.

## Use the result safely

[Test supported ROMs in the browser](test-patched-roms-browser.md#test-an-apply-result), or use your emulator/hardware. Exercise the modified parts; reaching the title screen does not prove every combination works. Keep the clean Original and name the output by project/version.

For automation, see [CLI Apply](cli-apply.md); to author changes, see [Create a patch](create-rom-patches.md). [Files stay local](../explanation/local-first.md).
