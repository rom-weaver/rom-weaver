# Save Editor development

The Save Editor uses one Rust handler model for the native CLI and the browser WASM workflow. The registry supports several game families.

Typed Rust definitions under the schema catalog extend that registry. A new layout requires an application rebuild.

Read [Save Editor support](../reference/save-editor.md) for the current games, fields, and safety limits. This page owns the implementation design and contributor flow.

<!-- START doctoc -->
## Table of contents

- [Support boundary](#support-boundary)
- [Handler architecture](#handler-architecture)
- [Typed schema design](#typed-schema-design)
- [Save integrity boundary](#save-integrity-boundary)
- [Eight-step contributor flow](#eight-step-contributor-flow)
- [Checks before handoff](#checks-before-handoff)
- [Real save collection](#real-save-collection)
- [Related](#related)

<!-- END doctoc -->

## Support boundary

The [reference](../reference/save-editor.md#supported-games) lists the supported games, regions, and editing limits. The [source catalog](../../data/save-schemas/README.md) lists each catalog module with its profiles and field counts. Keep per-game facts there, not here.

Keep each profile's boundary narrow:

- Support one checked layout per profile: a fixed region, version, slot, player, or storage variant. A regional layout is unsupported until it has its own checked definition and fixtures.
- Recognize a game only from save evidence, such as a signature, version marker, or checksum layout. When layouts cannot be told apart, require ROM identity or a manual choice. Emerald identifies itself from its checksum layout; Ruby/Sapphire and FireRed/LeafGreen need the choice.
- Do not treat a matching size as game recognition.
- Accept raw persistent game saves only, after the container layer removes a supported wrapper. A save state is not a game save.
- Expose only fields with a checked write path. In Pokémon Generations I to V, party and boxed Pokémon have none. They stay read-only or hidden.

The Generation III handler treats one valid slot plus one empty slot as valid with a warning. It preserves the empty slot.

## Handler architecture

- `crates/rom-weaver-save/src/container.rs` removes supported wrappers before recognition and restores them after editing.
- `crates/rom-weaver-save/src/formats/` describes physical save formats. A format entry does not recognize a game.
- `crates/rom-weaver-save/src/schema/catalog/` contains the built-in game catalog. Each module defines one title or related game family with typed Rust values.
- `SaveGameRegistry` maps a stable game ID to one definition and exposes the shared handler operations.
- The schema engine owns common field storage, physical-to-logical layouts, copy recovery, checksums, text codecs, and edit transactions.
- Native Rust callbacks implement game rules that need conditional fields, arithmetic, validation, or linked writes.
- `SchemaSaveHandler` handles every game definition. It supports fresh generation only when the definition has a checked initializer.
- `crates/rom-weaver-cli/src/save_command.rs` owns CLI paths, output files, dry runs, force checks, and reports.
- The browser calls the same command path through the WASM worker. The production build keeps the save code in its own file, `rom-weaver-save.wasm`. Keep file access in the existing OPFS worker boundary.

Return structured recognition, integrity, field, and change data. Do not make a front end parse display text to decide whether a save is safe to edit.

## Typed schema design

Define games with the typed Rust schema API. Use the shared engine for storage, layout selection, recovery, checksums, text, and transactional editing. Use a native callback when a rule needs game-specific control flow or arithmetic. Do not duplicate a shared engine feature in a callback.

`schema::GameDefinition` and `schema::FieldDefinition` hold the typed definitions. `SchemaSaveHandler::new` checks their storage, text codecs, and generation defaults before registration.

Put related definitions in one catalog module. Use shared constructors and Rust loops for repeated fields, choices, slots, and profiles. Use `FieldScope` to inherit groups and array guards. Use field and presentation constructors to set metadata without repeating default values. Keep every published game and field ID stable. Profiles for fixed slots, players, regions, or storage variants remain separate registry entries when users must select them independently.

Keep the normalized raw payload size separate from a wrapper. The container layer removes the wrapper before the game definition sees the bytes. Preserve unknown bytes and unrelated records in every edit.

`GameDefinition::save_size` bounds the game payload. `padded_sizes` lists accepted larger file sizes whose trailing bytes stay outside that payload. The handler preserves those bytes after editing and reports the original file size. Fresh generation uses the payload size.

Use the shared text codec types for game character tables and termination rules. Use the shared checksum and layout types when they represent the format exactly. Do not approximate an integrity algorithm or omit one from an editable definition.

Validate every assignment before copying the input. Apply linked writes and game-specific callbacks within the transaction. Repair integrity data, reparse the result, and require requested values to round-trip. A no-op must preserve every byte.

Separate structural integrity from playable game state. Bounds, signatures, encodings, checksums, and mirrors establish structural integrity. They do not prove that every representable value or combination is playable.

Add fresh generation only when a source and fixture prove the initialized image is playable. A test fixture builder does not prove playable generation. Pokémon definitions remain template-only. The Super Mario World and A Link to the Past built-in definitions retain fresh generation. Fresh initializers: File 1 of Super Mario World and A Link to the Past. They also include Super Mario 64 Mario A, Mario Kart 64, and GoldenEye 007 File 1. Each of the last three initializers follows the game's blank-save routine in a pinned decompilation. The comment above each initializer gives the commit, file, and lines. A test compares its output with a committed game-made save (`crates/rom-weaver-save/tests/fixtures/saves/`), except documented per-play bytes. It also checks that every checksum is valid and that an edit round-trips. Blank-slot saves with no editable fields stay template-only. So do titles without a game-made new-file sample.

The JSON returned by `save export-schema` is a UI and automation wire format. It does not contain the byte layout or executable rules and cannot be loaded as a game definition. Adding game support requires a new application build.

Check a definition against pinned sources, representative valid fixtures, invalid integrity cases, one-field edits, checksum bytes, and preservation of unrelated bytes.

## Save integrity boundary

The handler must preserve the source file and write an edited copy. It must:

1. Check the exact input size and supported game definition.
2. Parse each physical save slot or duplicate copy.
3. Check all markers, section IDs, signatures, and checksums for that handler.
4. Select the active data with the game's counter or recovery rule.
5. Refuse writes when no complete active slot is proven.
6. Apply only fields in the editable schema.
7. Recompute each changed section checksum and write a complete edited copy.
8. Report the original and edited integrity state without changing the input.

Keep the slot counter and rotation rules in the handler. A caller must not choose a physical sector by assuming that section IDs are in order.

## Eight-step contributor flow

1. **Set the boundary.** Confirm the game, region, save size, editable fields, and recognition outcome before you add a definition.
2. **Read the architecture.** Check `docs/development/ARCHITECTURE.md`, the core registry traits, the WASM worker path, and the one-error-type rule.
3. **Add the game definition.** Add a typed Rust definition under `crates/rom-weaver-save/src/schema/catalog` and register its constructor in `catalog::all`. Reuse shared constructors and preserve unknown bytes. Record the source revision and license in both source READMEs listed under [Related](#related). Add a LICENSE file beside the modules when the source's license requires one.
4. **Add recognition fixtures.** Test valid two-slot saves, one valid slot, empty slots, bad checksums, wrong section IDs, counter wrap, and unsupported layouts.
5. **Add field tests.** Test each editable field, read-only field, boundary value, invalid value, checksum update, and byte preservation case.
6. **Exercise both front ends.** The registry supplies the CLI and browser through the shared WASM command path. Test the new definition in both workflows.
7. **Regenerate shared types.** Run `mise run typegen` after Rust command, field, or metadata changes. Commit the generated TypeScript files when the command requires them.
8. **Run the checks.** Run focused Rust tests, CLI smoke tests, browser tests, formatting, lint, and the docs checks. Review every changed file before handoff.

## Checks before handoff

Run the focused Rust suite and the CLI smoke tests:

```bash
cargo test -p rom-weaver-save
cargo test -p rom-weaver-cli --test integration cli_smoke::
```

Run the real-save tests when a profile, a container, or the schema engine changed. They need `tests/saves` of a [Game Tools Collection](https://github.com/RyudoSynbios/game-tools-collection) checkout, and the saves must stay out of this repository:

```bash
GTC_SAVES_DIR=/path/to/game-tools-collection/tests/saves cargo test -p rom-weaver-save --lib -- --ignored --skip final_fantasy_crystal_chronicles
```

One of them edits up to six fields of every profile, writes each old value back, and compares every byte. A difference that cannot harm a save MUST be listed with its reason in `KNOWN_DIFFERENCES` in `crates/rom-weaver-save/src/schema/catalog/gtc_restore.rs`. An entry that no save needs fails the test.

Run type generation when Rust command or metadata types changed:

```bash
mise run typegen
```

Run the webapp lint and browser save tests when the browser workflow changed:

```bash
npm --prefix packages/rom-weaver-webapp run lint
npm --prefix packages/rom-weaver-webapp run test:browser:wasm
```

Run every real save of the public collection when a profile, a container, or the schema engine changed:

```bash
mise run test-save-collection
```

Run the documentation checks for Markdown and route coverage. Regenerate the tables of contents for every changed Markdown file.

## Real save collection

`mise run test-save-collection` runs the save tests that need real saves. It fetches `tests/saves` of the [Game Tools Collection](https://github.com/RyudoSynbios/game-tools-collection) at a pinned commit into `~/.cache/rom-weaver`. The saves stay out of this repository. The nightly CI run and the release pull request run it too.

The collection-wide test is `crates/rom-weaver-save/src/schema/catalog/gtc_collection.rs`. For each save it checks that:

- detection names no other game; `filled*` files and shared memory cards are not checked, and the saves in `MISTAKEN_FOR_ANOTHER_GAME` MUST be detected as the game listed there
- at least one profile of its game opens the save, unless the save is listed as unopened
- each profile that opens it accepts a save without edits
- up to six fields of each such profile take a new value, and the edited save keeps its size and holds the value when it is read again

`crates/rom-weaver-save/tests/fixtures/save-collection-unopened.txt` lists every save that no profile of its game opens, under its reason. The test fails for an unlisted save that does not open and for a listed save that does. A reason that starts with `Gap:` marks a normal save of a supported game that the editor should open. When you close a gap, remove its lines and raise the minimums at the top of the test.

## Related

- [How to use the online game save editor](../how-to/edit-game-saves.md): browser steps, previews, downloads, and testing.
- [Save Editor support](../reference/save-editor.md): supported games, fields, recognition, and integrity rules.
- [Save schema source catalog](../../data/save-schemas/README.md) and [save schema sources](../../crates/rom-weaver-save/src/schema/catalog/README.md): source revisions, attribution, and licenses.
- [Architecture](ARCHITECTURE.md): crate graph, registry traits, WASM workers, OPFS, and the Rust-TypeScript boundary.
- [Development guide](development.md): setup, worktrees, tests, and full local checks.
