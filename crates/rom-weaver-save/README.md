<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/rom-weaver/rom-weaver/main/packages/rom-weaver-webapp/design/icon-masters/renders/light/madder.svg">
    <source media="(prefers-color-scheme: light)" srcset="https://raw.githubusercontent.com/rom-weaver/rom-weaver/main/packages/rom-weaver-webapp/design/icon-masters/renders/dark/madder.svg">
    <img src="https://raw.githubusercontent.com/rom-weaver/rom-weaver/main/packages/rom-weaver-webapp/design/icon-masters/renders/dark/madder.svg" alt="" width="64" height="64">
  </picture><br>
  rom-weaver-save
</h1>

<p align="center">
  Save engine for <a href="https://github.com/rom-weaver/rom-weaver">rom-weaver</a>: save containers and formats, the typed game catalog, checked field edits, and save conversion.
</p>

<p align="center">
  <a href="https://crates.io/crates/rom-weaver-save"><img alt="crates.io" src="https://img.shields.io/crates/v/rom-weaver-save?color=d9690f"></a>
  <a href="https://docs.rs/rom-weaver-save"><img alt="docs.rs" src="https://img.shields.io/docsrs/rom-weaver-save?color=365d82"></a>
  <a href="https://github.com/rom-weaver/rom-weaver/blob/main/LICENSE"><img alt="AGPL-3.0-or-later license" src="https://img.shields.io/badge/license-AGPL--3.0--or--later-365d82"></a>
</p>

> **Beta software.** This crate is published as a dependency of [`rom-weaver-cli`](https://crates.io/crates/rom-weaver-cli). The `rom-weaver` command is the supported interface. The Rust API is internal and can change between minor releases.

<!-- START doctoc -->
## Table of contents

- [What does this crate do?](#what-does-this-crate-do)
- [Usage](#usage)
- [Related crates](#related-crates)
- [Stability](#stability)
- [Documentation](#documentation)
- [License](#license)

<!-- END doctoc -->

## What does this crate do?

`rom-weaver-save` reads, edits, and converts game save files. It depends only on `rom-weaver-core`:

- **Containers.** Removes supported wrappers, such as memory cards and emulator exports, before recognition and restores them after an edit.
- **Game catalog.** `SaveGameRegistry` maps a stable game ID to one typed definition of its layout, fields, and rules.
- **Checked edits.** Validates every change, repairs checksums and mirrored copies, and reads the result back before returning it.
- **Conversion.** `convert_save` changes a save between raw, emulator, and memory card layouts.

The game layouts adapt data from several open-source projects. Their licenses sit beside the modules in `src/` and `src/schema/catalog/`.

## Usage

Use the [CLI](https://rom-weaver.com/docs/install) to run rom-weaver. This page describes the internal crate for contributors.

Optional features:

| Feature | Effect |
| --- | --- |
| `typescript-types` | Derives `ts-rs` bindings for the types crossing the Rust ⇄ TypeScript boundary. |

## Related crates

| Crate | Role |
| --- | --- |
| [`rom-weaver-core`](https://crates.io/crates/rom-weaver-core) | Registry traits, `RomWeaverError`, I/O and threading helpers. |
| [`rom-weaver-checksum`](https://crates.io/crates/rom-weaver-checksum) | Checksum engines and the streaming variant engine. |
| [`rom-weaver-containers`](https://crates.io/crates/rom-weaver-containers) | Archive, disc-image, and ROM-specific compression handlers. |
| [`rom-weaver-patches`](https://crates.io/crates/rom-weaver-patches) | ROM patch format handlers. |
| [`rom-weaver-cli`](https://crates.io/crates/rom-weaver-cli) | The `rom-weaver` binary and the command library both frontends share. |

## Stability

Before v1.0, breaking changes increase the minor version. Direct use of this crate is unsupported; an exact version pin prevents an update from changing its API unexpectedly.

## Documentation

- [Architecture guide](https://github.com/rom-weaver/rom-weaver/blob/main/docs/development/ARCHITECTURE.md): crate graph, registry traits, threading model.
- [Documentation index](https://github.com/rom-weaver/rom-weaver/blob/main/docs/README.md)

## License

Copyright © Brandon Casey. Licensed under [AGPL-3.0-or-later](https://github.com/rom-weaver/rom-weaver/blob/main/LICENSE). Bundled third-party components retain their own licenses.
