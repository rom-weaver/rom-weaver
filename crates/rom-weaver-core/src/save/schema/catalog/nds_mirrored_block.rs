//! The save block of Nintendo's first-party DS games such as Super Mario 64 DS.
//!
//! A block is a 16-bit rolling checksum, an 8-byte magic, and the data. The game writes it twice,
//! 0x1000 bytes apart. It reads the second copy only when the first is invalid.
//!
//! Facts only, from `SaveData2.cpp` in
//! <https://github.com/tangosdev/sm64ds-decomp/tree/3d7a941a1a6ac1c88f5b706ec2a058fdc69b65f0>.

use super::*;

pub(super) const SAVE_SIZE: usize = 0x2000;
/// Checksum and magic before the data.
pub(super) const HEADER: usize = 10;
pub(super) const MIRROR: usize = 0x1000;
/// The data byte whose low bit marks a file the game has saved.
const SAVED_FLAGS: usize = 0x04;

/// One block of a game, at the offset of its first copy.
#[derive(Clone, Copy, Debug)]
pub(super) struct Block {
    pub(super) magic: &'static [u8; 8],
    /// The version text that starts the data.
    pub(super) tag: &'static [u8; 4],
    pub(super) start: usize,
    pub(super) data_length: usize,
}

impl Block {
    /// The offset of a data byte in the first copy.
    pub(super) fn data(self, offset: usize) -> usize {
        self.start + HEADER + offset
    }

    fn checksum(self, bytes: &[u8], start: usize) -> u16 {
        let data = &bytes[start + HEADER..start + HEADER + self.data_length];
        data.iter().fold(byte_sum(self.magic), |sum, &byte| {
            sum.rotate_left(1) ^ u16::from(byte)
        })
    }

    pub(super) fn is_valid(self, bytes: &[u8], start: usize) -> bool {
        bytes[start + 2..].starts_with(self.magic)
            && bytes[start + HEADER..].starts_with(self.tag)
            && bytes[start..start + 2] == self.checksum(bytes, start).to_le_bytes()
    }

    /// The layout group that reads the copy the game loads and writes both.
    pub(super) fn group(self, id: String) -> layout::Group {
        backed_up_group(
            id,
            &[self.start, self.start + MIRROR],
            HEADER + self.data_length,
            move |bytes, start| self.is_valid(bytes, start),
        )
    }

    /// Recomputes the checksum of a valid block. MUST run after every other store of the block.
    pub(super) fn checksum_store(self) -> rules::Store {
        valid_block_checksum_store(
            scalar(self.start, Storage::U16Le),
            move |original| self.is_valid(original, self.start),
            move |bytes| self.checksum(bytes, self.start).into(),
        )
    }
}

/// Ties `fields` to slot `number`. They exist only once the game has saved that file.
pub(super) fn saved_slot_fields(
    fields: impl IntoIterator<Item = FieldDefinition>,
    block: Block,
    number: usize,
) -> Vec<FieldDefinition> {
    let saved = block.data(SAVED_FLAGS);
    let saved = rules::Condition::new(move |bytes| Ok(bytes[saved] & 1 != 0));
    let behavior = field::FieldBehavior {
        group: Some(format!("slot_{number}")),
        present_when: Some(saved.clone()),
        editable_when: Some(saved),
        ..Default::default()
    };
    fields
        .into_iter()
        .map(|field| field.behavior(behavior.clone()))
        .collect()
}

fn byte_sum(magic: &[u8]) -> u16 {
    magic.iter().map(|&byte| u16::from(byte)).sum()
}

/// A definition that edits `blocks`. Each block is one slot, and one of them MUST be valid.
pub(super) fn game(id: &str, name: &str, blocks: Vec<Block>) -> GameDefinition {
    let groups = blocks
        .iter()
        .enumerate()
        .map(|(index, block)| block.group(format!("slot_{}", index + 1)))
        .collect();
    let after_edit = blocks.iter().map(|block| block.checksum_store()).collect();
    let mut runtime = recognized_runtime(rules::Check::new(
        "save_checksum",
        "no save slot has a valid magic and checksum",
        move |bytes| {
            blocks
                .iter()
                .any(|block| block.is_valid(bytes, block.start))
        },
    ));
    runtime.verifies_checksums = true;
    runtime.layout = Some(layout::Layout { groups });
    runtime.recovery = Some(backed_up_recovery("Slot {slot}"));
    runtime.after_edit = after_edit;
    GameDefinition {
        runtime,
        ..GameDefinition::new(id.into(), name.into(), "nintendo-ds".into(), SAVE_SIZE)
    }
}

#[cfg(test)]
pub(super) mod test_support {
    use super::*;

