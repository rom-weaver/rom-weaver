# How to apply an xdelta patch to a ROM or disc

Apply an xdelta patch to a ROM or disc image online with ROM Weaver's [Apply](https://rom-weaver.com/apply-rom-patches) page. You do not need to install xdelta. Files stay on your device.

<!-- START doctoc -->
## Table of contents

- [What do you need?](#what-do-you-need)
- [Apply the xdelta patch](#apply-the-xdelta-patch)
- [Check the source file](#check-the-source-file)
- [Try it with practice files](#try-it-with-practice-files)
- [Patch a disc image](#patch-a-disc-image)
- [Related](#related)

<!-- END doctoc -->

## What do you need?

- The patch: a `.xdelta`, `.delta`, `.dat`, or `.vcdiff` file. It holds only changes, not the game.
- Your own copy of the exact ROM, disc image, or track the patch author names.
- The author's notes: region, revision, which disc format it expects (such as `.iso` or `.bin`/`.cue`), and a checksum (a file fingerprint) when they give one.

## Apply the xdelta patch

1. Open [Apply](https://rom-weaver.com/apply-rom-patches).
2. Drop the ROM or disc image and the patch into **Inputs**, or choose **Add files**.
3. Wait for **Checksumming** to finish. If asked, choose the entry the author names.
4. [Check the source file](#check-the-source-file). The patch card's **Properties** line shows a check mark or **Ready, not checked**. In **Simple** view it also shows **XDELTA** or **VCDIFF**.
5. Choose **Apply & download** and save the result.

The download is named after the source file and the patch, such as `game [hack].bin`. Your original file stays unchanged.

<figure class="docs-screenshot">
  <picture data-docs-screenshot-theme="light">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/patch-xdelta-mobile-light.avif" width="1170" height="1036">
    <source type="image/avif" srcset="../screenshots/patch-xdelta-desktop-light.avif" width="1770" height="704">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/patch-xdelta-mobile-light.webp" width="1170" height="1036">
    <img src="../screenshots/patch-xdelta-desktop-light.webp" alt="Apply patch card for an xdelta patch in the light theme" width="1770" height="704" loading="lazy" decoding="async">
  </picture>
  <picture data-docs-screenshot-theme="dark">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/patch-xdelta-mobile-dark.avif" width="1170" height="861">
    <source type="image/avif" srcset="../screenshots/patch-xdelta-desktop-dark.avif" width="1770" height="839">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/patch-xdelta-mobile-dark.webp" width="1170" height="861">
    <img src="../screenshots/patch-xdelta-desktop-dark.webp" alt="Apply patch card for an xdelta patch in the dark theme" width="1770" height="839" loading="lazy" decoding="async">
  </picture>
  <figcaption>An xdelta patch card after its checks finish.</figcaption>
</figure>

## Check the source file

Some xdelta patches store a built-in file fingerprint (called armor) or per-chunk checks (called window checksums) to catch the wrong source file. Others apply without checking. What Apply catches depends on how the author made the patch.

- A patch made with armor stores a BLAKE3 checksum of the source file. A wrong source fails with an `input checksum mismatch for blake3...` message, and **Apply & download** is blocked.
- A patch with window checksums checks each chunk as it runs. A wrong source shows **This patch needs a different ROM** with an `output checksum mismatch for adler32 at offset ...` message, and **Apply & download** is blocked.
- A patch with neither applies to a wrong source without a warning.

For patches without armor, **Ready, not checked** means the patch only applies without checking the source first. Add the author's checksum as an input check on the patch card, as in [Check the ROM yourself](apply-ips-patch-browser.md#check-the-rom-yourself). A wrong file then fails the check.

After a failed check, [Fix a source ROM checksum mismatch](fix-checksum-errors.md) lists the causes. A fresh file dropped into **Inputs** replaces the wrong one.

## Try it with practice files

1. Save [hello-world.nes](https://rom-weaver.com/hello-world.nes), a small homebrew ROM, and [hello-to-rom.xdelta](../samples/practice-patches/hello-to-rom.xdelta), an 88-byte patch.
2. Add both to [Apply](https://rom-weaver.com/apply-rom-patches).
3. Open **Properties** on the patch card. Next to **Input: Original ROM (detected)** (or **Input: Automatic detection**), open **Add**, choose **CRC32**, and paste `3e30b9b3`. This lets Apply check the source ROM for you.
4. Choose **Apply & download**.

The game's message changes from `HELLO WORLD` to `ROM WORLD`. The patched ROM is still 24,592 bytes. To verify it in [Checksum file](https://rom-weaver.com/file-checksum), paste `888a122bc19f2146fb459420f99166b3649a7029` into **Compare with an expected checksum**.

## Patch a disc image

Files and output formats differ by console. See how to patch a [GameCube or Wii](patch-gamecube-wii-games-browser.md) or [PS2](patch-ps2-games-browser.md) game. For a 3DS cartridge image, see [Patch a 3DS ROM](patch-3ds-roms-browser.md).

A disc patch expects one exact disc format. Add the files the author names:

- an `.iso` on its own;
- a BIN/CUE disc with its `.cue` and every `.bin` track;
- a CHD, RVZ, ZIP, or 7z as it is, because Apply unpacks it first.

A `.bin` or `.iso` extension alone does not guarantee the right disc format. Compare the author's checksum with the disc image or track inside, not the archive around it.

A disc image's output starts on a compressed disc format, such as **.chd**. [Choose the output and apply](apply-rom-patches.md#choose-the-output-and-apply) explains how to keep raw files instead. Large discs need free memory and storage; [browser limits](../explanation/local-first.md#what-this-costs-you) gives the details.

## Related

- [Patch a compressed CHD disc](../tutorials/patch-compressed-disc.md): practice on a supplied disc.
- [Apply multiple patches in order](apply-rom-patches.md#apply-multiple-patches-in-order): releases that ship several patches.
- [Create a ROM patch](create-rom-patches.md): publish your own xdelta.
- [xdelta and other formats compared](../explanation/patch-formats.md#xdelta-and-vcdiff): what xdelta records.
- [Apply patches with the CLI](cli-apply.md): the same work from a terminal.
- Other formats: [BPS](apply-bps-patch-browser.md), [IPS](apply-ips-patch-browser.md), [UPS](apply-ups-patch-browser.md), and [PPF](apply-ppf-patch-browser.md). For the rest, see [how to patch a ROM](apply-rom-patches.md).
