//! Save files whose slots each keep their own marker and checksum.
use super::*;
use rules::{Condition, Scalar, Store};

/// Slots numbered from 0. `is_valid` MUST test both the marker and the checksum.
#[derive(Clone, Copy)]
pub(super) struct MarkedSlots {
    pub count: usize,
    pub is_valid: fn(&[u8], usize) -> bool,
    pub checksum: fn(&[u8], usize) -> u16,
    pub checksum_offset: fn(usize) -> usize,
}

impl MarkedSlots {
    /// Recognizes a save with a valid slot. Editing repairs the checksum of each valid slot.
    pub(super) fn runtime(self, message: &'static str) -> runtime::Runtime {
        let mut runtime =
            recognized_runtime(rules::Check::new("save_checksum", message, move |bytes| {
                (0..self.count).any(|slot| (self.is_valid)(bytes, slot))
            }));
        runtime.verifies_checksums = true;
        runtime.after_edit = self.repairs();
        runtime
    }

    /// MUST run after every other store.
    pub(super) fn repairs(self) -> Vec<Store> {
        (0..self.count)
            .map(|slot| {
                valid_block_checksum_store(
                    scalar((self.checksum_offset)(slot), Storage::U16Le),
                    move |original| (self.is_valid)(original, slot),
                    move |bytes| (self.checksum)(bytes, slot).into(),
                )
            })
            .collect()
    }

    /// A field that the page shows only while its slot is valid.
    pub(super) fn field(
        self,
        slot: usize,
        id: &str,
        label: &str,
        (offset, storage): (usize, Storage),
    ) -> FieldDefinition {
        let number = slot + 1;
        let mut field = catalog_field(
            &format!("slot_{number}.{id}"),
            &format!("Slot {number} {label}"),
            offset,
            storage,
        );
        field.behavior.present_when = Some(Condition::new(move |bytes| {
            Ok((self.is_valid)(bytes, slot))
        }));
        field
    }

    /// Shows the fields only while the slot is valid and `member` accepts the save.
    pub(super) fn present_while(
        self,
        slot: usize,
        mut fields: Vec<FieldDefinition>,
        member: impl Fn(&[u8]) -> bool + Clone + Send + Sync + 'static,
    ) -> Vec<FieldDefinition> {
        let condition =
            Condition::new(move |bytes| Ok((self.is_valid)(bytes, slot) && member(bytes)));
        for field in &mut fields {
            field.behavior.present_when = Some(condition.clone());
        }
        fields
    }
}

/// The current and maximum pair at these offsets, both little-endian words.
pub(super) fn current_within_maximum(current: usize, maximum: usize) -> Store {
    let word = |offset| Scalar {
        offset,
        storage: Storage::U16Le,
        mask: None,
    };
    within_maximum(
        word(current),
        word(maximum),
        "save_resource_capacity",
        "current HP or MP cannot exceed its maximum",
    )
}
