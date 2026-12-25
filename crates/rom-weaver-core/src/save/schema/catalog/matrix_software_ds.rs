//! The slot format of the Nintendo DS Final Fantasy III and IV.
//!
//! A raw 64 KiB save holds three slots. Each slot starts with a game magic.
//! It stores the sum of the little-endian words from offset 0x30 to its end.
//! An edit rewrites the sum of a valid slot. A damaged or empty slot keeps its bytes.

use super::*;
use tracing::debug;

pub(super) const SAVE_SIZE: usize = 0x1_0000;
pub(super) const SLOTS: usize = 3;
const STORED_SUM: usize = 0x1c;
const SIZE_WORD: usize = 0x20;
pub(super) const DATA: usize = 0x30;

#[derive(Clone, Copy, Debug)]
pub(super) struct Format {
    pub(super) magic: &'static [u8],
    pub(super) slot_length: usize,
    /// The value that every used slot holds at offset 0x20.
    pub(super) size_word: u16,
}

impl Format {
    pub(super) fn start(self, slot: usize) -> usize {
        slot * self.slot_length
    }

    pub(super) fn sum(self, bytes: &[u8], start: usize) -> u32 {
        bytes[start + DATA..start + self.slot_length]
            .chunks_exact(4)
            .fold(0, |sum, word| {
                sum.wrapping_add(u32::from_le_bytes([word[0], word[1], word[2], word[3]]))
            })
    }

    pub(super) fn is_valid(self, bytes: &[u8], start: usize) -> bool {
        bytes[start..].starts_with(self.magic)
            && bytes[start + SIZE_WORD..].starts_with(&self.size_word.to_le_bytes())
            && bytes[start + STORED_SUM..].starts_with(&self.sum(bytes, start).to_le_bytes())
    }

    fn checksum_store(self, start: usize) -> rules::Store {
        let stored = scalar(start + STORED_SUM, Storage::U32Le);
        rules::Store {
            when: None,
            destination: stored.clone(),
            value: rules::ReadValue::with_original(move |original, bytes| {
                if self.is_valid(original, start) {
                    Ok(i64::from(self.sum(bytes, start)))
                } else {
                    stored.read(bytes)
                }
            }),
        }
    }

    /// Shows `fields` only while the slot at `start` is valid.
    pub(super) fn only_in_valid_slot(
        self,
        start: usize,
        mut fields: Vec<FieldDefinition>,
    ) -> Vec<FieldDefinition> {
        for field in &mut fields {
            let inner = field.behavior.present_when.take();
            field.behavior.present_when = Some(rules::Condition::new(move |bytes| {
                if !self.is_valid(bytes, start) {
                    return Ok(false);
                }
                inner.as_ref().map_or(Ok(true), |inner| inner.test(bytes))
            }));
        }
        fields
    }

    /// The runtime that recognizes a save with a valid slot and repairs sums after `after_edit`.
    pub(super) fn runtime(self, after_edit: Vec<rules::Store>) -> runtime::Runtime {
        let mut runtime = recognized_runtime(rules::Check::new(
            "save_checksum",
            "no save slot has a valid magic and checksum",
            move |bytes| {
                let valid = (0..SLOTS).any(|slot| self.is_valid(bytes, self.start(slot)));
                if !valid {
                    debug!("no slot has a valid magic and checksum");
                }
                valid
            },
        ));
        runtime.verifies_checksums = true;
        runtime.after_edit = after_edit;
        runtime
            .after_edit
            .extend((0..SLOTS).map(|slot| self.checksum_store(self.start(slot))));
        runtime
    }
}

#[cfg(test)]
pub(super) mod test_support {
    use super::*;

    /// Writes the magic, size word, and sum of a slot around the data already in it.
    pub(in super::super) fn seal(bytes: &mut [u8], format: Format, slot: usize) {
        let start = slot * format.slot_length;
        bytes[start..start + format.magic.len()].copy_from_slice(format.magic);
        bytes[start + 0x20..start + 0x22].copy_from_slice(&format.size_word.to_le_bytes());
        let mut sum = 0u64;
        for offset in (start + 0x30..start + format.slot_length).step_by(4) {
            sum += u64::from(u32::from_le_bytes(
                bytes[offset..offset + 4].try_into().unwrap(),
            ));
        }
        bytes[start + 0x1c..start + 0x20].copy_from_slice(&(sum as u32).to_le_bytes());
    }
}
