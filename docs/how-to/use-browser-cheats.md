# Use cheats in the browser

Bake supported cheat codes directly into a ROM file with [Apply cheat codes](https://rom-weaver.com/apply-cheats) for real hardware or any emulator.

The cheats stay active without turning them on each time. To toggle temporary cheats while playing without changing the ROM, use the Emulator's **Cheats** menu instead.

The same cheat picker is available in Apply and Create. Identify lets you inspect known codes without changing a ROM.

<!-- START doctoc -->
## Table of contents

- [Use cheats while you play](#use-cheats-while-you-play)
- [Add cheats to a ROM](#add-cheats-to-a-rom)
- [Add a code manually](#add-a-code-manually)
- [Save a ROM cheat as a patch](#save-a-rom-cheat-as-a-patch)
- [Create a patch from cheat codes](#create-a-patch-from-cheat-codes)
- [Inspect cheats without changing a ROM](#inspect-cheats-without-changing-a-rom)
- [Use the database offline](#use-the-database-offline)

<!-- END doctoc -->

## Use cheats while you play

The player can switch cheats on in a running game without changing the ROM.

1. [Load a ROM in the player](test-roms-in-browser.md#load-a-rom).
2. Select **Cheats** on the player's bar.
3. Under **Cheat database**, choose the game if the player asks.
4. Search the list and select the cheats you want.

To enter your own code, fill in **Name** and **Code**, then select **Add cheat**. The pencil button on a cheat changes it.

The player keeps your cheats for each ROM by its SHA-1. It also keeps the game you picked by hand. Some codes need the game to restart before they take effect or stop.

For SNES and Genesis games, the player does not list database codes longer than 255 characters. These cores cannot hold them.

## Add cheats to a ROM

To try a sample walkthrough first, follow the [guided Apply cheats tour](https://rom-weaver.com/apply-rom-patches?guide=apply-cheats).

<figure class="docs-screenshot">
  <picture>
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/cheat-apply-cheats-mobile-light.avif" width="390" height="844">
    <source type="image/avif" srcset="../screenshots/cheat-apply-cheats-desktop-dark.avif" width="1164" height="900">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/cheat-apply-cheats-mobile-light.webp" width="390" height="844">
    <img src="../screenshots/cheat-apply-cheats-desktop-dark.webp" alt="Shared cheat picker with two practice codes and manual entry" width="1164" height="900" loading="lazy" decoding="async">
  </picture>
  <figcaption>The shared picker lists practice codes for the supplied ROM.</figcaption>
</figure>

1. Open [Apply cheat codes](https://rom-weaver.com/apply-cheats) and add the original ROM.
2. In **Patches & Cheats**, select **Add cheats**.
3. Choose the system and game if the dialog asks.
4. Search the list and add the cheats you want.
5. Close the dialog and check the selected cheats in the patch order.
6. Move each cheat before or after the patches that it must use.
7. Choose **Apply & download** and save the output ROM.

Check the game and revision yourself when the database only matches a title. A title match does not guarantee an exact ROM match.

Unsupported codes show a reason and cannot be selected. If two cheats try to change the same spot in the ROM, ROM Weaver reports a conflict; turn one off before applying instead of assuming the last code wins.

Use each card's checkbox to turn a cheat or patch off without removing it. Patch and cheat order both affect the result.

<figure class="docs-screenshot">
  <picture data-docs-screenshot-theme="light">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/cheat-step-mobile-light.avif" width="1170" height="1862">
    <source type="image/avif" srcset="../screenshots/cheat-step-desktop-light.avif" width="1770" height="1067">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/cheat-step-mobile-light.webp" width="1170" height="1862">
    <img src="../screenshots/cheat-step-desktop-light.webp" alt="Two sample patches followed by a manual ROM cheat in the same ordered list in the light theme" width="1770" height="1067" loading="lazy" decoding="async">
  </picture>
  <picture data-docs-screenshot-theme="dark">
    <source media="(max-width: 520px)" type="image/avif" srcset="../screenshots/cheat-step-mobile-dark.avif" width="1170" height="1862">
    <source type="image/avif" srcset="../screenshots/cheat-step-desktop-dark.avif" width="1770" height="1067">
    <source media="(max-width: 520px)" type="image/webp" srcset="../screenshots/cheat-step-mobile-dark.webp" width="1170" height="1862">
    <img src="../screenshots/cheat-step-desktop-dark.webp" alt="Two sample patches followed by a manual ROM cheat in the same ordered list in the dark theme" width="1770" height="1067" loading="lazy" decoding="async">
  </picture>
  <figcaption>Cheats occupy numbered steps beside patches. This homebrew example demonstrates the controls, not a recommended gameplay code.</figcaption>
</figure>

## Add a code manually

1. Open **Add cheats**, then **Add code manually**.
2. Enter the code and an optional description.
3. Keep automatic system and code-type detection, or select an override.
4. Select **Check code**, then read the detected system, code type, and whether it says **Written into the ROM** (or why it cannot be).
5. Select **Add this cheat** when the result matches your game.

Select **Pro Action Rocky** explicitly for an eight-digit NES code. For a GBA code, pick the exact GameShark or Action Replay version—only pick a `raw` option if the code is already unencrypted (decrypted), and keep all lines of a multi-line GBA code together.

Codes with unfinished `?` or `X` placeholders cannot be added (though `XX` at the end of a Gold Finger code is valid padding). Codes that need live game memory while a game runs—such as infinite-health codes—cannot be baked into a ROM file; use the Emulator's **Cheats** menu for those instead.

## Save a ROM cheat as a patch

1. Add a supported cheat to the patch order.
2. Open that card's download menu and select **Save as patch**.
3. Save the downloaded patch file.

The status names the output file. The [cheat reference](../reference/cheat-database.md#patch-export) lists the automatic export format limits.

## Create a patch from cheat codes

The [guided Create cheats tour](https://rom-weaver.com/create-rom-patch?guide=create-cheats) makes a patch from a working code and the supplied homebrew ROM.

Open [Create a patch from cheat codes](https://rom-weaver.com/create-rom-cheat-patch), which starts in **Patches & cheats**, then follow [combined patch creation](create-rom-patches.md#build-from-patches-and-cheats). It uses Apply's cheat picker and supports patches alongside cheats.

## Inspect cheats without changing a ROM

1. Add a ROM or archive on **Identify**.
2. Select **View cheats** on the matching result or expected-ROM candidate.
3. Search the matched game's known codes.
4. Open **Code details** to inspect the original database fields and import warnings.

Identify shows inspection data only. It can list checksum-only and archive candidates without claiming that a code is compatible with the selected bytes. Use [Apply cheat codes](https://rom-weaver.com/apply-cheats) or [Create a patch from cheat codes](https://rom-weaver.com/create-rom-cheat-patch) to classify and use a code.

<figure class="docs-screenshot">
  <img src="../screenshots/cheat-identify-mobile-dark.webp" alt="Identify showing original cheat database fields without add controls" width="390" height="844" loading="lazy" decoding="async">
  <figcaption>Identify shows database evidence without changing a ROM.</figcaption>
</figure>

## Use the database offline

Follow [Prepare for offline use](browser-settings.md#prepare-for-offline-use). Wait for the built-in identify and cheat databases to finish installing before you disconnect.

For the baking model, see [ROM cheats](../explanation/rom-cheats.md). For exact system and matching limits, see the [cheat reference](../reference/cheat-database.md).
