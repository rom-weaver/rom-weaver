# Guided practice runs

A guided run is a card that walks one browser workflow step by step on homebrew practice files. No commercial game data is involved, and nothing is uploaded.

<!-- START doctoc -->
## Table of contents

- [Runs](#runs)
- [Where a run starts](#where-a-run-starts)
- [Ways files get into Apply](#ways-files-get-into-apply)
- [Practice files](#practice-files)

<!-- END doctoc -->

## Runs

| Run                                                                          | Steps | Files                                                            |
| ---------------------------------------------------------------------------- | ----- | ---------------------------------------------------------------- |
| [Apply](https://rom-weaver.com/apply-rom-patches?guide=apply)                    | 5     | Waits for your files; **Use practice files** adds `first-weave.zip` |
| [Apply cheats](https://rom-weaver.com/apply-rom-patches?guide=apply-cheats)      | 4     | Loads `hello-world.nes`                                          |
| [Weave](https://rom-weaver.com/weave-rom-patches?guide=weave)                    | 4     | Loads `first-weave.zip`                                          |
| [Create](https://rom-weaver.com/create-rom-patch?guide=create)               | 5     | Loads `hello-world.nes` and `modified-world.nes`                 |
| [Create cheats](https://rom-weaver.com/create-rom-patch?guide=create-cheats) | 4     | Loads `hello-world.nes`                                          |
| [ROM Emulator](https://rom-weaver.com/rom-emulator?guide=play)               | 2     | Loads `hello-world.nes`                                          |

Guided Apply walks through five steps: add your files, optionally search Identify by game name or checksum, check your original ROM (in **Simple** or **Detailed** view), review patches and cheats, and apply. With no files in, the first step's button is **Use practice files**; it loads `first-weave.zip` and moves to the ROM. Once you add a ROM or a patch that supplies ROM checks, the Identify search hides and **Continue** skips over it. With only a ROM or only a patch in, pressing **Continue** through the starting steps still loads `first-weave.zip`. [Your first patch in the browser](../tutorials/first-patch.md) follows this run to a verified checksum.

On Apply, Create, and Weave, the **Simple** and **Detailed** buttons switch how much detail each card shows without moving to the next step. On Apply, the comparison refers to the Identify search before files are added and to the Detailed view's **Identify** drawer once a ROM is loaded.

Guide cards fit their content without an internal scrollbar, and the first step includes a click-and-drop animation unless reduced-motion is enabled. On narrow screens (640 px wide or less), steps with a **Try it** tip start compact with just the title, **Try it**, and navigation buttons; tap **More** to read the full explanation and download the practice files.

Steps for controls that are not currently visible (such as the **Simple** / **Detailed** switch) are skipped automatically. Press **✕** or Esc at any time to leave a guided run without removing any files you already added; any patch menu the guide opened closes when the guide ends.

## Where a run starts

- A link with `?guide=`, as in the table above. It works even when the sample link is hidden.
- The sample link below an empty drop zone, named for its page:
  - **Patch a practice ROM** offers **Start a practice run**, **Apply cheats to a ROM**, and **Try with sample files**.
  - **Make a patch from practice ROMs** offers **Start a practice run** and **Create a patch from cheats**.
  - **Share practice patches as a weave** offers **Start a practice weave**, and **Play a practice ROM** offers **Start a practice run**.

**Try with sample files** is not a guided run. It adds the practice files to an empty Apply page without a guide card. It applies nothing. When files are already added, it keeps them and opens guided Apply with a message instead. [Its link](https://rom-weaver.com/apply-rom-patches?guide=apply-sample) uses `?guide=apply-sample`.

**Hide practice-run links** in that menu removes the sample link; the **Show practice-run links** [setting](../how-to/browser-settings.md) brings it back.

## Ways files get into Apply

All of these feed **Inputs**, which puts each file on its card.

| Route                         | Accepts                                                                                                       |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Drop files                    | ROMs, patches, archives, and weaves, several at once                                                          |
| Drop a folder                 | Every file inside, including subfolders; hidden files are skipped                                             |
| **Add files**                 | The file picker; touch screens show **Tap to choose files**                                                   |
| Archives                      | ZIP, 7z, RAR, tar, and nested archives; see [container formats](formats.md#container-and-compression-formats) |
| **Use practice files**        | Guided Apply only: on the first step, loads `first-weave.zip` onto the bench                                  |
| **Try with sample files**     | Adds `first-weave.zip` to an empty page, without a guide                                                      |
| **Download first-weave.zip**  | The guide card's first step: saves it to add by any route above                                               |

## Practice files

| File               | Contents                                                 | Sample link download                     |
| ------------------ | -------------------------------------------------------- | ---------------------------------------- |
| `first-weave.zip`  | `hello-world.nes`, two IPS patches, and a weave manifest | **Download a test weave** (Apply, Weave) |
| `first-create.zip` | `hello-world.nes` and `modified-world.nes`               | **Download samples** (Create)            |
| `hello-world.nes`  | Homebrew NES ROM that shows `HELLO WORLD`                | **Download the sample ROM** (Emulator)   |

The first step of every run offers its practice files as one download on the guide card: `first-weave.zip` for Apply and Weave, `first-create.zip` for Create, and `hello-world.nes` for the Emulator and both cheat runs.

The practice cheat catalog unlocks only for `hello-world.nes`, matched by checksum.
