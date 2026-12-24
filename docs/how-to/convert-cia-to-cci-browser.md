# CIA to CCI: convert 3DS files online

Convert a decrypted Nintendo 3DS `.cia` package to a `.cci` cartridge image in your browser, without uploads. The game's partitions are copied unchanged.

<!-- START doctoc -->
## Table of contents

- [Convert the CIA](#convert-the-cia)
- [Try it with a practice package](#try-it-with-a-practice-package)
- [If the conversion fails](#if-the-conversion-fails)
- [Check the result](#check-the-result)

<!-- END doctoc -->

## Convert the CIA

1. Open [Extract](https://rom-weaver.com/extract-files).
2. Add one `.cia` file to **Archive**, or choose it with **Choose a CIA file** on this page, or drop it here to open Extract with it.
3. Wait until the `.cci` file appears in **Files**.
4. Keep that file selected, then select **Download 1 file**.

[Convert](https://rom-weaver.com/convert-files) does the same when you pick **CCI** in **Output**.

Keep the page open until the conversion and the download finish. To stop the conversion, use the cancel control on the progress bar.

Renaming a `.cia` to `.cci` does not convert it. A `.cci` and a cartridge `.3ds` are the same format, so you can rename the result to `.3ds`.

If your file is a `.zcia`, [decompress it first](extract-z3ds-browser.md). If it is inside a ZIP or 7z, extract that archive first. Then add the `.cia` itself.

## Try it with a practice package

Save [practice-package.cia](../samples/practice-discs/practice-package.cia) and add it to Extract. This 17,216-byte file is synthetic, not a game. An emulator cannot start it.

Extract writes `practice-package.cci` at 18,944 bytes. Its SHA-1 in [Checksum file](https://rom-weaver.com/file-checksum) is `f3f6f2fef702ee2d9835ee8ecc563095bd4b670d`.

## If the conversion fails

| What you see | What to do |
| --- | --- |
| The file **is encrypted** | rom-weaver has no console keys. Decrypt the CIA with a tool that uses the keys from your own console, then convert the decrypted copy. |
| The file **is an update, downloadable content, or a system title** | These have no cartridge form. Install the CIA in your emulator or on your console instead. |
| The file is **cut short** | The file is incomplete. Compare its size with the source, then copy or download it again. |

## Check the result

Open the `.cci` in your emulator. Keep the `.cia` until you check it.

The new cartridge header is unsigned. The conversion was tested with synthetic packages, not with an emulator, a console, or a flash cart.

To make the result smaller, [compress it to ZCCI](convert-to-z3ds-browser.md). To convert in a terminal, use the [CLI archive guide](work-with-archives.md#convert-a-3ds-cia-to-cci). The [format reference](../reference/formats.md#cia-to-cci) lists what the new header holds.
