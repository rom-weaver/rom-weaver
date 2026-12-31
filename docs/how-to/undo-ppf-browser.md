# Undo a PPF patch in the browser

Use PPF Undo with the patched ROM and the exact PPF3 patch that changed it. The patch must be a PPF3 file saved with undo information.

This tool cannot undo other patch formats or restore original files if that undo info was left out.

<!-- START doctoc -->
## Table of contents

- [Restore the saved bytes](#restore-the-saved-bytes)
- [Check the restored copy](#check-the-restored-copy)

<!-- END doctoc -->

## Restore the saved bytes

1. Open [PPF Undo](https://rom-weaver.com/ppf-undo).
2. Add the patched ROM and the original `.ppf` patch. You can add archives containing either or both.
3. If an archive holds more than one ROM or patch, choose the ones to use. Check the **Patched ROM** and **PPF patch** cards and any warnings about skipped files.
4. Keep or change the output filename (rom-weaver adds `-restored` so your original stays untouched). Choose its format in **Restore**, and open **Options** to adjust compression.
5. Select **Restore original ROM** and wait for the result.
6. The restored file downloads when it is ready. If it did not save, select **Download again** (or the download button showing the restored filename).

![PPF Undo with a restored 16-byte ROM ready to download](../screenshots/ppf-undo-restored.webp)

If an input is invalid, replace it before restoring. If the patch lacks undo data, use your clean backup. The tool cannot recover changes from other patches applied afterward.

## Check the restored copy

To verify the restored copy, paste the original checksum into **Compare with an expected checksum** in [Checksum file](https://rom-weaver.com/file-checksum), or look it up in [Identify](https://rom-weaver.com/identify-rom). Test the copy before replacing any file.

For the terminal command, see [`patch undo`](../reference/cli.md#undo-a-ppf3-patch). [PPF background](../explanation/patch-formats.md#ppf) explains the format.
