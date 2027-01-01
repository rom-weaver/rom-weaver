# How to patch a 3DS ROM online

Patch a Nintendo 3DS ROM online with ROM Weaver's [Apply](https://rom-weaver.com/apply-rom-patches) page. Apply unpacks a Z3DS file for you and can save the patched ROM compressed again.

Files stay on your device, and your original ROM is never changed.

<!-- START doctoc -->
## Table of contents

- [What do you need?](#what-do-you-need)
- [Patch the ROM](#patch-the-rom)
- [Check the ROM and patch](#check-the-rom-and-patch)
- [Test the patched ROM](#test-the-patched-rom)
- [Troubleshooting](#troubleshooting)
- [Related](#related)

<!-- END doctoc -->

## What do you need?

- The patch file, such as `.xdelta` (also named `.delta`, `.dat`, or `.vcdiff`), `.bps`, `.ips`, or `.ups`. [Patch formats](../reference/formats.md#patch-formats) lists every format Apply reads.
- Your own dump of the game the author names, with the same region and revision.
- The ROM as `.3ds`, `.cci`, `.z3ds`, or `.zcci`. A ZIP or 7z that holds it works as it is.

If your file is a `.cia` install package, convert it first with [CIA to CCI](convert-cia-to-cci-browser.md). A LayeredFS mod (a folder of replacement game files) is not a patch file, so Apply cannot use it.

## Patch the ROM

1. Open [Apply](https://rom-weaver.com/apply-rom-patches).
2. Drop the ROM and the patch into **Inputs**, or choose **Add files**.
3. Wait for **Reading** and **Checksumming** to finish.
4. Read the patch card's **Properties** line:
   - **Matches the ROM**: the patch verified your ROM.
   - **Ready, not checked**: the patch has no source check, so add the author's checksum under **Properties** (see below).
   - **This patch needs a different ROM**: fix the mismatch before applying.
5. In **Apply**, the format selector starts on **.zcci** (a compressed 3DS file). Pick **.3ds** or **.cci** (whichever matches your input file; `.z3ds` and `.zcci` inputs unpack to `.cci`) to keep an uncompressed file instead.
6. Choose **Apply & download** and save the result.

Compressed `.zcci` files require an emulator that supports Z3DS, such as Azahar (2123 or later). Older Citra builds need an uncompressed `.3ds` or `.cci` file.

<a id="check-the-rom-first"></a>

## Check the ROM and patch

Any patch (`.xdelta`, `.bps`, `.ips`, or `.ups`) fails or breaks the game if your ROM's encryption does not match what the patch author used. ROM Weaver does not decrypt or encrypt 3DS ROMs, so use the form the author names (most patches expect a decrypted ROM).

A checksum is a digital fingerprint of a file's exact contents (such as a CRC32, MD5, or SHA-1 code). Compressed files like `.zcci`, `.z3ds`, `.zip`, and `.7z` change those bytes, so their checksums never match the `.3ds` or `.cci` ROM inside them.

If **Properties** shows **Ready, not checked**, open **Properties** on the patch card, pick the checksum type from **Add** beside **Input**, and paste the author's value. Apply compares it against the unpacked ROM automatically.

Not sure whether your ROM is decrypted or encrypted? Compare its checksum with the author's value under **Properties**, or load it in [ROM Emulator](https://rom-weaver.com/rom-emulator), which warns if a 3DS cartridge image is still encrypted. On a mismatch, [Fix a source ROM checksum mismatch](fix-checksum-errors.md) lists the causes.

## Test the patched ROM

After Apply finishes, select **Play it** to test the result in the browser Emulator. Nintendo 3DS in the browser Emulator is in Beta and requires a decrypted `.3ds`, `.cci`, or `.zcci` file. Tap or click the lower picture to use the touch screen. [Check platform support](test-roms-in-browser.md#check-platform-support) covers browser Emulator limits.

## Troubleshooting

| What you see | What to do |
| --- | --- |
| **This patch needs a different ROM.** | Check that the ROM has the exact region, revision, and encryption state (usually decrypted) the author names. See [Fix a source ROM checksum mismatch](fix-checksum-errors.md). |
| **Ready, not checked** on an IPS or xdelta patch | The patch carries no usable source check. Open **Properties** on the patch card, pick the checksum type from **Add** beside **Input**, and paste the author's value. |
| You only have a `.cia` file | Convert a decrypted `.cia` to `.cci` first with [CIA to CCI](convert-cia-to-cci-browser.md). |
| Your emulator cannot open `.zcci` | Pick **.3ds** or **.cci** in **Apply**, or extract the `.zcci` with [Extract Z3DS files](extract-z3ds-browser.md). |
| The browser Emulator warns the game is encrypted | ROM Weaver cannot decrypt 3DS ROMs. Decrypt the ROM with a tool using keys from your own console, then patch the decrypted copy. |
| **Apply & download** is disabled | Wait for checksumming to finish and resolve the warning beside the button. |

## Related

- [Play Nintendo 3DS ROMs online](play-3ds-roms-browser.md): run a patched decrypted 3DS ROM in the browser Emulator.
- [CIA to CCI](convert-cia-to-cci-browser.md): convert a decrypted `.cia` install package before patching.
- [Compress 3DS ROMs to Z3DS](convert-to-z3ds-browser.md): compress a ROM without patching it.
- [Extract Z3DS files](extract-z3ds-browser.md): unpack a Z3DS file for another tool.
- [Apply an xdelta patch](apply-xdelta-patch-browser.md): what an xdelta patch checks.
- [Apply patches with the CLI](cli-apply.md): the same work from a terminal.
