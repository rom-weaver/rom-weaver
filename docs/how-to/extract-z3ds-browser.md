# Z3DS or ZCCI to CCI: decompress 3DS ROMs online

Turn compressed 3DS files (`.z3ds`, `.zcci`, `.zcxi`, `.zcia`, `.z3dsx`) back into regular uncompressed files in your browser, or [convert a decrypted `.cia` to `.cci`](convert-cia-to-cci-browser.md). Files stay on your device.

Tip: for cartridge games, `.3ds` and `.cci` are the same format, so you can rename one to the other.

<a id="extract-z3ds-files-in-the-browser"></a>

<a id="extract-z3ds-zcci-zcxi-zcia-and-z3dsx-files-to-3ds-cci-cxi-cia-or-3dsx-online"></a>

<!-- START doctoc -->
## Table of contents

- [Decompress the Nintendo 3DS file](#decompress-the-nintendo-3ds-file)
- [Try it with a practice cartridge](#try-it-with-a-practice-cartridge)
- [Check the extracted filename](#check-the-extracted-filename)
- [If the conversion fails](#if-the-conversion-fails)
- [Check the result and storage](#check-the-result-and-storage)

<!-- END doctoc -->

## Decompress the Nintendo 3DS file

1. Open [Extract](https://rom-weaver.com/extract-files).
2. Add one `.z3ds`, `.zcci`, `.zcxi`, `.zcia`, or `.z3dsx` file to **Archive**. You can also use **Choose a Z3DS file** on this page, or drop it here to open Extract with it.
3. Wait until the uncompressed file appears in **Files**.
4. Keep that file checked, then select **Download 1 file**.
5. Save the download before adding another compressed file.

Keep the page open until extraction and download finish. To stop extraction, select the cancel (**×**) button on the progress bar.

If your compressed file is inside a `.zip` or `.7z` archive, you can add that archive instead. Extract also opens supported compressed files found inside it.

<figure class="docs-screenshot">
  <picture data-docs-screenshot-theme="light">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/extract-z3ds-mobile-light.avif" width="1170" height="1223">
    <source type="image/avif" srcset="../screenshots/extract-z3ds-desktop-light.avif" width="1770" height="924">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/extract-z3ds-mobile-light.webp" width="1170" height="1223">
    <img src="../screenshots/extract-z3ds-desktop-light.webp" alt="Extract with a practice ZCCI and the CCI it contains in the light theme" width="1770" height="924" loading="lazy" decoding="async">
  </picture>
  <picture data-docs-screenshot-theme="dark">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/extract-z3ds-mobile-dark.avif" width="1170" height="1223">
    <source type="image/avif" srcset="../screenshots/extract-z3ds-desktop-dark.avif" width="1770" height="924">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/extract-z3ds-mobile-dark.webp" width="1170" height="1223">
    <img src="../screenshots/extract-z3ds-desktop-dark.webp" alt="Extract with a practice ZCCI and the CCI it contains in the dark theme" width="1770" height="924" loading="lazy" decoding="async">
  </picture>
  <figcaption>The practice ZCCI and its extracted CCI.</figcaption>
</figure>

## Try it with a practice cartridge

Save [practice-cartridge.zcci](../samples/practice-discs/practice-cartridge.zcci) and add it to Extract. This 484-byte file is a small test cartridge image, not a real game, so an emulator cannot start it.

Extract writes `practice-cartridge.cci` at 1,048,576 bytes. Its SHA-1 checksum (digital fingerprint) in [Checksum file](https://rom-weaver.com/file-checksum) is `71a452b2343241da261b0efb08603f1a9b1e3c1c`.

## Check the extracted filename

Use the filename shown in **Files**. A `.zcia` produces `.cia`, `.zcci` produces `.cci`, `.zcxi` produces `.cxi`, and `.z3dsx` produces `.3dsx`.

A `.z3ds` file produces `.cci` when its contents are a cartridge image, rather than always ending in `.3ds`. A `.zcci` is a compressed `.cci` cartridge image, so decompressing it gives back `.cci`.

Check the [Z3DS filename reference](../reference/formats.md#z3ds-filename-variants) for the full list. Renaming `.zcia` to `.z3ds` does not turn a CIA package into a cartridge image; to do that, [convert the CIA to CCI](convert-cia-to-cci-browser.md).

## If the conversion fails

| What you see | What to do |
| --- | --- |
| **is not an archive or disc image that Extract can open** | The file is not Z3DS data inside, whatever its name says. Get the original compressed file again. |
| Extraction stops with an error | The file is incomplete or damaged. Compare its size or checksum with the source, then copy or download it again. |
| The emulator rejects the extracted file | Decompressing only unwraps Z3DS compression. If the game was dumped encrypted from a 3DS without being decrypted first, most emulators still will not run it. |

## Check the result and storage

Open the extracted file in a compatible emulator or tool. Decompressing only removes Z3DS compression; it does not decrypt an encrypted ROM or change its game format.

If you have the original uncompressed file's checksum, check your download in [Checksum file](https://rom-weaver.com/file-checksum) and paste the expected value into **Compare with an expected checksum**.

Make sure your browser and download folder have enough free space for the uncompressed file. Keep the compressed copy until you check the download.

You do not need to decompress a file before patching it. [Patch the 3DS ROM](patch-3ds-roms-browser.md) as it is.

To reverse this workflow, [compress a Nintendo 3DS ROM to Z3DS](convert-to-z3ds-browser.md). For other containers, use [Extract files](extract-files-browser.md).
