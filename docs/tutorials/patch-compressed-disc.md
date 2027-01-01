# Patch a compressed CHD disc in the browser

Apply two supplied patches to a compressed disc image (CHD), download a patched CHD, and verify its unpacked data.

You need only a browser and the three practice files below.

This small test disc holds test data, not a commercial game. It is not a playable game; this exercise checks the patching workflow.

<!-- START doctoc -->
## Table of contents

- [Step 1: download the practice files](#step-1-download-the-practice-files)
- [Step 2: add the compressed input and patches](#step-2-add-the-compressed-input-and-patches)
- [Step 3: set the patch order](#step-3-set-the-patch-order)
- [Step 4: download a compressed result](#step-4-download-a-compressed-result)
- [Step 5: verify the result](#step-5-verify-the-result)

<!-- END doctoc -->

## Step 1: download the practice files

Save these three files to your device:

- [practice-disc.chd](../samples/compressed-disc/practice-disc.chd): the compressed starting disc image.
- [01-first.bps](../samples/compressed-disc/01-first.bps): the first change.
- [02-second.bps](../samples/compressed-disc/02-second.bps): a second change that requires the first patch's result.

Keep the original CHD. Both patches edit the same 16-byte section of the disc's unpacked data (its BIN file), so patch order matters.

## Step 2: add the compressed input and patches

1. Open [Apply](https://rom-weaver.com/apply-rom-patches).
2. Add `practice-disc.chd` and both `.bps` files to **Inputs**.
3. Wait for reading and checksumming (digital fingerprint checks) to finish. If asked to choose a file from the CHD, select its `.bin` entry.

The patches run on the unpacked disc data file (BIN), not on the compressed CHD wrapper. The CHD also holds a CUE sheet (a text file listing the disc's tracks).

## Step 3: set the patch order

1. Put `01-first.bps` above `02-second.bps` in **Patches & Cheats**. Drag a numbered handle if needed.
2. Keep both patches switched on.
3. Confirm the first patch's **Applies to** menu shows **Original ROM (detected)**, or choose **Original ROM**.
4. Confirm the second patch's **Applies to** menu shows **Previous patch's result (detected)**, or choose **Previous patch's result**.
5. Confirm both patch cards pass their checks (no mismatch warning appears).

The first patch produces an updated BIN with SHA-1 `b94e0943f9d487bb1a8961dfdce4494bf83d2160`. The second patch expects that middle result. Applying `02-second.bps` directly to the original disc fails its starting-file check (source checksum). If `01-first.bps` shows a mismatch warning, open **Properties** on the ROM card and confirm the unpacked BIN's SHA-1 is `ba1af47af57aed5590c30358f4b7dc247cf26e94`.

## Step 4: download a compressed result

1. In **Apply**, type `practice-patched` as the output filename, without an extension.
2. Check that the format dropdown next to the filename box shows **.chd** (choose **.chd** if it shows another format).
3. Choose **Apply & download**, wait for it to finish, and save `practice-patched.chd`.

Keep the default compression settings. A compressed CHD file's checksum differs from the checksum of the BIN data inside it.

## Step 5: verify the result

1. Open [Checksum file](https://rom-weaver.com/file-checksum) and add `practice-patched.chd`. (**Auto extract** is on by default, so rom-weaver reads the files inside the CHD.)
2. If asked to choose a file from the CHD, select its `.bin` entry.
3. Wait for **Checksums** to finish, then paste `ebce631d802abe7c450e3f6cb658f9679701fdd6` into **Compare with an expected checksum** and check the verdict below the box.

The unpacked BIN is 32,768 bytes, and a matching SHA-1 proves both patches updated the disc data cleanly after decompression.

This verifies the patched disc data itself, not emulator compatibility or identical compressed bytes inside the CHD wrapper. Your original `practice-disc.chd` stays untouched for another run.

For your own discs, follow [Apply ROM patches](../how-to/apply-rom-patches.md). For GameCube and Wii compression, see [Convert ISO to RVZ](../how-to/convert-to-rvz-browser.md).
