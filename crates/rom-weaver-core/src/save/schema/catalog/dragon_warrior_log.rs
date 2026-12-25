use super::super::crc16_ccitt;
use super::super::rules::{Check, Condition, Store};
use super::*;

// The adventure log rules that the USA releases of Dragon Warrior III and IV share.
// Each module links its sources. None of their code is copied.

pub(super) const SLOTS: usize = 3;
pub(super) const FILE_SIZE: usize = 8192;
pub(super) const NAME_LENGTH: u8 = 8;
// The games erase every log when neither copy of this string is intact.
const OWNER: &[u8] = b"MANABU YAMANA";
const CHECKSUM_SEED: u16 = 0x3a3a;

/// One adventure log: a little-endian CRC-16 at `checksum` over `length` bytes from `data`.
#[derive(Clone, Copy)]
pub(super) struct Log {
    pub(super) data: usize,
    pub(super) length: usize,
    pub(super) checksum: usize,
}

impl Log {
    fn computed(&self, bytes: &[u8]) -> [u8; 2] {
        let data = &bytes[self.data..self.data + self.length];
        crc16_ccitt(CHECKSUM_SEED, data.iter().copied()).to_le_bytes()
    }

    pub(super) fn is_intact(&self, bytes: &[u8]) -> bool {
        bytes[self.checksum..self.checksum + 2] == self.computed(bytes)
    }

    // A log that was not intact keeps its stored bytes.
    fn checksum_stores(self, is_used: fn(&[u8], usize) -> bool, slot: usize) -> [Store; 2] {
        [0, 1].map(|index| {
            byte_store_from_original(self.checksum + index, None, move |original, bytes| {
                Ok(if is_used(original, slot) {
                    self.computed(bytes)[index]
                } else {
                    original[self.checksum + index]
                }
                .into())
            })
        })
    }
}

/// The parts of a game that differ: its two owner string offsets, its logs, and its used test.
pub(super) struct LogBook {
    pub(super) owners: [usize; 2],
    pub(super) log: fn(usize) -> Log,
    pub(super) is_used: fn(&[u8], usize) -> bool,
}

impl LogBook {
    /// The runtime of a save with an owner string and a used log. `edits` run before the checksums.
    pub(super) fn runtime(
        &self,
        code: &str,
        message: &str,
        mut edits: Vec<Store>,
    ) -> runtime::Runtime {
        let (owners, is_used) = (self.owners, self.is_used);
        let check = Check::new(code, message, move |bytes| {
            owners.iter().any(|&at| bytes[at..].starts_with(OWNER))
                && (0..SLOTS).any(|slot| is_used(bytes, slot))
        });
        edits.extend((0..SLOTS).flat_map(|slot| (self.log)(slot).checksum_stores(is_used, slot)));
        let mut runtime = recognized_runtime(check);
        runtime.verifies_checksums = true;
        runtime.after_edit = edits;
        runtime
    }

    /// A field of one log, named `slot_N.<group>.<name>` and hidden while the log is unused.
    pub(super) fn field(
        &self,
        slot: usize,
        (group, name): (&str, &str),
        label: &str,
        (offset, storage): (usize, Storage),
    ) -> FieldDefinition {
        let number = slot + 1;
        let mut field = catalog_field(
            &format!("slot_{number}.{group}.{name}"),
            &format!("Slot {number}: {label}"),
            offset,
            storage,
        );
        let is_used = self.is_used;
        field.behavior.present_when = Some(Condition::new(move |bytes| Ok(is_used(bytes, slot))));
        field
    }
}

/// Keeps current HP and MP at or below their maximums.
pub(super) fn points_within_maximum(current: usize, maximum: usize) -> Store {
    within_maximum(
        scalar(current, Storage::U16Le),
        scalar(maximum, Storage::U16Le),
        "dragon_warrior_current_above_maximum",
        "current HP or MP cannot be more than its maximum",
    )
}

/// Digits and letters, padded with zero. Both games store a space as `space`.
pub(super) fn name_codec(space: u32) -> text::TextCodec {
    let mut codec = with_glyphs(
        ascii_name_codec("", NAME_LENGTH.into(), 0, false, "name"),
        &glyph_runs(&[
            (0x01, "0123456789"),
            (0x0b, "abcdefghijklmnopqrstuvwxyz"),
            (0x25, "ABCDEFGHIJKLMNOPQRSTUVWXYZ"),
        ]),
    );
    codec = with_glyphs(codec, &[(' ', space)]);
    codec.trim_fill = true;
    // Other codes MUST decode to a character that no name accepts.
    codec.decode_invalid = text::DecodeInvalid::Replacement {
        character: char::REPLACEMENT_CHARACTER,
    };
    codec
}

#[cfg(test)]
pub(super) mod tests {
    // Bit-by-bit CRC-16 over `data`, written apart from the module.
    pub(in super::super) fn source_crc(data: &[u8]) -> [u8; 2] {
        let mut register = 0x3a3a_u16;
        for byte in data {
            for bit in (0..8).rev() {
                let feedback = (register >> 15) ^ u16::from((byte >> bit) & 1);
                register <<= 1;
                if feedback != 0 {
                    register ^= 0x1021;
                }
            }
        }
        register.to_le_bytes()
    }
}
