//! Shared helpers for GameCube memory card saves exported as `.gci`.
//!
//! A `.gci` is the 0x40-byte directory entry of one card file followed by that file's blocks of
//! 0x2000 bytes. Directory entry layout (see Dolphin `GCMemcard` and libogc `card.h`): game code
//! (4), maker code (2), 0xff, banner flags, file name (32), modification time, image offset, icon
//! format, animation speed, permissions, copy counter, first block, block count (u16 big endian
//! at 0x38), 0xffff, comment address. A profile is recognized by its game code and maker code,
//! the block count that matches the file size, and the game's own checksum.
//!
//! Game layouts and checksums are adapted from Game Tools Collection revision
//! `ea24938c403e5e6b54a14d701b791f654080faa5`; each title module pins its own `saveEditor`
//! directory.

use super::*;
use rules::{Check, Condition, ReadValue, Scalar, Store};
use std::sync::Arc;
use tracing::{debug, trace};

pub(super) const HEADER_SIZE: usize = 0x40;
pub(super) const BLOCK_SIZE: usize = 0x2000;
pub(super) const PLATFORM: &str = "gamecube";

/// The `.gci` size of a file of `blocks` card blocks.
pub(super) const fn file_size(blocks: usize) -> usize {
    HEADER_SIZE + blocks * BLOCK_SIZE
}

/// What identifies one game's `.gci`.
pub(super) struct Spec {
    pub id: &'static str,
    pub title: &'static str,
    pub description: &'static str,
    /// Accepted leading bytes (game code and maker code); any one may match.
    pub prefixes: &'static [&'static [u8]],
    pub size: usize,
    /// A further directory-entry test, for files that share one game code.
    pub extra: Option<fn(&[u8]) -> bool>,
}

fn directory_entry_valid(bytes: &[u8], spec: &Spec) -> bool {
    let blocks = (spec.size - HEADER_SIZE) / BLOCK_SIZE;
    let valid = bytes.len() == spec.size
        && spec.prefixes.iter().any(|prefix| bytes.starts_with(prefix))
        && bytes[6] == 0xff
        && usize::from(u16::from_be_bytes([bytes[0x38], bytes[0x39]])) == blocks
        && bytes[0x3a..0x3c] == [0xff, 0xff]
        && spec.extra.is_none_or(|extra| extra(bytes));
    trace!(id = spec.id, valid, "checked GameCube directory entry");
    valid
}

/// A `.gci` definition with the directory-entry check. Add integrity rules with [`integrity`].
pub(super) fn definition(spec: &'static Spec, fields: Vec<FieldDefinition>) -> GameDefinition {
    debug!(
        id = spec.id,
        fields = fields.len(),
        "built GameCube save schema"
    );
    let check = Check {
        when: None,
        assert: Condition::new(move |bytes| Ok(directory_entry_valid(bytes, spec))),
        code: "gamecube_directory_entry".into(),
        message: format!(
            "the file is not a {} GameCube .gci save: its game code or block count does not match",
            spec.title
        ),
        section_id: None,
        warning: None,
    };
    GameDefinition {
        fields,
        description: spec.description.into(),
        runtime: runtime::Runtime {
            checks: vec![check.clone()],
            recognition: Some(runtime::Recognition {
                checks: vec![check],
                reasons: vec![
                    SaveRecognitionReason::SignatureValid,
                    SaveRecognitionReason::ChecksumValid,
                ],
                confidence: SaveRecognitionConfidence::High,
                incomplete_confidence: None,
                selected_reason: true,
                empty_top_level_reasons: false,
            }),
            ..Default::default()
        },
        ..GameDefinition::new(
            spec.id.into(),
            spec.title.into(),
            PLATFORM.into(),
            spec.size,
        )
    }
}

/// The checksum words of one guarded region, in the order `compute` returns them.
pub(super) struct Region<'a> {
    pub code: &'a str,
    pub message: &'a str,
    pub stored: &'a [(usize, Storage)],
}

