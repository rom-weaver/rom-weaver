# Webapp masthead metadata

The webapp masthead shows the build version tag, the project links, and **Settings**. The offline status, **Theme**, and **Accent** are in the navigation sidebar on a computer and in **Menu** on a phone.

The Apply, Create, Weave, and Trim headers show the active worker thread count.

<!-- START doctoc -->
## Table of contents

- [Build and thread values](#build-and-thread-values)
- [Runtime values](#runtime-values)
- [Theme](#theme)

<!-- END doctoc -->

## Build and thread values

| Value | Where | Meaning |
| --- | --- | --- |
| `vX.Y.Z` | Masthead build tag | A clean build on the version commit. Selecting it opens **What's new**. |
| `vX.Y.Zb`, `vX.Y.Zd`, `vX.Y.Zn` | Masthead build tag | A beta (`b`), dev (`d`), or nightly (`n`) channel build. |
| `vX.Y.Z+N` | Masthead build tag | A build made `N` commits after that version. `+N` is omitted on the version commit. |
| `vX.Y.Z*` (trailing `*`) | Masthead build tag | Uncommitted changes were present when the build was made. |
| `PR-#N / vX.Y.Z…` | Masthead build tag | A pull-request preview build; selecting it opens the pull request on GitHub. |
| `<N> thread` / `<N> threads` | Panel header (Apply, Create, Weave, Trim) | Configured worker thread budget. Selecting it opens **Settings**. |

On stable builds, the build tag tooltip shows the full build identifier: `vX.Y.Z`, or `vX.Y.Z+[branch.]<sha|dirty.<hash>>` for non-tagged or dirty builds. The **About** tab in **Settings** (also reachable from **Offline app**) lists **Version**, **Commit** (eight-character SHA, with `*` when dirty), **Branch**, **Channel** or **Pull request**, and **Environment** (**Browser tab** or **Installed app (PWA)**).

## Runtime values

The navigation shows a live icon beside **Offline app**. Selecting it opens **Offline app**. While an update waits, the masthead shows the same icon as a button. Its tooltip and accessible label name the state.

**Offline app** shows that one state, with a progress bar while the copy downloads. **What the offline icon can show** lists the other states. **Download details** has the file count and size:

| State (`data-sw`) | Label | Meaning |
| --- | --- | --- |
| `active` | **Offline active** | The service worker controls the page and the offline copy (app, emulator cores, and required or selected databases) is cached. |
| `ready` | **Offline ready** | The offline copy is cached in this browser; the controlling worker state is not yet verified over `MessageChannel`. |
| `update` | **Update available** | A newer version finished downloading in the background. Reload to switch to it. |
| `installing` | **Saving the app** / **Saving an offline copy** | Caching the app precache or background offline assets. When totals are known, the icon shows a progress ring and percentage. Each file weighs its download size (`transferSizeBytes`), or its stored size if none is recorded. The build records it from the brotli sidecar, or estimates brotli for on-the-fly text. Each file also adds 16 KiB for its request and cache write. Only the work left when the install starts counts, so an update that keeps most files opens at 0%. The shown number counts up one point at a time. It does not fall while the set of files is unchanged, so it holds while a failed download is retried. |
| `online` | **Offline copy disabled** | **Keep an offline copy** is turned off, so automatic offline downloads are paused. |
| `disabled` | **Offline support off** | Service-worker offline support is disabled, unavailable in this browser context, or registration failed. |

Before React hydrates, the inline resolver in `index.html` sets the initial icon and state synchronously. It reads `data-service-worker-enabled`, `navigator.serviceWorker.controller`, and cached offline readiness so the masthead never flashes.

## Theme

The navigation includes separate **Theme** (light, dark, or system) and **Accent** (highlight color) controls. System appearance follows the device preference. Documentation screenshots follow the active theme.

Procedure: [Change browser preferences](../how-to/browser-settings.md#change-preferences).
