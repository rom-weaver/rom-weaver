# Z3DS and ZCCI to CCI: decompress 3DS ROMs online

Decompress `.z3ds`, `.zcci`, `.zcxi`, `.zcia`, or `.z3dsx` files locally in your browser, without uploads. Each type keeps its own extension, such as `.zcci` to `.cci`.

<a id="extract-z3ds-files-in-the-browser"></a>

<a id="extract-z3ds-zcci-zcxi-zcia-and-z3dsx-files-to-3ds-cci-cxi-cia-or-3dsx-online"></a>

<!-- START doctoc -->
## Table of contents

- [Decompress the Nintendo 3DS file](#decompress-the-nintendo-3ds-file)
- [Check the extracted filename](#check-the-extracted-filename)
- [Check the result and storage](#check-the-result-and-storage)

<!-- END doctoc -->

## Decompress the Nintendo 3DS file

1. Open [Extract](https://rom-weaver.com/extract-files).
2. Add one `.z3ds`, `.zcci`, `.zcxi`, `.zcia`, or `.z3dsx` file to **Archive**, or choose it with **Choose a Z3DS file** on this page, or drop it here to open Extract with it.
3. Wait until the uncompressed file appears in **Files**.
4. Keep that file selected, then select **Download 1 file**.
5. Save the download before adding another compressed file.

Keep the page open until extraction and download finish. To stop extraction, use the cancel control on the progress bar.

If your compressed file is inside ZIP or 7z, you can add that archive instead. Extract also opens supported containers found inside it.

## Check the extracted filename

Use the filename shown in **Files**. A `.zcia` produces `.cia`, `.zcci` produces `.cci`, `.zcxi` produces `.cxi`, and `.z3dsx` produces `.3dsx`.

A `.z3ds` file can produce `.cci` when its contents identify a cartridge image. It does not always produce a `.3ds` filename.

A `.zcci` is a `.cci` cartridge image compressed with Z3DS. Decompressing it gives back the `.cci`. A cartridge `.3ds` dump is the same image as a `.cci`. To go from a cartridge `.3ds` to `.cci`, or back, rename the file. No conversion is needed.

Check the [Z3DS filename reference](../reference/formats.md#z3ds-filename-variants) for the complete mapping. Renaming `.zcia` to `.z3ds` does not convert CIA contents into a cartridge image.

## Check the result and storage

Open the extracted file in a compatible emulator or tool. Extraction removes compression; it does not decrypt the ROM or change its underlying format.

If you have the original uncompressed file, compare its checksum with the download through [Identify](identify-roms-browser.md).

Make sure the browser and download destination have enough free storage for the uncompressed file. Keep the compressed copy until you check the download.

To reverse this workflow, [compress a Nintendo 3DS ROM to Z3DS](convert-to-z3ds-browser.md). For other containers, use [Extract files](extract-files-browser.md).