/// Rejects a save whose `active` region disagrees with `compute`, and rewrites that region's
/// checksum words after every edit. Inactive regions stay untouched.
pub(super) fn integrity(
    game: &mut GameDefinition,
    region: &Region,
    active: impl Fn(&[u8]) -> bool + Send + Sync + 'static,
    compute: impl Fn(&[u8]) -> Vec<u32> + Send + Sync + 'static,
) {
    let compute = Arc::new(compute);
    let scalars: Vec<Scalar> = region
        .stored
        .iter()
        .map(|(offset, storage)| Scalar {
            offset: *offset,
            storage: *storage,
            mask: None,
        })
        .collect();
    let when = Condition::new(move |bytes| Ok(active(bytes)));
    let check = Check {
        when: Some(when.clone()),
        assert: Condition::new({
            let compute = compute.clone();
            let scalars = scalars.clone();
            move |bytes| {
                for (scalar, expected) in scalars.iter().zip(compute(bytes)) {
                    if scalar.read(bytes)? != i64::from(expected) {
                        return Ok(false);
                    }
                }
                Ok(true)
            }
        }),
        code: region.code.into(),
        message: region.message.into(),
        section_id: None,
        warning: None,
    };
    register_check(game, check);
    for (index, destination) in scalars.into_iter().enumerate() {
        let compute = compute.clone();
        let offset = destination.offset;
        game.runtime.after_edit.push(Store {
            when: Some(when.clone()),
            destination,
            value: ReadValue::new(move |bytes| {
                let value = i64::from(compute(bytes)[index]);
                trace!(offset, value, "recomputed GameCube checksum word");
                Ok(value)
            }),
        });
    }
}

/// Adds a game-specific integrity check to the load, post-edit, and recognition checks.
pub(super) fn register_check(game: &mut GameDefinition, check: Check) {
    game.runtime.checks.push(check.clone());
    game.runtime
        .recognition
        .as_mut()
        .expect("gamecube_card::definition always sets recognition")
        .checks
        .push(check);
}

/// Field behavior for a slot: shown and editable only while `active` holds.
pub(super) fn when_active(
    active: impl Fn(&[u8]) -> bool + Send + Sync + 'static,
) -> field::FieldBehavior {
    let active = Condition::new(move |bytes| Ok(active(bytes)));
    field::FieldBehavior {
        present_when: Some(active.clone()),
        editable_when: Some(active),
        ..Default::default()
    }
}

/// A numeric field of one save slot, with its offset in slot 0.
pub(super) struct SlotField {
    pub id: &'static str,
    pub label: &'static str,
    pub offset: usize,
    pub storage: Storage,
    pub min: i64,
    pub max: i64,
}

