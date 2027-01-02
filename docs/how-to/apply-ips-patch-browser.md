# How to apply an IPS patch to a ROM online

Apply an IPS or IPS32 patch to a ROM online with [Apply](https://rom-weaver.com/apply-rom-patches), without installing Lunar IPS. IPS has no checksum, so check the ROM first.

Files stay on your device.

<!-- START doctoc -->
## Table of contents

- [What do you need?](#what-do-you-need)
- [Apply the IPS patch](#apply-the-ips-patch)
- [Check the ROM yourself](#check-the-rom-yourself)
- [Headers and IPS patches](#headers-and-ips-patches)
- [IPS32 and large ROMs](#ips32-and-large-roms)
- [Try it with practice files](#try-it-with-practice-files)
- [Test the patched ROM](#test-the-patched-rom)
- [Related](#related)

<!-- END doctoc -->

## What do you need?

- The `.ips` or `.ips32` patch. It holds only changes, not the game.
- Your own copy of the ROM the patch author names.
- The author's notes: region, revision, whether the ROM needs an extra 512-byte copier header, and a checksum (a file fingerprint) when they give one.

A ZIP or 7z that holds either file works as it is.

## Apply the IPS patch

1. Open [Apply](https://rom-weaver.com/apply-rom-patches).
2. Drop the ROM and the `.ips` file into **Inputs**, or choose **Add files**.
3. Wait for **Checksumming** to finish.
4. [Check the ROM yourself](#check-the-rom-yourself). The patch card's **Properties** line shows **Ready, not checked** for any ROM. The patch has no checksum to compare, so the line also says **Patch has no checksum**. In **Simple** view it also shows **IPS**.
5. Choose **Apply & download** and save the patched ROM.

The download is named after the ROM and the patch, such as `game [hack].sfc`. Your original ROM stays unchanged. [Choose the output and apply](apply-rom-patches.md#choose-the-output-and-apply) covers the filename, ZIP or 7z output, and other options.

<figure class="docs-screenshot">
  <picture data-docs-screenshot-theme="light">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/patch-ips-mobile-light.avif" width="1170" height="1036">
    <source type="image/avif" srcset="../screenshots/patch-ips-desktop-light.avif" width="1770" height="839">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/patch-ips-mobile-light.webp" width="1170" height="1036">
    <img src="../screenshots/patch-ips-desktop-light.webp" alt="Apply patch card for an IPS patch with no checksum to compare in the light theme" width="1770" height="839" loading="lazy" decoding="async">
  </picture>
  <picture data-docs-screenshot-theme="dark">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/patch-ips-mobile-dark.avif" width="1170" height="1036">
    <source type="image/avif" srcset="../screenshots/patch-ips-desktop-dark.avif" width="1770" height="704">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/patch-ips-mobile-dark.webp" width="1170" height="1036">
    <img src="../screenshots/patch-ips-desktop-dark.webp" alt="Apply patch card for an IPS patch with no checksum to compare in the dark theme" width="1770" height="704" loading="lazy" decoding="async">
  </picture>
  <figcaption>An IPS patch carries no checksum, so its card never confirms the ROM.</figcaption>
</figure>

## Check the ROM yourself

An IPS patch stores no checksum of the ROM, the result, or itself. Apply patches a wrong ROM without a warning. A finished download does not prove the ROM was right.

When the author gives a CRC32, MD5, or SHA-1, let Apply compare it:

1. Open **Properties** on the patch card.
2. Next to **Input: Original ROM (detected)** (or **Input: Automatic detection**), open **Add** and choose the checksum type.
3. Paste the author's value and press Enter.

The right ROM shows **Matches the ROM**. A wrong ROM shows **This patch needs a different ROM** and blocks **Apply & download**. [Fix a source ROM checksum mismatch](fix-checksum-errors.md) lists the causes; a fresh ROM dropped into **Inputs** replaces the wrong one.

When the author gives no checksum, match the region and revision by their notes. Then [test the result](#test-the-patched-rom) before you rely on it.

## Headers and IPS patches

Some cartridge dumps start with a copier header (an extra 512 bytes added by old backup devices). It shifts every position an IPS patch writes to.

ROM Weaver reads the patch for hints about which form it expects. A hint is not proof. Keep the automatic choice in **ROM header** unless the author says otherwise; [Cartridge header differences](fix-checksum-errors.md#cartridge-header-differences) covers the controls.

## IPS32 and large ROMs

An IPS patch cannot start a change at or beyond 16 MiB. Patches for larger files use IPS32, with the `.ips32` extension. The steps above apply to both.

## Try it with practice files

1. Save [hello-world.nes](https://rom-weaver.com/hello-world.nes), a small homebrew ROM, and [hello-to-rom.ips](../samples/practice-patches/hello-to-rom.ips), an 18-byte patch.
2. Add both to [Apply](https://rom-weaver.com/apply-rom-patches).
3. Open **Properties** on the patch card. Next to **Input: Original ROM (detected)** (or **Input: Automatic detection**), open **Add**, choose **CRC32**, and paste `3e30b9b3`. The IPS patch cannot check it for you, so this lets Apply check it.
4. Choose **Apply & download**.

The game's message changes from `HELLO WORLD` to `ROM WORLD`. The patched ROM is still 24,592 bytes. To verify it in [Checksum file](https://rom-weaver.com/file-checksum), paste `888a122bc19f2146fb459420f99166b3649a7029` into **Compare with an expected checksum**.

## Test the patched ROM

After Apply finishes, choose **Play it** to play the result in the browser. [Test an Apply result](test-patched-roms-browser.md#test-an-apply-result) explains what that test does and does not prove.

## Related

- [Apply multiple patches in order](apply-rom-patches.md#apply-multiple-patches-in-order): hacks that ship several patches.
- [Convert IPS to BPS](convert-patch-format-browser.md): add checksums to a patch you publish.
- [Create a ROM patch](create-rom-patches.md): publish your own IPS.
- [IPS and other formats compared](../explanation/patch-formats.md#ips-and-ips32): why IPS has no checks.
- [Apply patches with the CLI](cli-apply.md): the same work from a terminal.
- Other formats: [BPS](apply-bps-patch-browser.md), [UPS](apply-ups-patch-browser.md), [xdelta](apply-xdelta-patch-browser.md), and [PPF](apply-ppf-patch-browser.md). For the rest, see [how to patch a ROM](apply-rom-patches.md).
