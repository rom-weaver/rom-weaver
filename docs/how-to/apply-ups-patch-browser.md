# How to apply a UPS patch to a ROM online

Apply a UPS patch to a ROM online with ROM Weaver's [Apply](https://rom-weaver.com/apply-rom-patches) page. It checks that your ROM is the one the patch expects. Files stay on your device.

<!-- START doctoc -->
## Table of contents

- [What do you need?](#what-do-you-need)
- [Apply the UPS patch](#apply-the-ups-patch)
- [What a UPS patch checks](#what-a-ups-patch-checks)
- [If the checks fail](#if-the-checks-fail)
- [Try it with practice files](#try-it-with-practice-files)
- [Test the patched ROM](#test-the-patched-rom)
- [Related](#related)

<!-- END doctoc -->

## What do you need?

- The `.ups` patch. It holds only changes, not the game.
- Your own copy of the ROM the patch author names, with the same region and revision.

A ZIP or 7z that holds either file works as it is.

## Apply the UPS patch

1. Open [Apply](https://rom-weaver.com/apply-rom-patches).
2. Drop the ROM and the `.ups` file into **Inputs**, or choose **Add files**.
3. Wait for **Checksumming** to finish.
4. Read the **Properties** line on the patch card. It should show a check mark. In **Simple** view it also shows **UPS**.
5. Choose **Apply & download** and save the patched ROM.

The download is named after the ROM and the patch, such as `game [hack].gba`. Your original ROM stays unchanged. [Choose the output and apply](apply-rom-patches.md#choose-the-output-and-apply) covers the filename, ZIP or 7z output, and other options.

<figure class="docs-screenshot">
  <picture data-docs-screenshot-theme="light">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/patch-ups-mobile-light.avif" width="1170" height="861">
    <source type="image/avif" srcset="../screenshots/patch-ups-desktop-light.avif" width="1770" height="704">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/patch-ups-mobile-light.webp" width="1170" height="861">
    <img src="../screenshots/patch-ups-desktop-light.webp" alt="Apply patch card for a UPS patch whose checks match the ROM in the light theme" width="1770" height="704" loading="lazy" decoding="async">
  </picture>
  <picture data-docs-screenshot-theme="dark">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/patch-ups-mobile-dark.avif" width="1170" height="1036">
    <source type="image/avif" srcset="../screenshots/patch-ups-desktop-dark.avif" width="1770" height="704">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/patch-ups-mobile-dark.webp" width="1170" height="1036">
    <img src="../screenshots/patch-ups-desktop-dark.webp" alt="Apply patch card for a UPS patch whose checks match the ROM in the dark theme" width="1770" height="704" loading="lazy" decoding="async">
  </picture>
  <figcaption>A UPS patch with matching checks, ready to apply.</figcaption>
</figure>

## What a UPS patch checks

A UPS patch stores three CRC32 checksums (short digital fingerprints of the files), and Apply compares each one for you.

| Stored checksum | What a match proves |
| --- | --- |
| Patch file | The `.ups` file is complete and undamaged |
| Input ROM, with its size | Your ROM is the one the author patched |
| Patched ROM, with its size | The result is the one the author made |

Open the patch card's **Properties** to see the values. **Input** lists the values your ROM matched and **Patch result** lists the values of the file you will get.

A UPS patch also matches the ROM it produces. If your ROM is already patched, **Properties** still shows a check mark, and applying it will undo the patch back to the original ROM. Select the check mark on **Properties** first: if it says “The input matches what this patch produces,” your ROM is already patched.

## If the checks fail

With the wrong ROM, the patch card says **This patch needs a different ROM**. It names the ROM the patch needs and the one you added. **Apply & download** is blocked.

Open the ROM card's **Properties** to compare the values. **Computed** is your ROM, and **Expected** is what the patch wants.

The usual causes are the wrong region or revision, or a ROM changed by another patch. Tap **Choose another ROM** and pick the right one; it replaces the wrong one. [Fix a source ROM checksum mismatch](fix-checksum-errors.md) covers each cause in order.

**Patch it anyway** skips the check. It does not repair the ROM, so the result may not work. Turn on **Always patch anyway, for every patch. You can change this in Settings.** before you confirm to skip it for every patch. To check again, turn on **Only patch ROMs whose checksum matches** in Settings.

If the card shows **Patch file is damaged**, download the patch again. Then open the card's **Patch actions** menu and choose **Replace patch**. Apply cannot check the ROM against a damaged patch.

## Try it with practice files

1. Save [hello-world.nes](https://rom-weaver.com/hello-world.nes), a small homebrew ROM, and [hello-to-rom.ups](../samples/practice-patches/hello-to-rom.ups), a 30-byte patch.
2. Add both to [Apply](https://rom-weaver.com/apply-rom-patches).
3. Read the **Properties** line. It shows a check mark: the patch expects CRC32 `3e30b9b3`, and the ROM has it.
4. Choose **Apply & download**.

The game's message changes from `HELLO WORLD` to `ROM WORLD`. The patched ROM is still 24,592 bytes. To verify it in [Checksum file](https://rom-weaver.com/file-checksum), paste `888a122bc19f2146fb459420f99166b3649a7029` into **Compare with an expected checksum**.

## Test the patched ROM

After Apply finishes, choose **Play it** to play the result in the browser. [Test an Apply result](test-patched-roms-browser.md#test-an-apply-result) explains what that test does and does not prove.

## Related

- [Apply multiple patches in order](apply-rom-patches.md#apply-multiple-patches-in-order): hacks that ship several patches.
- [Convert a patch to another format](convert-patch-format-browser.md): when another tool needs BPS or IPS.
- [Create a ROM patch](create-rom-patches.md): publish your own UPS.
- [UPS and other formats compared](../explanation/patch-formats.md#ups): what UPS records.
- [Apply patches with the CLI](cli-apply.md): the same work from a terminal.
- Other formats: [BPS](apply-bps-patch-browser.md), [IPS](apply-ips-patch-browser.md), [xdelta](apply-xdelta-patch-browser.md), and [PPF](apply-ppf-patch-browser.md). For the rest, see [how to patch a ROM](apply-rom-patches.md).
