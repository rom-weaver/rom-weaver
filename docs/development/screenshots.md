# Screenshots and sample assets

Documentation images show real app controls with homebrew samples or a generated save. The committed files live in `docs/screenshots/`.

<!-- START doctoc -->
## Table of contents

- [Screenshot inventory](#screenshot-inventory)
  - [Captured by hand](#captured-by-hand)
- [Apply patches](#apply-patches)
  - [Ordered patch stack](#ordered-patch-stack)
  - [Apply output](#apply-output)
- [Create a patch](#create-a-patch)
  - [Original and Modified](#original-and-modified)
  - [Patch output](#patch-output)
- [Create a weave](#create-a-weave)
- [Sample ROMs](#sample-roms)
- [Regenerate the captures](#regenerate-the-captures)
- [Refresh the README video](#refresh-the-readme-video)

<!-- END doctoc -->

## Screenshot inventory

| Subject | Owning guide | What the image explains |
| --- | --- | --- |
| `apply-page` | [README](../../README.md#screenshots) | The whole first Apply screen with two ordered patches |
| `apply-patches` | [Apply patches](../how-to/apply-rom-patches.md#read-the-rom-and-patch-cards) | Patch order, input basis, and checks |
| `apply-output` | [Apply output](../how-to/apply-rom-patches.md#choose-the-output-and-apply) | File name, container, and download action |
| `create-inputs` | [Create a patch](../how-to/create-rom-patches.md) | Original and Modified inputs |
| `create-output` | [Create output](../how-to/create-rom-patches.md) | Patch format and output controls |
| `bundle-output` | [README](../../README.md#screenshots) | ROM inclusion and the separate sharing action |
| `identify-checks` | [Identify a ROM](../how-to/identify-roms-browser.md) | An unknown homebrew ROM with usable checksums |
| `cheat-step` | [Use cheats](../how-to/use-browser-cheats.md) | A manual ROM-write step in the patch order |
| `save-editor` | [Edit a save](../how-to/edit-game-saves.md) | Filtered fields and a checked edit preview |
| `test-player` | [Play and test a ROM](../how-to/test-roms-in-browser.md) | The homebrew player and its ROM fingerprint |
| `patch-bps` | [Apply a BPS patch](../how-to/apply-bps-patch-browser.md) | A BPS patch whose checks match |
| `patch-ips` | [Apply an IPS patch](../how-to/apply-ips-patch-browser.md) | An IPS patch with nothing to compare |
| `patch-ups` | [Apply a UPS patch](../how-to/apply-ups-patch-browser.md) | A UPS patch whose checks match |
| `patch-xdelta` | [Apply an xdelta patch](../how-to/apply-xdelta-patch-browser.md) | An xdelta patch after its checks |
| `compress-chd` | [Convert to CHD](../how-to/convert-to-chd-browser.md) | A cue sheet and track with CHD selected |
| `compress-rvz` | [Convert to RVZ](../how-to/convert-to-rvz-browser.md) | A GameCube ISO with RVZ selected |
| `compress-z3ds` | [Convert to Z3DS](../how-to/convert-to-z3ds-browser.md) | A cartridge image with Z3DS selected |
| `extract-chd` | [Extract a CHD](../how-to/extract-chd-browser.md) | A CHD and its disc files |
| `extract-rvz` | [Convert RVZ to ISO](../how-to/convert-rvz-to-iso-browser.md) | An RVZ and its ISO |
| `extract-z3ds` | [Extract Z3DS](../how-to/extract-z3ds-browser.md) | A ZCCI and its CCI |

Each subject in this table has desktop and mobile captures in light and dark themes. AVIF is the preferred image format; WebP is the fallback. These are delivery variants, not duplicate examples.

The webapp build deploys only screenshots a docs page shows. Images only the README uses stay in the repository. A release that recaptures them adds nothing to the offline copy.

The manual cheat capture demonstrates the controls, not a useful cheat for the homebrew ROM. The save capture changes a generated Zelda save; it includes no game ROM.

The extract captures use the practice files in `docs/samples/`. The patch captures use the practice patches there, with a `hello-world.nes` ROM from [first-sample-assets.mjs](../../packages/rom-weaver-webapp/scripts/first-sample-assets.mjs). The compress captures use the uncompressed originals, which [practice-files.mjs](../../packages/rom-weaver-webapp/scripts/practice-files.mjs) generates. They hold a header and a byte pattern, not a game.

### Captured by hand

The capture script does not know these images and leaves them stale. When their controls change, replace the files yourself, then run the [size sync](#regenerate-the-captures).

| Image | Used by |
| --- | --- |
| `cheat-apply-cheats-*`, `cheat-identify-*` | [Use cheats](../how-to/use-browser-cheats.md) |
| `cheat-create-cheats-*` | [README](../../README.md#screenshots) |
| `checksum-desktop-light`, `checksum-mobile-dark`, `checksum-initial-light` | [Calculate checksums](../how-to/checksum-roms-browser.md) |
| `checksum-home-light` | [README](../../README.md#screenshots) |
| `compress-select-files-*` | [Convert ROMs](../how-to/convert-roms-browser.md) |
| `ppf-undo-restored` | [Undo a PPF patch](../how-to/undo-ppf-browser.md) |
| `pbp-*` | [PBP verification](emulator-pbp-verification.md) |

## Apply patches

### Ordered patch stack

The [Apply guide](../how-to/apply-rom-patches.md#read-the-rom-and-patch-cards) owns the patch-stack images.

### Apply output

The [output section](../how-to/apply-rom-patches.md#choose-the-output-and-apply) owns the output images. Conversion uses the same controls, so its guide links here.

## Create a patch

### Original and Modified

The [Create guide](../how-to/create-rom-patches.md) owns both input and output captures.

### Patch output

The output capture shows format selection. It does not show a second workflow.

<a id="create-a-bundle"></a>

## Create a weave

The [weave guide](../how-to/create-bundles.md#turn-on-bundle-output-and-download-it) has no images; the README shows the sharing-control captures.

## Sample ROMs

The three `first-sample-*.webp` images show `HELLO WORLD`, `ROM WORLD`, and `ROM WEAVER`. The [first-patch tutorial](../tutorials/first-patch.md) uses the before-and-after pair.

The app generates its homebrew ROMs and sample archives from [first-sample-assets.mjs](../../packages/rom-weaver-webapp/scripts/first-sample-assets.mjs). Tours, tests, and captures use these same bytes.

## Regenerate the captures

Build and serve the production webapp as described in [Development](development.md). From the repository root, set the preview URL:

```sh
export ROM_WEAVER_SCREENSHOT_BASE_URL=https://192.168.1.10:45443/
```

Replace the example address and port with your preview server's address and port. Then capture all subjects:

```sh
npm --prefix packages/rom-weaver-webapp run capture:screenshots
```

To capture one subject, set its inventory name first:

```sh
export ROM_WEAVER_SCREENSHOT_CASE=save-editor
```

Clear that filter before the next full capture:

```sh
unset ROM_WEAVER_SCREENSHOT_CASE
```

The capture script waits for the displayed result and crops the relevant controls. `apply-page` instead keeps the whole first screen, dock included. Desktop uses 2x resolution; mobile uses 3x. Playback is muted.

The crop hides the floating navigation dock so it cannot cover tool controls. ImageMagick crops images and encodes WebP; the bundled WebAssembly encoder creates AVIF.

Keep image paths relative to the Markdown page. The documentation renderer rewrites Markdown images and HTML picture sources for the published site.

After a full capture, the script rewrites each image's `width` and `height` in `README.md` and `docs/` to its measured pixel size. Run `node packages/rom-weaver-webapp/scripts/sync-docs-screenshot-sizes.mjs` after replacing images by hand. Keep alt text and captions specific to the state shown.

The build checks that each subject has every required format, viewport, and theme variant, and that its owning guide references them.

## Refresh the README video

Start the production preview server, then run:

```bash
npm --prefix packages/rom-weaver-webapp run capture:video
```

Install FFmpeg and `bsdtar` first (`ffmpeg` and `libarchive-tools` on Ubuntu). Set `ROM_WEAVER_VIDEO_BASE_URL` when the preview uses a different address. Set `ROM_WEAVER_FFMPEG` when FFmpeg is outside your executable search path. The default preview address is `https://localhost:4173/`.

The capture imports the bundled test archive, applies both patches, and selects 7z. It then opens the result in the Emulator. It waits for the game to start, then returns to Apply. It ends by downloading the archive, then verifies its ROM bytes.

The MP4 uses H.264, 30 fps, and 1200 × 900 pixels. Output and capture evidence live under `.cache/agents/scratch/release-video/`.

Release dispatch captures this video alongside screenshots on the release PR. It uploads the validated MP4 and replaces the README's `apply-video` marker block. The upload uses `RELEASE_PLEASE_TOKEN`; GitHub attachments require a user token. The installation `GITHUB_TOKEN` cannot upload these attachments. Capture or upload failures stop the refresh before the documentation commit. Re-dispatch creates a new attachment; previous links remain valid.
