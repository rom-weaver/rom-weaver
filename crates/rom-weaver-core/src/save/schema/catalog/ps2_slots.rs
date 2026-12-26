//! Numbered save slots of the PlayStation 2 games that keep several in one payload.
//!
//! A slot is one layout group. A slot with no valid copy reads as zeros and shows no fields.

use super::*;
use rules::{ReadValue, Store};
use std::ops::Range;

fn group_id(slot: usize) -> String {
    format!("slot_{}", slot + 1)
}

/// The field `slot_N.<id>` of `slot`, counted from 0.
pub(super) fn slot_field(slot: usize, mut field: FieldDefinition) -> FieldDefinition {
    field.behavior.group = Some(group_id(slot));
    field.id = format!("{}.{}", group_id(slot), field.id);
    field.label = format!("Slot {} {}", slot + 1, field.label);
    field
}

/// The group of `slot`: the newest of `candidates` is read and receives the edit.
pub(super) fn slot_group(
    slot: usize,
    length: usize,
    candidates: Vec<layout::Candidate>,
) -> layout::Group {
    layout::Group {
        id: group_id(slot),
        logical_offset: slot * length,
        logical_length: length,
        copies: layout::Copies::Fixed { candidates },
        selection: layout::Selection::NewestCounter,
        write: layout::WritePolicy::Selected,
        empty: vec![0],
        empty_if_no_signature: false,
    }
}

/// Writes `compute`'s value to the u32 at `offset` when an edit changed `region`.
pub(super) fn checksum_store(
    region: Range<usize>,
    offset: usize,
    compute: impl Fn(&[u8]) -> u32 + Send + Sync + 'static,
) -> Store {
    let destination = scalar(offset, Storage::U32Le);
    Store {
        when: None,
        destination: destination.clone(),
        value: ReadValue::with_original(move |original, bytes| {
            if original[region.clone()] == bytes[region.clone()] {
                destination.read(bytes)
            } else {
                Ok(i64::from(compute(bytes)))
            }
        }),
    }
}

/// The little-endian u32 at `offset`.
pub(super) fn u32_at(bytes: &[u8], offset: usize) -> u32 {
    le_word_sum(&bytes[offset..offset + 4])
}
