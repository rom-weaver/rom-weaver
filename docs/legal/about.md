# About rom-weaver

rom-weaver patches, converts, and weaves ROMs and disc images. It is free, open-source software that works on your own device.

It runs the same engine in your browser and on the command line.

<!-- START doctoc -->
## Table of contents

- [Who makes it](#who-makes-it)
- [Licence](#licence)
- [What it is built on](#what-it-is-built-on)
- [Where your files go](#where-your-files-go)
- [Getting in touch](#getting-in-touch)

<!-- END doctoc -->

## Who makes it

rom-weaver is written by Brandon Casey and the people who send patches to it. The source, the issue tracker, and every release live in one place: [github.com/rom-weaver/rom-weaver](https://github.com/rom-weaver/rom-weaver).

## Licence

rom-weaver is licensed under the [GNU Affero General Public License v3.0 or later](https://www.gnu.org/licenses/agpl-3.0.html). You may use, study, change, and share it. If you run a changed version as a network service, the AGPL asks you to offer that version's source to the people using it.

## What it is built on

The heavy lifting comes from open-source projects. They include EmulatorJS, TabStationToo (PCSX2), Azahar, Dolphin, nod, libarchive, chd-rs, the 7-Zip LZMA SDK, and xdvdfs. Each project uses its own licence. The [notices and attribution](https://rom-weaver.com/docs/notices) page lists the components that ship in a build. The self-hosted emulator has a separate [EmulatorJS licence](https://rom-weaver.com/emulatorjs/LICENSE) and [core notice](https://rom-weaver.com/emulatorjs/NOTICE). The core notice also links the Dolphin source, GPL-2.0-or-later, for GameCube games. That source is the [rom-weaver Dolphin fork at tag emulatorjs-v0.1.10](https://github.com/rom-weaver/dolphin/tree/emulatorjs-v0.1.10). The Nintendo 3DS core is Azahar, GPL-3.0-or-later, and the core notice links its source in the [rom-weaver Azahar fork](https://github.com/rom-weaver/azahar).

## Where your files go

Nowhere. Files are read, patched, and written on your device: in your browser by WebAssembly running in background workers, or on your own disk by the CLI. There is no account, and no ROM, patch, or result is uploaded to a rom-weaver server. The [privacy](privacy.md) page has the details, including what the app stores locally and what it downloads.

## Getting in touch

Bugs, format requests, and questions belong in [the issue tracker](https://github.com/rom-weaver/rom-weaver/issues). Security reports have [their own process](https://github.com/rom-weaver/rom-weaver/security/policy).
