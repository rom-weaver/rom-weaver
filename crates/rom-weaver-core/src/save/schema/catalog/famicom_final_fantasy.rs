use super::super::rules::{Condition, ReadValue, Store};
use super::*;

// Shared by the Famicom releases of Final Fantasy II and III.
// Both games mark a written slot with 0x5A. Its bytes then sum to 0xFF.

const MARK: u8 = 0x5a;

/// One save slot. The check byte follows the marker byte.
#[derive(Clone, Copy)]
pub(super) struct SealedSlot {
    pub(super) start: usize,
    pub(super) length: usize,
    pub(super) marker: usize,
}

impl SealedSlot {
    fn sum(self, bytes: &[u8]) -> u8 {
        bytes[self.start..self.start + self.length]
            .iter()
            .fold(0, |sum, byte| sum.wrapping_add(*byte))
    }

    pub(super) fn is_intact(self, bytes: &[u8]) -> bool {
        bytes[self.start + self.marker] == MARK && self.sum(bytes) == 0xff
    }

    pub(super) fn when_intact(self) -> Condition {
        Condition::new(move |bytes| Ok(self.is_intact(bytes)))
    }

    /// Repairs the check byte of an intact slot that the edit changed.
    pub(super) fn seal(self) -> Store {
        let check = self.start + self.marker + 1;
        byte_store_from_original(check, None, move |original, bytes| {
            let range = self.start..self.start + self.length;
            if bytes[range.clone()] == original[range] || !self.is_intact(original) {
                return Ok(bytes[check].into());
            }
            let rest = self.sum(bytes).wrapping_sub(bytes[check]);
            Ok(0xffu8.wrapping_sub(rest).into())
        })
    }
}

// Offsets inside a slot, the same in both games.
const CHARACTERS: usize = 0x100;
pub(super) const CHARACTER_LENGTH: usize = 0x40;

#[derive(Clone, Copy)]
pub(super) struct Slot {
    pub(super) number: usize,
    pub(super) block: SealedSlot,
}

impl Slot {
    /// `count` adjacent slots, starting with `first`.
    pub(super) fn all(first: SealedSlot, count: usize) -> impl Iterator<Item = Self> + Clone {
        (0..count).map(move |index| Self {
            number: index + 1,
            block: SealedSlot {
                start: first.start + index * first.length,
                ..first
            },
        })
    }

    pub(super) fn record(self, member: usize) -> usize {
        self.block.start + CHARACTERS + member * CHARACTER_LENGTH
    }

    pub(super) fn field(
        self,
        (id, label): (&str, &str),
        (offset, storage): (usize, Storage),
    ) -> FieldDefinition {
        let number = self.number;
        let mut field = catalog_field(
            &format!("slot_{number}.{id}"),
            &format!("Slot {number}: {label}"),
            offset,
            storage,
        );
        field.behavior.present_when = Some(self.block.when_intact());
        field
    }
}

/// A level the game stores from zero and shows from one.
pub(super) fn shown_from_one(
    mut field: FieldDefinition,
    offset: usize,
    max: i64,
) -> FieldDefinition {
    field.behavior.read = Some(ReadValue::new(
        move |bytes| Ok(i64::from(bytes[offset]) + 1),
    ));
    field.behavior.on_edit = vec![byte_store(offset, None, move |bytes| {
        i64::from(bytes[offset]) - 1
    })];
    field.min(1).max(max)
}

/// The game keeps a second copy of each stat that includes the equipment bonus.
/// An edited base stat keeps the bonus the save already has.
pub(super) fn follow_base_stat(base: usize, modified: usize) -> Store {
    byte_store_from_original(modified, None, move |original, bytes| {
        if bytes[base] == original[base] {
            return Ok(bytes[modified].into());
        }
        let bonus = i64::from(original[modified]) - i64::from(original[base]);
        Ok((i64::from(bytes[base]) + bonus).clamp(0, 99))
    })
}
