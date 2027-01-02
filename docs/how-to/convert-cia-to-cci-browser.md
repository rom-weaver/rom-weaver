# CIA to CCI: convert 3DS files online

Convert a decrypted Nintendo 3DS `.cia` package into a `.cci` cartridge image for emulators in your browser. Files stay on your device.

A `.cia` is an installable 3DS package, and a `.cci` is a cartridge image you can launch directly. ROM Weaver converts `.cia` to `.cci` only, not `.cci` to `.cia`.

<!-- START doctoc -->
## Table of contents

- [Convert the CIA](#convert-the-cia)
- [Try it with a practice package](#try-it-with-a-practice-package)
- [If the conversion fails](#if-the-conversion-fails)
- [Check the result](#check-the-result)

<!-- END doctoc -->

## Convert the CIA

1. Open [Convert](https://rom-weaver.com/convert-files).
2. Add one `.cia` file to **Inputs** (under **ROMs and files**). You can also drop it here, or use **Choose a CIA file** on this page.
3. In **Output**, keep **CCI**. Change the filename if you want (leave out the file extension).
4. Select **Convert & download** (or **Convert** on some mobile browsers).
5. The `.cci` file downloads when ready. If it did not auto-save, select the **Download again** (or **Download**) button shown with the filename.

The game data inside the package is copied unchanged. To shrink the `.cia` itself without turning it into a cartridge image, pick **.zcia** in **Output** instead.

Keep the page open until the conversion and download finish. To stop the conversion, select the cancel (**×**) button on the progress bar.

Renaming a `.cia` to `.cci` does not convert it. A `.cci` and a cartridge `.3ds` are the same format, so you can rename the `.cci` result to `.3ds` if your emulator expects `.3ds`.

If your file is a `.zcia`, [decompress it first](extract-z3ds-browser.md). If it is inside a `.zip` or `.7z`, extract that archive first, then add the `.cia` itself.

## Try it with a practice package

Save [practice-package.cia](../samples/practice-discs/practice-package.cia) and add it to Convert. This 17,216-byte file is a small test file, not a real game, so an emulator cannot start it.

Convert writes `practice-package.cci` at 18,944 bytes. Its SHA-1 checksum (digital fingerprint) in [Checksum file](https://rom-weaver.com/file-checksum) is `f3f6f2fef702ee2d9835ee8ecc563095bd4b670d`.

## If the conversion fails

| What you see | What to do |
| --- | --- |
| The file **is encrypted** | ROM Weaver has no console keys. Decrypt the `.cia` first using a tool with keys from your own 3DS console, then convert the decrypted copy. |
| The file **is an update, downloadable content, or a system title** | Only games, demos, and homebrew can become cartridge images. Install updates, DLC, or system titles in your emulator or on your console instead. |
| The file is **cut short** | The file is incomplete. Compare its size with the source, then copy or download it again. |

## Check the result

Open the `.cci` in your emulator. Keep the original `.cia` until you check the result.

If Convert warns that content **does not match its SHA-256**, the `.cia` may be damaged. Some decryption tools leave the old hash behind, so a working file can also show this warning.

The new cartridge header has no Nintendo signature (it is unsigned), so emulators can run it while real consoles or flash carts may reject it. Two converted homebrew packages start in Azahar 2127.1.1. Real consoles, flash carts, and commercial games with save data are untested.

To make the result smaller, [compress it to ZCCI](convert-to-z3ds-browser.md). To convert in a terminal, use the [CLI archive guide](work-with-archives.md#convert-a-3ds-cia-to-cci). The [format reference](../reference/formats.md#cia-to-cci) lists what the new header holds.
