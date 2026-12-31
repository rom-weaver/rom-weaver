//! Pikmin and Pikmin 2 keep three save files in four interchangeable card blocks.
//!
//! The block that holds a file changes on every save. The game loads the block with the file's
//! number and the highest save count. Each block ends in its checksum.

use super::gamecube_card::{self, be32};
use super::*;
use rules::{Condition, ReadValue, Scalar, Store};
use std::ops::Range;

pub(super) const SLOTS: usize = 3;
/// The growth stages of a stored Pikmin.
pub(super) const STAGES: [(&str, &str); 3] =
    [("leaf", "leaf"), ("bud", "bud"), ("flower", "flower")];
const BLOCKS: usize = 4;

/// The four save-file blocks of one game.
#[derive(Clone, Copy)]
pub(super) struct Blocks {
    pub first: usize,
    pub length: usize,
    /// Bytes from the block's start that its checksum covers.
    pub checked: usize,
    /// Offset of the u32 save count within a block.
    pub save_count: usize,
    /// The file a block holds, when its markers and checksum are valid.
    pub slot: fn(&[u8]) -> Option<usize>,
}

impl Blocks {
    /// Slot `slot`'s fields are addressed at the place of block `slot`.
    /// The newest block of the slot is read there, whichever block that is.
    pub(super) fn region(&self, slot: usize) -> Range<usize> {
        let start = self.first + slot * self.length;
        start..start + self.length
    }

    fn group(self, slot: usize) -> layout::Group {
        let logical = self.region(slot);
        let candidates = (0..BLOCKS)
            .map(|block| {
                let physical = self.region(block);
                let range = physical.clone();
                layout::Candidate {
                    spans: vec![layout::Span {
                        logical_offset: logical.start,
                        physical_offset: physical.start,
                        length: self.length,
                    }],
                    predicates: vec![Condition::new(move |save| {
                        Ok((self.slot)(&save[range.clone()]) == Some(slot))
                    })],
                    counter: Some(Scalar {
                        offset: physical.start + self.save_count,
                        storage: Storage::U32Be,
                        mask: None,
                    }),
                    ..Default::default()
                }
            })
            .collect();
        layout::Group {
            id: group_id(slot),
            logical_offset: logical.start,
            logical_length: self.length,
            copies: layout::Copies::Fixed { candidates },
            selection: layout::Selection::NewestCounter,
            write: layout::WritePolicy::Selected,
            empty: Vec::new(),
            empty_if_no_signature: false,
        }
    }

    pub(super) fn layout(self) -> layout::Layout {
        layout::Layout {
            groups: (0..SLOTS).map(|slot| self.group(slot)).collect(),
        }
    }

    /// `definition` as the field `slot_N.<id>` of `slot`.
    /// It shows while the slot's region holds its file and `present` holds for that file.
    pub(super) fn field(
        self,
        slot: usize,
        mut definition: FieldDefinition,
        present: impl Fn(&[u8]) -> bool + Send + Sync + 'static,
    ) -> FieldDefinition {
        let region = self.region(slot);
        let mut behavior = gamecube_card::when_active(move |bytes| {
            let block = &bytes[region.clone()];
            (self.slot)(block) == Some(slot) && present(block)
        });
        behavior.group = Some(group_id(slot));
        definition.id = format!("{}.{}", group_id(slot), definition.id);
        definition.label = format!("Slot {} {}", slot + 1, definition.label);
        definition.behavior(behavior)
    }

    /// Rewrites the checksum of each slot an edit changed.
    pub(super) fn repair_checksums(self, game: &mut GameDefinition, checksum: fn(&[u8]) -> u32) {
        for slot in 0..SLOTS {
            let region = self.region(slot);
            let payload = region.start..region.start + self.checked;
            game.runtime.after_edit.push(store_when_changed(
                payload.clone(),
                region.end - 4,
                move |bytes| checksum(&bytes[payload.clone()]),
            ));
        }
        game.runtime.verifies_checksums = true;
    }
}

fn group_id(slot: usize) -> String {
    format!("slot_{}", slot + 1)
}

/// The sum of the big-endian u32 counts stored in `range`.
pub(super) fn count_total(bytes: &[u8], range: Range<usize>) -> u32 {
    bytes[range]
        .chunks_exact(4)
        .fold(0u32, |sum, word| sum.wrapping_add(be32(word, 0)))
}

/// Writes `compute`'s value to the u32 at `offset` when an edit changed `source`.
/// An untouched value stays as the game wrote it.
pub(super) fn store_when_changed(
    source: Range<usize>,
    offset: usize,
    compute: impl Fn(&[u8]) -> u32 + Send + Sync + 'static,
) -> Store {
    Store {
        when: None,
        destination: Scalar {
            offset,
            storage: Storage::U32Be,
            mask: None,
        },
        value: ReadValue::with_original(move |original, bytes| {
            Ok(i64::from(
                if original[source.clone()] == bytes[source.clone()] {
                    be32(bytes, offset)
                } else {
                    compute(bytes)
                },
            ))
        }),
    }
}
