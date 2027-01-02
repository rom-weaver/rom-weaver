# Test a patched ROM in your browser

Open a patched ROM in the browser emulator before you download it. Or have ROM Weaver check that the game still starts after patching.

<!-- START doctoc -->
## Table of contents

- [Test an Apply result](#test-an-apply-result)
- [Check that an Apply result boots](#check-that-an-apply-result-boots)
- [Test with your save or music pack](#test-with-your-save-or-music-pack)
- [Check that you have the right ROM](#check-that-you-have-the-right-rom)
- [Related](#related)

<!-- END doctoc -->

## Test an Apply result

1. Load your ROM and patches on the [Apply Patches page](https://rom-weaver.com/apply-rom-patches).
2. Under **Options**, keep **Open the Emulator after patching** on **With a button** (or choose **Automatically**), then apply the patches.
3. Select **Play it** after Apply finishes. If the button is disabled because the platform cannot be tested, use another emulator or the target hardware.
4. Play far enough to exercise the patched content.
5. Return to Apply and download the result if you have not downloaded it.

The **Open the Emulator after patching** option can open the Emulator automatically or hide its button. Apply skips automatic testing for unsupported platforms. The disabled button names the unsupported platform.

Use **Download after patching** to choose whether Apply downloads the result automatically.

An emulator test does not prove that every part of a patch works. Keep the clean original and test important paths on the target hardware when possible.

## Check that an Apply result boots

1. On the [Apply Patches page](https://rom-weaver.com/apply-rom-patches), open **Options** and select **Verify boot after Apply**.
2. Apply the patches.
3. Read the result under the Emulator button.

| Result | Meaning |
| --- | --- |
| **Boots** | The game drew a picture. |
| **Blank or crashed** | The game drew only a flat screen until the time ran out, or the emulator could not start it. For GameCube, the Dolphin core's own failure message appears under the result. |
| **Timed out** | The check got no frame to judge in time. The limit is 15 seconds: 45 for GameCube, 90 for PlayStation 2 and Nintendo 3DS. Time that the page is hidden does not count. |

The check starts the result in a hidden emulator and looks at its frames. It does not play sound or change your saves. For **Blank or crashed** or **Timed out**, open the result in the Emulator to look at it yourself.

If you select the option under an Apply result that is already finished, the check runs on that result.

The option is off by default. To keep it on for later sessions, select **Verify boot after Apply** in **Settings**. A change in Settings applies from the next Apply. Platforms that the Emulator cannot start show no result. [Emulator support](../reference/emulator-support.md) lists every supported and unsupported platform.

## Test with your save or music pack

- To carry on from the original game's progress, [start the hack with its save](emulator-saves-browser.md#start-a-hack-with-the-original-games-save).
- For a Super Nintendo hack with CD-quality music, [add its MSU-1 pack](test-roms-in-browser.md#play-with-an-msu-1-audio-pack).

## Check that you have the right ROM

To verify the exact file a patch requires, use [Checksum](checksum-roms-browser.md) to compare its hash with the author's expected value, or [Identify](identify-roms-browser.md) to look up a known game, region, and revision. Playing a game successfully does not verify its checksum.

## Related

- [Patch a ROM](apply-rom-patches.md): every step before the test.
- [Fix a checksum mismatch](fix-checksum-errors.md): when a patch needs a different ROM.
- [Play a game in the browser](test-roms-in-browser.md): loading, controls, and settings.
- [Test ROMs from the CLI](test-roms-cli.md): the same check from a terminal.