/// How slots map to layout groups.
#[derive(Clone, Copy)]
pub(super) enum Groups {
    /// The save has no layout.
    None,
    /// Every slot lives in the one group of this id.
    Shared(&'static str),
    /// Slot `n` lives in the group `<prefix><n>`.
    PerSlot(&'static str),
}

/// `slots` slots `stride` bytes apart that share one field table. A slot is shown and editable
/// while `active(bytes, shift)` holds for its byte `shift` from slot 0.
pub(super) struct SlotTable {
    pub fields: &'static [SlotField],
    pub slots: usize,
    pub stride: usize,
    pub groups: Groups,
    pub active: fn(&[u8], usize) -> bool,
}

/// Fields `slot_N.<id>` for every slot of `table`.
pub(super) fn slot_fields(table: &SlotTable) -> Vec<FieldDefinition> {
    let mut fields = Vec::new();
    for slot in 0..table.slots {
        let shift = slot * table.stride;
        let active = table.active;
        let mut behavior = when_active(move |bytes| active(bytes, shift));
        behavior.group = match table.groups {
            Groups::None => None,
            Groups::Shared(id) => Some(id.into()),
            Groups::PerSlot(prefix) => Some(format!("{prefix}{}", slot + 1)),
        };
        for field in table.fields {
            fields.push(
                catalog_field(
                    &format!("slot_{}.{}", slot + 1, field.id),
                    &format!("Slot {} {}", slot + 1, field.label),
                    field.offset + shift,
                    field.storage,
                )
                .min(field.min)
                .max(field.max)
                .behavior(behavior.clone()),
            );
        }
    }
    fields
}

/// Whether the 0x2000-byte copy at `start` ends in the [`word_sum_pair`] of the bytes before it.
fn word_sum_copy_valid(save: &[u8], start: usize) -> bool {
    let end = start + BLOCK_SIZE - 4;
    word_sum_pair(&save[start..end]) == be32(save, end)
}

/// Rejects a save whose group at `logical_start` has no valid copy: such a group shows its first
/// copy unchanged, so that copy's checksum fails.
pub(super) fn require_valid_copy(game: &mut GameDefinition, logical_start: usize, message: &str) {
    register_check(
        game,
        Check {
            when: None,
            assert: Condition::new(move |bytes| Ok(word_sum_copy_valid(bytes, logical_start))),
            code: "gamecube_copy_checksum".into(),
            message: message.into(),
            section_id: None,
            warning: None,
        },
    );
}

/// A layout group over redundant 0x2000-byte copies that each start with a big-endian save counter
/// and end in a [`word_sum_pair`] checksum. The newest valid copy shows at `logical_start`, so
/// fields address the copy that sits first in the file.
pub(super) fn word_sum_copies(
    id: &str,
    logical_start: usize,
    copy_starts: &[usize],
) -> layout::Group {
    let candidates = copy_starts
        .iter()
        .map(|&start| layout::Candidate {
            spans: vec![layout::Span {
                logical_offset: logical_start,
                physical_offset: start,
                length: BLOCK_SIZE,
            }],
            predicates: vec![Condition::new(move |save| {
                Ok(word_sum_copy_valid(save, start))
            })],
            counter: Some(Scalar {
                offset: start,
                storage: Storage::U32Be,
                mask: None,
            }),
            ..Default::default()
        })
        .collect();
    layout::Group {
        id: id.into(),
        logical_offset: logical_start,
        logical_length: BLOCK_SIZE,
        copies: layout::Copies::Fixed { candidates },
        selection: layout::Selection::NewestCounter,
        write: layout::WritePolicy::Selected,
        empty: Vec::new(),
        empty_if_no_signature: false,
    }
}

/// `(sum of the 16-bit big-endian words << 16) | (sum of their complements & 0xffff)`.
pub(super) fn word_sum_pair(bytes: &[u8]) -> u32 {
    let (sum, complement) = bytes
        .chunks_exact(2)
        .fold((0u32, 0u32), |(sum, complement), pair| {
            let word = u32::from(u16::from_be_bytes([pair[0], pair[1]]));
            (sum.wrapping_add(word), complement.wrapping_add(!word))
        });
    (sum << 16) | (complement & 0xffff)
}

/// The byte sum and the sum of the complemented bytes, as two 32-bit words.
pub(super) fn byte_sum_pair(bytes: &[u8]) -> [u32; 2] {
    bytes.iter().fold([0u32; 2], |[sum, complement], byte| {
        [
            sum.wrapping_add(u32::from(*byte)),
            complement.wrapping_add(!u32::from(*byte)),
        ]
    })
}

pub(super) fn be32(bytes: &[u8], offset: usize) -> u32 {
    u32::from_be_bytes(bytes[offset..offset + 4].try_into().expect("four bytes"))
}

#[cfg(test)]
pub(super) mod testing {
    use super::*;

    pub fn handler(schemas: fn() -> Vec<SchemaSaveHandler>, id: &str) -> SchemaSaveHandler {
        schemas()
            .into_iter()
            .find(|handler| handler.definitions()[0].identity.id == id)
            .unwrap_or_else(|| panic!("missing game {id}"))
    }

    pub fn apply(
        schemas: fn() -> Vec<SchemaSaveHandler>,
        id: &str,
        bytes: &[u8],
        edits: &[SaveEdit],
    ) -> crate::Result<Vec<u8>> {
        let handler = handler(schemas, id);
        let identity = handler.definitions()[0].identity.clone();
        handler
            .apply(
                &SaveDetectionInput {
                    bytes: bytes.to_vec(),
                    selected_game: Some(id.into()),
                    rom_sha1: None,
                },
                &identity,
                edits,
                false,
            )
            .map(|result| result.bytes.unwrap_or_else(|| bytes.to_vec()))
    }

    /// Whether an unselected input is recognized as `id`.
    pub fn recognized(schemas: fn() -> Vec<SchemaSaveHandler>, id: &str, bytes: &[u8]) -> bool {
        matches!(
            handler(schemas, id)
                .recognize(&SaveDetectionInput {
                    bytes: bytes.to_vec(),
                    selected_game: None,
                    rom_sha1: None,
                })
                .outcome,
            SaveRecognitionOutcome::Recognized { .. }
        )
    }

    /// A `.gci` of `size` bytes with a valid directory entry for `prefix` and patterned contents.
    pub fn fixture(prefix: &[u8], size: usize) -> Vec<u8> {
        let mut bytes: Vec<u8> = (0..size)
            .map(|index| ((index * 13 + (index >> 8) * 5 + 7) & 0xff) as u8)
            .collect();
        bytes[..HEADER_SIZE].fill(0);
        bytes[..prefix.len()].copy_from_slice(prefix);
        bytes[6] = 0xff;
        let blocks = ((size - HEADER_SIZE) / BLOCK_SIZE) as u16;
        bytes[0x38..0x3a].copy_from_slice(&blocks.to_be_bytes());
        bytes[0x3a..0x3c].copy_from_slice(&[0xff, 0xff]);
        bytes
    }

    pub fn edit(field: &str, value: u32) -> SaveEdit {
        SaveEdit {
            field: field.into(),
            value: SaveValue::U32(value),
        }
    }

    /// A big-endian scalar field to edit: its id, offset, width in bytes, and test value.
    pub struct FieldCase {
        pub field: &'static str,
        pub offset: usize,
        pub width: usize,
        pub value: u32,
    }

    pub fn put(bytes: &mut [u8], offset: usize, width: usize, value: u32) {
        bytes[offset..offset + width].copy_from_slice(&value.to_be_bytes()[4 - width..]);
    }

    /// The save under test: its handler constructor, game id, bytes, and byte indexes that, flipped
    /// together, break every valid checksum-guarded copy.
    #[derive(Clone, Copy)]
    pub struct Subject<'a> {
        pub schemas: fn() -> Vec<SchemaSaveHandler>,
        pub id: &'a str,
        pub input: &'a [u8],
        pub damage: &'a [usize],
    }

    impl Subject<'_> {
        /// Edits each case; the output MUST equal the input with that field written and every
        /// checksum rewritten by `fix`. Re-applying the same edit MUST leave the output
        /// untouched. Resized, garbage, wrong-code, and damaged inputs MUST be rejected.
        pub fn check_fields(&self, cases: &[FieldCase], fix: impl Fn(&mut [u8])) {
            let Self {
                schemas,
                id,
                input,
                damage,
            } = *self;
            for case in cases {
                let FieldCase {
                    field,
                    offset,
                    width,
                    value,
                } = *case;
                let output = apply(schemas, id, input, &[edit(field, value)])
                    .unwrap_or_else(|error| panic!("{field}: {error}"));
                let mut expected = input.to_vec();
                put(&mut expected, offset, width, value);
                fix(&mut expected);
                assert_eq!(output, expected, "{field}");
                let again = apply(schemas, id, &output, &[edit(field, value)])
                    .unwrap_or_else(|error| panic!("{field} again: {error}"));
                assert_eq!(again, output, "{field} no-op edit");
            }
            assert!(recognized(schemas, id, input), "{id} recognized");
            let first = [edit(cases[0].field, 1)];
            let mut short = input.to_vec();
            short.pop();
            assert!(apply(schemas, id, &short, &first).is_err());
            let mut long = input.to_vec();
            long.push(0);
            assert!(apply(schemas, id, &long, &first).is_err());
            let garbage: Vec<u8> = (0..input.len())
                .map(|index| (index * 31 + 7) as u8)
                .collect();
            assert!(apply(schemas, id, &garbage, &first).is_err());
            assert!(!recognized(schemas, id, &garbage));
            let mut damaged = input.to_vec();
            for index in damage {
                damaged[*index] ^= 0x55;
            }
            assert!(apply(schemas, id, &damaged, &first).is_err());
            assert!(!recognized(schemas, id, &damaged));
            let mut wrong_code = input.to_vec();
            wrong_code[0] ^= 1;
            assert!(apply(schemas, id, &wrong_code, &first).is_err());
        }
    }

    /// Reads a real `.gci` from `$GTC_SAVES_DIR/<game>/gamecube/<name>`.
    pub fn real_save(game: &str, name: &str) -> Vec<u8> {
        let root = std::env::var("GTC_SAVES_DIR")
            .expect("GTC_SAVES_DIR must name the Game Tools Collection tests/saves directory");
        std::fs::read(format!("{root}/{game}/gamecube/{name}"))
            .unwrap_or_else(|error| panic!("{game}/{name}: {error}"))
    }
}
