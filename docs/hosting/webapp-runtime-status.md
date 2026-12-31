# Webapp top bar and status

The webapp top bar shows the build version tag, project links, and **Settings**. The navigation sidebar has the offline-status icon, **Theme**, and **Accent**.

On a phone, those three are in **Menu**.

In **Detailed** view, the Apply, Create, Weave, and Trim headers show the active worker thread count.

<a id="webapp-masthead-metadata"></a>

<!-- START doctoc -->
## Table of contents

- [Build and thread values](#build-and-thread-values)
- [Runtime values](#runtime-values)
- [Theme](#theme)

<!-- END doctoc -->

## Build and thread values

| Value | Where | Meaning |
| --- | --- | --- |
| `vX.Y.Z` | Top bar build tag | A clean build on the version commit. Selecting it opens **What's new**. |
| `vX.Y.Zb`, `vX.Y.Zd`, `vX.Y.Zn` | Top bar build tag | A beta (`b`), dev (`d`), or nightly (`n`) channel build. |
| `vX.Y.Z+N` | Top bar build tag | A build made `N` commits after that version. `+N` is omitted on the version commit. |
| `vX.Y.Z*` (trailing `*`) | Top bar build tag | Uncommitted changes were present when the build was made. |
| `PR-#N / vX.Y.Z…` | Top bar build tag | A pull-request preview build; selecting it opens the pull request on GitHub. |
| `<N> thread` / `<N> threads` | Panel header (Apply, Create, Weave, Trim) | Configured worker thread budget. Selecting it opens **Settings**. |

On stable builds, the build tag tooltip shows the full build identifier: `vX.Y.Z`, or `vX.Y.Z+[branch.]<sha|dirty.<hash>>` for non-tagged or dirty builds. The **About** tab (next to **Settings** and **Offline app**) lists **Version**, **Commit** (eight-character SHA, with `*` when there were uncommitted changes), **Branch**, **Channel** or **Pull request**, and **Environment** (**Browser tab** or **Installed app (PWA)**).

## Runtime values

The navigation sidebar shows a live offline-status icon beside **Offline app**. Selecting it opens **Offline app**. While an update waits, the top bar also shows the icon as a button. Its tooltip and accessible label reflect the current state.

**Offline app** shows that one state, with a progress bar while the copy downloads. **What the offline icon can show** lists the other states. **Download details** has the file count and size:

| State (`data-sw`) | Label | Meaning |
| --- | --- | --- |
| `active` | **Offline active** | The background offline worker controls this tab and the offline copy (app, emulator cores, and required or selected databases) is saved. |
| `ready` | **Offline ready** | The offline copy is saved in this browser, though the background offline worker is not yet confirmed active on this tab. |
| `update` | **Update available** | A newer version finished downloading in the background. Reload to switch to it. |
| `installing` | **Saving the app** / **Saving an offline copy** | Saving the app files or background offline files. When totals are known, the icon shows a progress ring and percentage. Each file counts its compressed download size (or stored size if unknown) plus 16 KiB for request overhead, and only remaining files count when an install starts (so an update that keeps most files starts at 0%). The percentage only counts forward and holds steady while a failed download retries. |
| `online` | **Offline copy disabled** | **Keep an offline copy** is turned off, so automatic offline downloads are paused. |
| `disabled` | **Offline support off** | Offline support is disabled, unavailable in this browser context, or failed to start. |

When a page loads, an early check reads your saved offline status right away so the offline icon shows the right state immediately without flashing.

## Theme

The navigation sidebar includes separate **Theme** (light, dark, or system) and **Accent** (highlight color) controls. System appearance follows the device preference. Documentation screenshots follow the active theme.

Procedure: [Change browser preferences](../how-to/browser-settings.md#change-preferences).