    /// Writes both copies of a block with `data`, computing the checksum independently.
    pub(in super::super) fn write_block(bytes: &mut [u8], block: Block, data: &[u8]) {
        assert_eq!(data.len(), block.data_length);
        let mut sum: u32 = block.magic.iter().map(|&byte| u32::from(byte)).sum();
        // Rotates the 16-bit sum left by one bit, then XORs in the byte.
        for &byte in data {
            sum = ((sum * 2) % 0x10000 + sum / 0x8000) ^ u32::from(byte);
        }
        for start in [block.start, block.start + MIRROR] {
            bytes[start..start + 2].copy_from_slice(&(sum as u16).to_le_bytes());
            bytes[start + 2..start + HEADER].copy_from_slice(block.magic);
            bytes[start + HEADER..start + HEADER + data.len()].copy_from_slice(data);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::test_support::write_block;
    use super::*;

    const BLOCKS: [Block; 2] = [
        Block {
            magic: b"Mario2d\0",
            tag: b"7000",
            start: 0x100,
            data_length: 8,
        },
        Block {
            magic: b"Mario2d\0",
            tag: b"7000",
            start: 0x200,
            data_length: 8,
        },
    ];

    fn schemas() -> Vec<SchemaSaveHandler> {
        let mut game = game("test-blocks", "Test blocks", BLOCKS.to_vec());
        game.fields = BLOCKS
            .iter()
            .enumerate()
            .map(|(index, block)| {
                let mut field = catalog_field(
                    &format!("slot_{}.value", index + 1),
                    &format!("Slot {} value", index + 1),
                    block.data(4),
                    Storage::U8,
                );
                field.behavior.group = Some(format!("slot_{}", index + 1));
                field
            })
            .collect();
        build(vec![game], BTreeMap::new(), false)
    }

    fn data(value: u8) -> [u8; 8] {
        [b'7', b'0', b'0', b'0', value, 0xa5, 0x5a, 0xff]
    }

    fn save() -> Vec<u8> {
        let mut bytes = vec![0xff; SAVE_SIZE];
        write_block(&mut bytes, BLOCKS[0], &data(1));
        write_block(&mut bytes, BLOCKS[1], &data(2));
        bytes
    }

    fn run(bytes: &[u8], field: &str, value: u32) -> Result<Vec<u8>> {
        test_run(
            schemas,
            0,
            &test_input(bytes),
            &[(field, SaveValue::U32(value))],
        )
    }

    #[test]
    fn an_edit_writes_both_copies_and_nothing_else() {
        let before = save();
        let after = run(&before, "slot_1.value", 9).unwrap();
        let mut expected = before.clone();
        write_block(&mut expected, BLOCKS[0], &data(9));
        assert_eq!(after, expected);
        assert_eq!(run(&before, "slot_1.value", 1).unwrap(), before);
    }

    #[test]
    fn the_second_copy_is_read_only_when_the_first_is_invalid() {
        let mut stale = save();
        let mut newer = save();
        write_block(&mut newer, BLOCKS[0], &data(7));
        stale[0x1100..0x1112].copy_from_slice(&newer[0x1100..0x1112]);
        assert_eq!(
            test_values(schemas, 0, &stale)["slot_1.value"],
            SaveValue::U32(1)
        );
        let mut damaged = stale.clone();
        damaged[0x10e] ^= 1;
        assert_eq!(
            test_values(schemas, 0, &damaged)["slot_1.value"],
            SaveValue::U32(7)
        );
        let after = run(&damaged, "slot_1.value", 8).unwrap();
        let mut expected = save();
        write_block(&mut expected, BLOCKS[0], &data(8));
        assert_eq!(after, expected);
    }

    #[test]
    fn a_damaged_or_erased_slot_does_not_block_another() {
        for fill in [0x00, 0xff, 0x33] {
            let mut bytes = save();
            for start in [0x200, 0x1200] {
                bytes[start..start + 18].fill(fill);
            }
            assert!(!test_values(schemas, 0, &bytes).contains_key("slot_2.value"));
            let after = run(&bytes, "slot_1.value", 9).unwrap();
            assert_eq!(after[0x200..0x212], [fill; 18]);
            assert_eq!(after[0x1200..0x1212], [fill; 18]);
            assert_eq!(
                test_error_code(run(&bytes, "slot_2.value", 9)),
                "save_field_unknown"
            );
        }
    }

    #[test]
    fn rejects_bad_checksums_magic_version_and_size() {
        let valid = save();
        // The checksum, magic, version text, and data of every copy.
        for offset in [0, 2, 10, 15] {
            let mut bytes = valid.clone();
            for block in BLOCKS {
                bytes[block.start + offset] ^= 1;
                bytes[block.start + MIRROR + offset] ^= 1;
            }
            assert_eq!(
                test_error_code(run(&bytes, "slot_1.value", 9)),
                "save_checksum",
                "offset {offset}"
            );
        }
        for size in [0, SAVE_SIZE - 1, SAVE_SIZE + 1] {
            let mut bytes = valid.clone();
            bytes.resize(size, 0);
            assert!(run(&bytes, "slot_1.value", 9).is_err(), "size {size}");
        }
    }
}
