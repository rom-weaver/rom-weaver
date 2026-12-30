# CIA to CCI: convert 3DS files online

Convert a decrypted Nintendo 3DS `.cia` to `.cci` in your browser. rom-weaver converts `.cia` to `.cci` only, not `.cci` to `.cia`. No uploads.

<!-- START doctoc -->
## Table of contents

- [Convert the CIA](#convert-the-cia)
- [Try it with a practice package](#try-it-with-a-practice-package)
- [If the conversion fails](#if-the-conversion-fails)
- [Check the result](#check-the-result)

<!-- END doctoc -->

## Convert the CIA

The game's partitions are copied unchanged.

1. Open [Convert](https://rom-weaver.com/convert-files).
2. Add one `.cia` file. You can also drop it here, or use **Choose a CIA file** on this page.
3. In **Output**, keep **CCI**. Change the filename if you want.
4. Select **Convert & download**.
5. The `.cci` file downloads when it is ready. If it did not save, select the **Download** button.

To store the `.cia` itself in a smaller file, pick **.zcia** instead. That does not make a cartridge image.

Keep the page open until the conversion and the download finish. To stop the conversion, use the cancel control on the progress bar.

Renaming a `.cia` to `.cci` does not convert it. A `.cci` and a cartridge `.3ds` are the same format. You can rename the result to `.3ds`.

If your file is a `.zcia`, [decompress it first](extract-z3ds-browser.md). If it is inside a ZIP or 7z, extract that archive first. Then add the `.cia` itself.

## Try it with a practice package

Save [practice-package.cia](../samples/practice-discs/practice-package.cia) and add it to Convert. This 17,216-byte file is synthetic, not a game. An emulator cannot start it.

Convert writes `practice-package.cci` at 18,944 bytes. Its SHA-1 in [Checksum file](https://rom-weaver.com/file-checksum) is `f3f6f2fef702ee2d9835ee8ecc563095bd4b670d`.

## If the conversion fails

| What you see | What to do |
| --- | --- |
| The file **is encrypted** | rom-weaver has no console keys. Decrypt the CIA with a tool that uses keys from your own console. Then convert the decrypted copy. |
| The file **is an update, downloadable content, or a system title** | These have no cartridge form. Install the CIA in your emulator or on your console instead. |
| The file is **cut short** | The file is incomplete. Compare its size with the source, then copy or download it again. |

## Check the result

Open the `.cci` in your emulator. Keep the `.cia` until you check it.

If Convert warns that content **does not match its SHA-256**, the CIA may be damaged. Some decryption tools keep the old hash, so a good file can also show this.

The new cartridge header is unsigned. Two converted homebrew packages start in Azahar 2127.1.1. The conversion is untested on a console or a flash cart. Real games with save data are also untested.

To make the result smaller, [compress it to ZCCI](convert-to-z3ds-browser.md). To convert in a terminal, use the [CLI archive guide](work-with-archives.md#convert-a-3ds-cia-to-cci). The [format reference](../reference/formats.md#cia-to-cci) lists what the new header holds.
