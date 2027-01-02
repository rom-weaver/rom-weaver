# Fix a source ROM checksum mismatch

Fix `Source ROM checksum mismatch` (RomPatcher.js) or `target window checksum mismatch` (xdelta). Look up the expected CRC32, version, or header.

This error means your ROM is not the exact version the patch expects—for example, v1.0 instead of v1.1 (such as Pokémon FireRed), or a file with an extra copier header (512 bytes added by old cartridge dumpers).

Find the cause, then pick the right ROM. **Patch it anyway** skips the check; it does not repair the ROM.

<a id="fix-a-rom-checksum-mismatch-in-the-browser"></a>

<a id="fix-source-rom-checksum-mismatch-rompatcherjs"></a>

<!-- START doctoc -->
## Table of contents

- [What does the warning mean?](#what-does-the-warning-mean)
- [Find the ROM the patch expects](#find-the-rom-the-patch-expects)
- [Which warnings can you ignore?](#which-warnings-can-you-ignore)
- [Check these causes in order](#check-these-causes-in-order)
- [Wrong region or revision](#wrong-region-or-revision)
- [Wrong file inside an archive](#wrong-file-inside-an-archive)
- [Cartridge header differences](#cartridge-header-differences)
- [Nintendo 64 byte order](#nintendo-64-byte-order)
- [Wrong patch order](#wrong-patch-order)
- [Already modified files](#already-modified-files)

<!-- END doctoc -->

## What does the warning mean?

Apply reports it as **This patch needs a different ROM**. It names the ROM the patch needs when its database lists it. Other patchers word it differently: RomPatcher.js shows `Source ROM checksum mismatch`, and xdelta3 shows `target window checksum mismatch`. Each usually means the wrong starting file.

Your ROM's contents do not match what the patch expects. Make sure you compare the same checksum type (such as CRC32, MD5, or SHA-1) in [Checksum file](https://rom-weaver.com/file-checksum). BPS and UPS patches carry checks inside them; for IPS, use the author's notes. [Checksums versus filenames](../explanation/how-patching-works.md#what-a-checksum-proves-and-what-a-filename-does-not) explains why.

## Find the ROM the patch expects

A BPS or UPS patch records the CRC32 of the ROM it was made from. Look that value up to learn which release you need.

1. Open [Apply](https://rom-weaver.com/apply-rom-patches) and add your ROM and the patch.
2. Open **Properties** on the ROM card, or **Input** under **Properties** on the patch card. Compare the **Expected** CRC32 with your ROM's **Computed** CRC32.
3. Open a fresh [Identify page](https://rom-weaver.com/identify-rom).
4. Select **Search by checksum or game name**, paste the expected CRC32, then select the release.
5. Return to [Apply](https://rom-weaver.com/apply-rom-patches), tap **Choose another ROM** on the patch card, and pick your own copy of that release. It replaces the wrong ROM.

For example, Identify names CRC32 `DD88761C` as `Pokemon - Fire Red Version (U) (V1.0) [!]`. It names `84EE4776` as `Pokemon - Fire Red Version (U) (V1.1) [!]`. A patch made from one fails on the other.

For IPS, xdelta, and other formats, take the expected checksum from the author's notes. [Search ROM checksums](search-rom-checksums-browser.md) covers lookup by CRC32, MD5, or SHA-1.

<a id="which-messages-are-strict"></a>

## Which warnings can you ignore?

Open **Properties** on the ROM and patch cards. You can ignore a filename mismatch if the file size and checksums match. A size or checksum mismatch means the file itself is different.

Apply stops on a mismatch while **Only patch ROMs whose checksum matches** is on in **Settings** (it is on by default). To patch once anyway, select **Patch it anyway** on the card and confirm. Turn on **Always patch anyway, for every patch. You can change this in Settings.** in that dialog to turn the setting off.

## Check these causes in order

1. Confirm the author's notes: region, revision, whether a copier header is needed, checksum type (CRC32, MD5, or SHA-1), disc format, and patch order.
2. Start with a clean, unmodified copy of the game. Use [Identify](https://rom-weaver.com/identify-rom) if you are not sure which version you have.
3. Compare the checksum of the ROM or disc track inside a `.zip`, `.rvz`, or `.chd`, not the archive file itself.
4. Check each cause below in order, changing one thing at a time.

## Wrong region or revision

Use the documented release. Similar filenames or title screens cannot prove identical bytes across regions or revisions.

## Wrong file inside an archive

Switch to **Detailed**, then open **Files** on the ROM card to see which file inside your archive was picked. To choose a different ROM or track (not simply the largest `.bin`), remove and re-add the archive and pick the right entry when prompted. Keep `.cue` or `.gdi` sheets together with all their track files.

## Cartridge header differences

A copier header (an extra 512 bytes added at the start by old cartridge backup devices) shifts every byte position and changes the checksum. Keep the automatic choice in **ROM header** on the patch card unless the author says otherwise. Use **Output Header** under **Apply** → **Options** to control whether the downloaded ROM keeps or removes that header. Input handling and output headers are separate choices.

## Nintendo 64 byte order

`.z64`, `.v64`, and `.n64` files commonly use different byte orders (ways N64 dumpers arrange the same game data). Automatic handling tries the byte order that matches the checksum and restores your input's order when saving. A file extension alone does not prove its byte order.

## Wrong patch order

The first patch may pass while the next fails. Then check **Applies to** and **Properties** on each patch. A dependent patch must follow the result it expects; **Original ROM** reads the clean source. Restore the author's order and required switches. Use only tested optional combinations.

## Already modified files

Return to an unmodified copy of the game unless the author says to patch on top of an earlier patch. Already-patched files, trainer-modified dumps, trimmed files (with empty padding removed), or edited copies can still boot even though their bytes differ. If needed, dump your game copy again.

Once checks match, return to [Apply](https://rom-weaver.com/apply-rom-patches). See [why forcing a mismatch is risky](../explanation/how-patching-works.md#why-forcing-past-a-mismatch-is-risky) or [CLI validation](cli-apply.md#check-patches-without-writing-anything) for further diagnostics.
